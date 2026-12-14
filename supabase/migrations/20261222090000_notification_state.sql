-- Status dibaca dan preferensi notifikasi per pengguna di database (PRD 4.4 Penyimpanan dan
-- Preferensi), agar sama di semua perangkat. Notifikasi sendiri tetap dibuat ulang dari tabel
-- aktivitas (riwayat XP, membership, peran, konten, pengumuman), jadi yang disimpan hanya id
-- notifikasi yang sudah dibaca.
--
-- - notification_reads: id notifikasi yang dibaca. Notifikasi lebih dari 90 hari tidak
--   ditampilkan, jadi baris yang lebih tua dari 120 hari dibersihkan setiap kali pengguna
--   menandai dibaca.
-- - notification_preferences: kelompok yang dimatikan (hanya progres belajar, konten baru, dan
--   khusus role; transaksi serta akun dan sistem selalu aktif), pilihan email, dan pilihan
--   notifikasi per peran (Creator, Reviewer, Admin).
-- Pengguna hanya membaca miliknya; penulisan lewat fungsi yang memeriksa isian.

create table public.notification_reads (
  user_id uuid not null references auth.users (id) on delete cascade,
  notification_id text not null check (char_length(notification_id) between 1 and 200),
  read_at timestamptz not null default now(),
  primary key (user_id, notification_id)
);

create index notification_reads_user_read_idx on public.notification_reads (user_id, read_at);

create table public.notification_preferences (
  user_id uuid primary key references auth.users (id) on delete cascade,
  muted_groups text[] not null default '{}'
    check (muted_groups <@ array['progress', 'content', 'role']::text[]),
  email boolean not null default false,
  -- { "admin": ["moderasi", ...], "reviewer": [...], "creator": [...] }: id pilihan yang dimatikan.
  role_muted jsonb not null default '{}'::jsonb check (jsonb_typeof(role_muted) = 'object'),
  updated_at timestamptz not null default now()
);

alter table public.notification_reads enable row level security;
alter table public.notification_preferences enable row level security;
revoke all on public.notification_reads, public.notification_preferences from anon, authenticated;
grant select on public.notification_reads, public.notification_preferences to authenticated;

create policy "Pengguna membaca status dibaca miliknya"
  on public.notification_reads for select to authenticated using (user_id = (select auth.uid()));
create policy "Pengguna membaca preferensi notifikasinya"
  on public.notification_preferences for select to authenticated using (user_id = (select auth.uid()));

-- Menandai notifikasi sebagai dibaca. Maksimal 500 id per panggilan.
create function public.mark_notifications_read(p_ids text[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  added integer;
begin
  if me is null then
    raise exception 'belum_masuk' using errcode = '42501';
  end if;
  if p_ids is null or cardinality(p_ids) > 500
    or exists (select 1 from unnest(p_ids) as x(id) where x.id is null or char_length(x.id) not between 1 and 200)
  then
    raise exception 'isian_tidak_valid' using errcode = 'P0001';
  end if;

  insert into public.notification_reads (user_id, notification_id)
  select me, x.id from (select distinct unnest(p_ids) as id) x
  on conflict do nothing;
  get diagnostics added = row_count;

  delete from public.notification_reads where user_id = me and read_at < now() - interval '120 days';
  return added;
end;
$$;

-- Menyimpan preferensi notifikasi. Kelompok transaksi serta akun dan sistem tidak bisa dimatikan;
-- pilihan peran hanya untuk admin, reviewer, dan creator.
create function public.save_notification_preferences(p_muted_groups text[], p_email boolean, p_role_muted jsonb)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  saved public.notification_preferences%rowtype;
begin
  if me is null then
    raise exception 'belum_masuk' using errcode = '42501';
  end if;
  if p_muted_groups is null or not (p_muted_groups <@ array['progress', 'content', 'role']::text[])
    or p_email is null
    or p_role_muted is null or jsonb_typeof(p_role_muted) <> 'object'
    or exists (
      select 1 from jsonb_each(p_role_muted) r
      where r.key not in ('admin', 'reviewer', 'creator')
        or jsonb_typeof(r.value) <> 'array'
        or jsonb_array_length(r.value) > 20
        or exists (select 1 from jsonb_array_elements(r.value) v where jsonb_typeof(v) <> 'string' or char_length(v #>> '{}') > 60)
    )
  then
    raise exception 'isian_tidak_valid' using errcode = 'P0001';
  end if;

  insert into public.notification_preferences (user_id, muted_groups, email, role_muted, updated_at)
  values (me, array(select distinct unnest(p_muted_groups) order by 1), p_email, p_role_muted, now())
  on conflict (user_id) do update
    set muted_groups = excluded.muted_groups,
        email = excluded.email,
        role_muted = excluded.role_muted,
        updated_at = excluded.updated_at
  returning * into saved;

  return json_build_object('muted_groups', saved.muted_groups, 'email', saved.email, 'role_muted', saved.role_muted);
end;
$$;

revoke all on function public.mark_notifications_read(text[]) from public, anon;
revoke all on function public.save_notification_preferences(text[], boolean, jsonb) from public, anon;
grant execute on function public.mark_notifications_read(text[]) to authenticated;
grant execute on function public.save_notification_preferences(text[], boolean, jsonb) to authenticated;
