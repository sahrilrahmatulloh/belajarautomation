-- Moderasi dari database (PRD FR-16 D dan 7.25): akun ditandai otomatis karena pola XP tidak
-- wajar, lalu Admin mengabaikan, mengoreksi XP, atau menyembunyikan akun dari leaderboard.
--
-- Batas penandaan (keputusan pemilik 14 Desember 2026, PRD Bagian 12):
-- - Lonjakan XP: lebih dari 500 XP dalam satu hari WIB (XP dari aktivitas, tanpa koreksi Admin).
-- - Lesson terlalu cepat: minimal 5 lesson berturut-turut selesai dengan jarak kurang dari 30 detik.
--   Waktu buka lesson belum dicatat, jadi yang diukur adalah jarak antar lesson yang diselesaikan.
-- Penandaan dibuat trigger saat XP atau lesson dicatat, satu per akun, alasan, dan hari WIB.

create function private.moderation_thresholds()
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object('daily_xp', 500, 'lesson_gap_seconds', 30, 'fast_lessons', 5);
$$;

revoke all on function private.moderation_thresholds() from public, anon, authenticated;

-- Disembunyikan Admin dari leaderboard (bukan pilihan privasi pengguna). Pengguna tidak bisa
-- mengubahnya: kolom ini tidak termasuk izin update profiles.
alter table public.profiles add column hidden_from_leaderboard boolean not null default false;

create table public.moderation_flags (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  reason text not null check (reason in ('lonjakan-xp', 'lesson-terlalu-cepat')),
  -- Hari WIB terjadinya pola.
  flag_day date not null,
  -- lonjakan-xp: {xp}; lesson-terlalu-cepat: {lessons, avg_seconds}.
  detail jsonb not null default '{}'::jsonb,
  status text not null default 'terbuka' check (status in ('terbuka', 'diabaikan', 'ditangani')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users (id) on delete set null,
  unique (user_id, reason, flag_day)
);

create index moderation_flags_status_idx on public.moderation_flags (status, created_at desc);

create table public.moderation_actions (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  flag_id bigint references public.moderation_flags (id) on delete set null,
  kind text not null check (kind in ('abaikan', 'koreksi-xp', 'sembunyikan', 'tampilkan')),
  reason text,
  amount integer,
  admin_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index moderation_actions_user_idx on public.moderation_actions (user_id, created_at desc);

alter table public.moderation_flags enable row level security;
alter table public.moderation_actions enable row level security;
revoke all on public.moderation_flags from anon, authenticated;
revoke all on public.moderation_actions from anon, authenticated;

create trigger moderation_flags_set_updated_at
  before update on public.moderation_flags
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- Penandaan otomatis
-- ---------------------------------------------------------------------------

create function private.flag_xp_spike()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  limit_xp integer := (private.moderation_thresholds() ->> 'daily_xp')::integer;
  day date := (new.created_at at time zone 'Asia/Jakarta')::date;
  total integer;
begin
  if new.source_type = 'correction' or new.xp <= 0 then
    return null;
  end if;
  select coalesce(sum(t.xp), 0) into total
  from public.xp_transactions t
  where t.user_id = new.user_id
    and t.source_type <> 'correction'
    and t.xp > 0
    and (t.created_at at time zone 'Asia/Jakarta')::date = day;
  if total > limit_xp then
    insert into public.moderation_flags (user_id, reason, flag_day, detail)
    values (new.user_id, 'lonjakan-xp', day, jsonb_build_object('xp', total))
    on conflict (user_id, reason, flag_day) do update
      set detail = excluded.detail
      where public.moderation_flags.status = 'terbuka';
  end if;
  return null;
end;
$$;

create trigger xp_transactions_flag_spike
  after insert on public.xp_transactions
  for each row execute function private.flag_xp_spike();

create function private.flag_fast_lessons()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  max_gap integer := (private.moderation_thresholds() ->> 'lesson_gap_seconds')::integer;
  min_lessons integer := (private.moderation_thresholds() ->> 'fast_lessons')::integer;
  streak integer := 1;
  first_at timestamptz := new.completed_at;
  previous_at timestamptz := new.completed_at;
  row_at timestamptz;
begin
  -- Mundur dari lesson ini selama jarak antar lesson kurang dari batas.
  for row_at in
    select l.completed_at
    from public.lesson_progress l
    where l.user_id = new.user_id and l.completed_at <= new.completed_at
      and not (l.course_slug = new.course_slug and l.lesson_slug = new.lesson_slug)
    order by l.completed_at desc
    limit 100
  loop
    exit when extract(epoch from previous_at - row_at) >= max_gap;
    streak := streak + 1;
    first_at := row_at;
    previous_at := row_at;
  end loop;

  if streak >= min_lessons then
    insert into public.moderation_flags (user_id, reason, flag_day, detail)
    values (
      new.user_id,
      'lesson-terlalu-cepat',
      (new.completed_at at time zone 'Asia/Jakarta')::date,
      jsonb_build_object('lessons', streak, 'avg_seconds', round(extract(epoch from new.completed_at - first_at) / (streak - 1)))
    )
    on conflict (user_id, reason, flag_day) do update
      set detail = excluded.detail
      where public.moderation_flags.status = 'terbuka'
        and (excluded.detail ->> 'lessons')::integer > (public.moderation_flags.detail ->> 'lessons')::integer;
  end if;
  return null;
end;
$$;

create trigger lesson_progress_flag_fast
  after insert on public.lesson_progress
  for each row execute function private.flag_fast_lessons();

revoke all on function private.flag_xp_spike() from public, anon, authenticated;
revoke all on function private.flag_fast_lessons() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Leaderboard tanpa akun yang disembunyikan Admin (tidak tampil dan tidak dihitung, termasuk
-- untuk pemiliknya sendiri).
-- ---------------------------------------------------------------------------

create or replace function public.get_leaderboard()
returns table (
  user_id uuid,
  username text,
  display_name text,
  avatar_id text,
  total_xp integer,
  show_on_leaderboard boolean,
  is_current_user boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.id,
    p.username,
    p.display_name,
    p.avatar_id,
    coalesce(s.total_xp, 0),
    p.show_on_leaderboard,
    p.id = (select auth.uid())
  from public.profiles p
  left join public.user_xp_summary s on s.user_id = p.id
  where p.status = 'active'
    and p.username is not null
    and not p.hidden_from_leaderboard
    and (p.show_on_leaderboard or p.id = (select auth.uid()))
  order by coalesce(s.total_xp, 0) desc, p.created_at asc
  limit 500;
$$;

-- ---------------------------------------------------------------------------
-- Admin
-- ---------------------------------------------------------------------------

create function public.admin_moderation()
returns json
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  return json_build_object(
    'thresholds', private.moderation_thresholds(),
    'flags', (
      select coalesce(json_agg(row_to_json(f) order by f.created_at desc, f.id desc), '[]'::json)
      from (
        select
          m.id,
          m.user_id,
          coalesce(nullif(p.display_name, ''), u.email) as user_name,
          p.username,
          coalesce(s.total_xp, 0) as total_xp,
          coalesce(p.hidden_from_leaderboard, false) as hidden_from_leaderboard,
          m.reason,
          m.flag_day,
          m.detail,
          m.status,
          m.created_at,
          m.resolved_at
        from public.moderation_flags m
        left join public.profiles p on p.id = m.user_id
        left join auth.users u on u.id = m.user_id
        left join public.user_xp_summary s on s.user_id = m.user_id
      ) f
    )
  );
end;
$$;

-- Riwayat tindakan moderasi satu akun (PRD FR-16 D), terbaru di atas.
create function public.admin_moderation_history(p_user uuid)
returns json
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  return json_build_object(
    'hidden_from_leaderboard', coalesce((select hidden_from_leaderboard from public.profiles where id = p_user), false),
    'actions', (
      select coalesce(json_agg(row_to_json(a) order by a.created_at desc, a.id desc), '[]'::json)
      from (
        select
          ma.id,
          ma.kind,
          ma.reason,
          ma.amount,
          ma.created_at,
          mf.reason as flag_reason,
          coalesce(nullif(actor.display_name, ''), actor_user.email) as admin_name
        from public.moderation_actions ma
        left join public.moderation_flags mf on mf.id = ma.flag_id
        left join public.profiles actor on actor.id = ma.admin_id
        left join auth.users actor_user on actor_user.id = ma.admin_id
        where ma.user_id = p_user
      ) a
    )
  );
end;
$$;

-- Menutup penandaan yang masih terbuka.
create function private.resolve_flag(p_flag bigint, p_user uuid, p_status text, p_admin uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_flag is null then
    return;
  end if;
  update public.moderation_flags
  set status = p_status, resolved_at = now(), resolved_by = p_admin
  where id = p_flag and user_id = p_user and status = 'terbuka';
end;
$$;

revoke all on function private.resolve_flag(bigint, uuid, text, uuid) from public, anon, authenticated;

create function public.admin_ignore_flag(p_flag bigint)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  admin_id uuid := private.require_admin();
  flag public.moderation_flags%rowtype;
begin
  select * into flag from public.moderation_flags where id = p_flag for update;
  if not found then
    raise exception 'penandaan_tidak_ditemukan' using errcode = 'P0001';
  end if;
  if flag.status <> 'terbuka' then
    raise exception 'penandaan_sudah_ditutup' using errcode = 'P0001';
  end if;

  perform private.resolve_flag(p_flag, flag.user_id, 'diabaikan', admin_id);
  insert into public.moderation_actions (user_id, flag_id, kind, admin_id) values (flag.user_id, p_flag, 'abaikan', admin_id);
  insert into public.admin_audit_logs (admin_id, action, target_user, reason, details)
  values (admin_id, 'moderation_ignore', flag.user_id, null, jsonb_build_object('flag_id', p_flag, 'flag_reason', flag.reason, 'flag_day', flag.flag_day, 'detail', flag.detail));
  return json_build_object('id', p_flag, 'status', 'diabaikan');
end;
$$;

-- Koreksi XP dari Moderasi: transaksi koreksi lewat admin_adjust_xp (log xp_correction), lalu
-- penandaan ditandai ditangani dan dicatat di riwayat moderasi akun.
create function public.admin_moderation_correct_xp(p_flag bigint, p_amount integer, p_reason text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  admin_id uuid := private.require_admin();
  flag public.moderation_flags%rowtype;
  new_total integer;
begin
  select * into flag from public.moderation_flags where id = p_flag for update;
  if not found then
    raise exception 'penandaan_tidak_ditemukan' using errcode = 'P0001';
  end if;

  new_total := public.admin_adjust_xp(flag.user_id, p_amount, p_reason);
  perform private.resolve_flag(p_flag, flag.user_id, 'ditangani', admin_id);
  insert into public.moderation_actions (user_id, flag_id, kind, reason, amount, admin_id)
  values (flag.user_id, p_flag, 'koreksi-xp', btrim(p_reason), p_amount, admin_id);
  return new_total;
end;
$$;

-- Menyembunyikan atau menampilkan kembali akun di leaderboard, dengan alasan. p_flag opsional:
-- menyembunyikan dari penandaan menutup penandaan itu sebagai ditangani.
create function public.admin_set_leaderboard_hidden(p_user uuid, p_hidden boolean, p_reason text, p_flag bigint default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  admin_id uuid := private.require_admin();
  clean_reason text := private.require_reason(p_reason);
  current_hidden boolean;
begin
  if p_hidden is null then
    raise exception 'isian_tidak_valid' using errcode = 'P0001';
  end if;
  select hidden_from_leaderboard into current_hidden from public.profiles where id = p_user for update;
  if not found then
    raise exception 'pengguna_tidak_ditemukan' using errcode = 'P0001';
  end if;
  if current_hidden and p_hidden then
    raise exception 'sudah_disembunyikan' using errcode = 'P0001';
  end if;
  if not current_hidden and not p_hidden then
    raise exception 'sudah_tampil' using errcode = 'P0001';
  end if;

  update public.profiles set hidden_from_leaderboard = p_hidden where id = p_user;
  if p_hidden then
    perform private.resolve_flag(p_flag, p_user, 'ditangani', admin_id);
  end if;
  insert into public.moderation_actions (user_id, flag_id, kind, reason, admin_id)
  values (p_user, p_flag, case when p_hidden then 'sembunyikan' else 'tampilkan' end, clean_reason, admin_id);
  insert into public.admin_audit_logs (admin_id, action, target_user, reason, details)
  values (admin_id, case when p_hidden then 'moderation_hide' else 'moderation_show' end, p_user, clean_reason, jsonb_build_object('flag_id', p_flag));
  return p_hidden;
end;
$$;

revoke all on function public.admin_moderation() from public, anon;
revoke all on function public.admin_moderation_history(uuid) from public, anon;
revoke all on function public.admin_ignore_flag(bigint) from public, anon;
revoke all on function public.admin_moderation_correct_xp(bigint, integer, text) from public, anon;
revoke all on function public.admin_set_leaderboard_hidden(uuid, boolean, text, bigint) from public, anon;
grant execute on function public.admin_moderation() to authenticated;
grant execute on function public.admin_moderation_history(uuid) to authenticated;
grant execute on function public.admin_ignore_flag(bigint) to authenticated;
grant execute on function public.admin_moderation_correct_xp(bigint, integer, text) to authenticated;
grant execute on function public.admin_set_leaderboard_hidden(uuid, boolean, text, bigint) to authenticated;
