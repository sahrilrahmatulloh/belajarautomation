-- Leaderboard dari snapshot yang diperbarui berkala (PRD FR-06, 7.9, 8.2), agar membuka
-- leaderboard tidak mengurutkan seluruh pengguna setiap kali.
--
-- - leaderboard_snapshot: satu baris per akun yang ikut dihitung (aktif, punya username, tidak
--   disembunyikan Admin), dengan XP saat snapshot, rank, dan posisinya di Global dan di rank-nya.
--   Akun yang memilih tidak tampil ikut disimpan (visible = false) agar pemiliknya tetap melihat
--   posisinya, tetapi tidak dihitung dalam posisi orang lain.
-- - leaderboard_snapshot_meta: waktu snapshot terakhir dan jumlah peserta per rank.
-- - get_leaderboard memperbarui snapshot bila sudah lebih dari 5 menit; hanya satu panggilan yang
--   menghitung ulang (advisory lock), yang lain memakai snapshot yang ada. Lalu hanya 50 teratas
--   Global dan 50 teratas rank pemanggil yang dikirim, ditambah baris pemanggil dengan XP terbaru.
-- - Nama, avatar, dan status disembunyikan dibaca langsung dari profil, jadi perubahan itu
--   langsung berlaku; XP dan posisi orang lain mengikuti snapshot.

create table public.leaderboard_snapshot (
  user_id uuid primary key references auth.users (id) on delete cascade,
  total_xp integer not null,
  rank_name text not null,
  visible boolean not null,
  global_position integer not null,
  rank_position integer not null
);

create index leaderboard_snapshot_global_idx on public.leaderboard_snapshot (global_position) where visible;
create index leaderboard_snapshot_rank_idx on public.leaderboard_snapshot (rank_name, rank_position) where visible;
create index leaderboard_snapshot_xp_idx on public.leaderboard_snapshot (rank_name, total_xp) where visible;

create table public.leaderboard_snapshot_meta (
  id boolean primary key default true check (id),
  refreshed_at timestamptz not null,
  global_total integer not null,
  rank_totals jsonb not null
);

alter table public.leaderboard_snapshot enable row level security;
alter table public.leaderboard_snapshot_meta enable row level security;
revoke all on public.leaderboard_snapshot, public.leaderboard_snapshot_meta from anon, authenticated;

-- Batas rank sama dengan data/ranks.ts (PRD FR-05).
create function private.rank_name(p_xp integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_xp >= 4400 then 'Master'
    when p_xp >= 3100 then 'Expert'
    when p_xp >= 1900 then 'Specialist'
    when p_xp >= 900 then 'Practitioner'
    when p_xp >= 300 then 'Apprentice'
    else 'Trainee'
  end;
$$;

create function private.refresh_leaderboard_snapshot()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.leaderboard_snapshot where true;

  -- Posisi = jumlah peserta yang tampil di atasnya + 1. Untuk yang tampil sama dengan nomor
  -- urutnya; untuk yang memilih tidak tampil, posisinya bila ia ikut dihitung.
  insert into public.leaderboard_snapshot (user_id, total_xp, rank_name, visible, global_position, rank_position)
  select
    b.id, b.xp, b.rank_name, b.visible,
    coalesce(sum(b.visible::int) over (order by b.xp desc, b.created_at, b.id rows between unbounded preceding and 1 preceding), 0) + 1,
    coalesce(sum(b.visible::int) over (partition by b.rank_name order by b.xp desc, b.created_at, b.id rows between unbounded preceding and 1 preceding), 0) + 1
  from (
    select p.id, coalesce(s.total_xp, 0) as xp, private.rank_name(coalesce(s.total_xp, 0)) as rank_name, p.show_on_leaderboard as visible, p.created_at
    from public.profiles p
    left join public.user_xp_summary s on s.user_id = p.id
    where p.status = 'active' and p.username is not null and not p.hidden_from_leaderboard
  ) b;

  insert into public.leaderboard_snapshot_meta (id, refreshed_at, global_total, rank_totals)
  values (
    true,
    now(),
    (select count(*) from public.leaderboard_snapshot where visible),
    (select coalesce(jsonb_object_agg(r.rank_name, r.n), '{}'::jsonb)
       from (select l.rank_name, count(*) as n from public.leaderboard_snapshot l where l.visible group by l.rank_name) r)
  )
  on conflict (id) do update
    set refreshed_at = excluded.refreshed_at,
        global_total = excluded.global_total,
        rank_totals = excluded.rank_totals;
end;
$$;

revoke all on function private.rank_name(integer) from public, anon, authenticated;
revoke all on function private.refresh_leaderboard_snapshot() from public, anon, authenticated;

drop function public.get_leaderboard();

-- Posisi dan jumlah peserta hanya diisi pada baris pemanggil.
create function public.get_leaderboard()
returns table (
  user_id uuid,
  username text,
  display_name text,
  avatar_id text,
  total_xp integer,
  show_on_leaderboard boolean,
  is_current_user boolean,
  global_position integer,
  rank_position integer,
  global_total integer,
  rank_total integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  meta public.leaderboard_snapshot_meta%rowtype;
  mine record;
  snap public.leaderboard_snapshot%rowtype;
  my_xp integer;
  my_rank text;
  pos_global integer;
  pos_rank integer;
begin
  select * into meta from public.leaderboard_snapshot_meta;
  if (meta.refreshed_at is null or meta.refreshed_at < now() - interval '5 minutes')
    and pg_try_advisory_xact_lock(hashtext('leaderboard_snapshot'))
  then
    perform private.refresh_leaderboard_snapshot();
    select * into meta from public.leaderboard_snapshot_meta;
  end if;

  select p.id, p.username, p.display_name, p.avatar_id, p.show_on_leaderboard, coalesce(s.total_xp, 0) as xp
    into mine
    from public.profiles p
    left join public.user_xp_summary s on s.user_id = p.id
    where p.id = me and p.status = 'active' and p.username is not null and not p.hidden_from_leaderboard;
  my_xp := coalesce(mine.xp, 0);
  my_rank := private.rank_name(my_xp);
  select * into snap from public.leaderboard_snapshot where leaderboard_snapshot.user_id = me;

  -- XP pemanggil yang berubah sejak snapshot dihitung ulang terhadap snapshot.
  if snap.user_id is not null and snap.total_xp = my_xp then
    pos_global := snap.global_position;
    pos_rank := snap.rank_position;
  else
    select count(*) + 1 into pos_global from public.leaderboard_snapshot l
      where l.visible and l.user_id <> me and l.total_xp > my_xp;
    select count(*) + 1 into pos_rank from public.leaderboard_snapshot l
      where l.visible and l.user_id <> me and l.rank_name = my_rank and l.total_xp > my_xp;
  end if;

  return query
  select l.user_id, p.username, p.display_name, p.avatar_id, l.total_xp, true, false,
    null::integer, null::integer, null::integer, null::integer
  from public.leaderboard_snapshot l
  join public.profiles p on p.id = l.user_id
  where l.visible
    and l.user_id <> coalesce(me, '00000000-0000-0000-0000-000000000000'::uuid)
    and (l.global_position <= 51 or (l.rank_name = my_rank and l.rank_position <= 51))
    and p.status = 'active' and p.username is not null and p.show_on_leaderboard and not p.hidden_from_leaderboard
  order by l.global_position;

  if mine.id is not null then
    return query select
      mine.id, mine.username, mine.display_name, mine.avatar_id, my_xp, mine.show_on_leaderboard, true,
      pos_global, pos_rank,
      coalesce(meta.global_total, 0) - (case when snap.visible then 1 else 0 end),
      coalesce((meta.rank_totals ->> my_rank)::integer, 0) - (case when snap.visible and snap.rank_name = my_rank then 1 else 0 end);
  end if;
end;
$$;

revoke all on function public.get_leaderboard() from public, anon;
grant execute on function public.get_leaderboard() to authenticated;
