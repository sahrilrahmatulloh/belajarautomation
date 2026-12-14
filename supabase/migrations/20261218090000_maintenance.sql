-- Mode Maintenance dari database (PRD FR-16 K dan 7.27): waktu mulai, perkiraan selesai, lama
-- tahap Persiapan, pesan, status, Admin pembuat, serta waktu dan Admin yang mengakhirinya.
--
-- - Tahap Terjadwal, Persiapan, dan Aktif dihitung dari waktu; yang disimpan hanya status
--   terjadwal, selesai, atau dibatalkan. Hanya satu jadwal terjadwal pada satu waktu.
-- - Semua orang (termasuk tamu) membaca status lewat maintenance_status, dipakai banner, popup,
--   dan pemeriksaan di server (proxy) yang menjawab 503 selama Aktif.
-- - maintenance_bypass memberi tahu proxy apakah pemanggil Admin aktif; tidak butuh aal2 agar
--   Admin tetap bisa masuk dan memverifikasi kode authenticator selama Aktif.
-- - Menjadwalkan, mengubah, membatalkan, dan mengakhiri hanya oleh Admin aal2, dengan alasan,
--   tercatat di log Admin. Menjadwalkan, mengubah, dan membatalkan juga mengirim pengumuman ke
--   semua pengguna (grup Akun dan sistem); teksnya disusun aplikasi agar format waktunya sama
--   dengan banner.

create table public.maintenance_windows (
  id uuid primary key default gen_random_uuid(),
  start_at timestamptz not null,
  estimated_end_at timestamptz not null,
  prep_minutes integer not null check (prep_minutes in (5, 10, 20, 30, 60)),
  message text not null check (char_length(message) between 1 and 500),
  status text not null default 'terjadwal' check (status in ('terjadwal', 'selesai', 'dibatalkan')),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  ended_at timestamptz,
  ended_by uuid references auth.users (id) on delete set null,
  check (estimated_end_at > start_at),
  check ((status = 'selesai') = (ended_at is not null))
);

-- Hanya satu jadwal yang berjalan.
create unique index maintenance_windows_one_scheduled on public.maintenance_windows ((true)) where status = 'terjadwal';
create index maintenance_windows_created_idx on public.maintenance_windows (created_at desc);

alter table public.maintenance_windows enable row level security;
revoke all on public.maintenance_windows from anon, authenticated;

create trigger maintenance_windows_set_updated_at
  before update on public.maintenance_windows
  for each row execute function private.set_updated_at();

create function private.maintenance_json(p_id uuid)
returns json
language sql
stable
security definer
set search_path = ''
as $$
  select json_build_object(
    'id', w.id,
    'start_at', w.start_at,
    'estimated_end_at', w.estimated_end_at,
    'prep_minutes', w.prep_minutes,
    'message', w.message,
    'status', w.status,
    'created_by', w.created_by,
    'created_by_name', coalesce(nullif(creator.display_name, ''), creator_user.email),
    'created_at', w.created_at,
    'ended_at', w.ended_at,
    'ended_by_name', coalesce(nullif(ender.display_name, ''), ender_user.email)
  )
  from public.maintenance_windows w
  left join public.profiles creator on creator.id = w.created_by
  left join auth.users creator_user on creator_user.id = w.created_by
  left join public.profiles ender on ender.id = w.ended_by
  left join auth.users ender_user on ender_user.id = w.ended_by
  where w.id = p_id;
$$;

revoke all on function private.maintenance_json(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Status untuk semua orang: jadwal yang berjalan (atau null) dan maintenance terakhir yang
-- selesai dalam 7 hari (untuk menghentikan batas waktu kuis selama maintenance, PRD FR-16 K).
-- Tanpa nama Admin.
-- ---------------------------------------------------------------------------

create function public.maintenance_status()
returns json
language sql
stable
security definer
set search_path = ''
as $$
  select json_build_object(
    'current', (
      select json_build_object('id', w.id, 'start_at', w.start_at, 'estimated_end_at', w.estimated_end_at, 'prep_minutes', w.prep_minutes, 'message', w.message)
      from public.maintenance_windows w
      where w.status = 'terjadwal'
    ),
    'last_ended', (
      select json_build_object('id', w.id, 'start_at', w.start_at, 'ended_at', w.ended_at)
      from public.maintenance_windows w
      where w.status = 'selesai' and w.ended_at > now() - interval '7 days'
      order by w.ended_at desc
      limit 1
    )
  );
$$;

-- Admin aktif boleh membuka situs selama maintenance Aktif (tanpa syarat aal2, agar bisa masuk
-- dan memverifikasi authenticator). Hak Admin tetap dijaga aal2 di setiap fungsi Admin.
create function public.maintenance_bypass()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles r
    join public.profiles p on p.id = r.user_id
    where r.user_id = (select auth.uid()) and r.role = 'admin' and p.status = 'active'
  );
$$;

-- ---------------------------------------------------------------------------
-- Admin
-- ---------------------------------------------------------------------------

create function public.admin_maintenance_windows()
returns json
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  return (
    select coalesce(json_agg(private.maintenance_json(w.id) order by w.created_at desc, w.id), '[]'::json)
    from public.maintenance_windows w
  );
end;
$$;

-- Pengumuman otomatis ke semua pengguna, grup Akun dan sistem (PRD FR-16 K dan 4.4).
create function private.announce_maintenance(p_admin uuid, p_title text, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(btrim(p_title), '') = '' or coalesce(btrim(p_body), '') = '' then
    raise exception 'isian_tidak_valid' using errcode = 'P0001';
  end if;
  insert into public.announcements (title, body, href, notif_group, target_type, target_value, status, sent_at, created_by)
  values (left(btrim(p_title), 120), left(btrim(p_body), 1000), '', 'system', 'semua', null, 'terkirim', now(), p_admin);
end;
$$;

revoke all on function private.announce_maintenance(uuid, text, text) from public, anon, authenticated;

create function private.maintenance_snapshot(w public.maintenance_windows)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object('start_at', w.start_at, 'estimated_end_at', w.estimated_end_at, 'prep_minutes', w.prep_minutes, 'message', w.message, 'status', w.status);
$$;

revoke all on function private.maintenance_snapshot(public.maintenance_windows) from public, anon, authenticated;

-- Menjadwalkan (p_id null) atau mengubah jadwal yang belum Aktif.
create function public.admin_save_maintenance(
  p_id uuid,
  p_start_at timestamptz,
  p_estimated_end_at timestamptz,
  p_prep_minutes integer,
  p_message text,
  p_reason text,
  p_notice_title text,
  p_notice_body text
)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  admin_id uuid := private.require_admin();
  clean_reason text := private.require_reason(p_reason);
  clean_message text := btrim(coalesce(p_message, ''));
  previous public.maintenance_windows%rowtype;
  saved public.maintenance_windows%rowtype;
begin
  if p_prep_minutes is null or p_prep_minutes not in (5, 10, 20, 30, 60) then
    raise exception 'persiapan_tidak_valid' using errcode = 'P0001';
  end if;
  if p_start_at is null then
    raise exception 'mulai_wajib' using errcode = 'P0001';
  end if;
  -- Paling cepat saat ini ditambah Persiapan; toleransi satu menit karena isian hanya sampai menit.
  if p_start_at < now() + make_interval(mins => p_prep_minutes - 1) then
    raise exception 'mulai_terlalu_cepat' using errcode = 'P0001';
  end if;
  if p_estimated_end_at is null or p_estimated_end_at <= p_start_at then
    raise exception 'selesai_tidak_valid' using errcode = 'P0001';
  end if;
  if clean_message = '' or char_length(clean_message) > 500 then
    raise exception 'pesan_wajib' using errcode = 'P0001';
  end if;

  if p_id is not null then
    select * into previous from public.maintenance_windows where id = p_id for update;
    if not found then
      raise exception 'maintenance_tidak_ditemukan' using errcode = 'P0001';
    end if;
    if previous.status <> 'terjadwal' then
      raise exception 'maintenance_sudah_berakhir' using errcode = 'P0001';
    end if;
    if previous.start_at <= now() then
      raise exception 'maintenance_aktif' using errcode = 'P0001';
    end if;
    update public.maintenance_windows
    set start_at = p_start_at, estimated_end_at = p_estimated_end_at, prep_minutes = p_prep_minutes, message = clean_message
    where id = p_id
    returning * into saved;
  else
    if exists (select 1 from public.maintenance_windows where status = 'terjadwal') then
      raise exception 'maintenance_sudah_dijadwalkan' using errcode = 'P0001';
    end if;
    insert into public.maintenance_windows (start_at, estimated_end_at, prep_minutes, message, created_by)
    values (p_start_at, p_estimated_end_at, p_prep_minutes, clean_message, admin_id)
    returning * into saved;
  end if;

  perform private.announce_maintenance(admin_id, p_notice_title, p_notice_body);

  insert into public.admin_audit_logs (admin_id, action, target_user, reason, details)
  values (
    admin_id,
    case when p_id is null then 'maintenance_schedule' else 'maintenance_update' end,
    null,
    clean_reason,
    jsonb_build_object(
      'maintenance_id', saved.id,
      'before', case when p_id is null then null else private.maintenance_snapshot(previous) end,
      'after', private.maintenance_snapshot(saved)
    )
  );

  return private.maintenance_json(saved.id);
end;
$$;

create function public.admin_cancel_maintenance(p_id uuid, p_reason text, p_notice_title text, p_notice_body text)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  admin_id uuid := private.require_admin();
  clean_reason text := private.require_reason(p_reason);
  previous public.maintenance_windows%rowtype;
  saved public.maintenance_windows%rowtype;
begin
  select * into previous from public.maintenance_windows where id = p_id for update;
  if not found then
    raise exception 'maintenance_tidak_ditemukan' using errcode = 'P0001';
  end if;
  if previous.status <> 'terjadwal' then
    raise exception 'maintenance_sudah_berakhir' using errcode = 'P0001';
  end if;
  if previous.start_at <= now() then
    raise exception 'maintenance_aktif' using errcode = 'P0001';
  end if;

  update public.maintenance_windows set status = 'dibatalkan' where id = p_id returning * into saved;
  perform private.announce_maintenance(admin_id, p_notice_title, p_notice_body);

  insert into public.admin_audit_logs (admin_id, action, target_user, reason, details)
  values (admin_id, 'maintenance_cancel', null, clean_reason,
    jsonb_build_object('maintenance_id', p_id, 'before', private.maintenance_snapshot(previous), 'after', private.maintenance_snapshot(saved)));

  return private.maintenance_json(p_id);
end;
$$;

-- Admin mengakhiri maintenance yang sedang Aktif secara manual.
create function public.admin_end_maintenance(p_id uuid, p_reason text)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  admin_id uuid := private.require_admin();
  clean_reason text := private.require_reason(p_reason);
  previous public.maintenance_windows%rowtype;
  saved public.maintenance_windows%rowtype;
begin
  select * into previous from public.maintenance_windows where id = p_id for update;
  if not found then
    raise exception 'maintenance_tidak_ditemukan' using errcode = 'P0001';
  end if;
  if previous.status <> 'terjadwal' or previous.start_at > now() then
    raise exception 'maintenance_belum_aktif' using errcode = 'P0001';
  end if;

  update public.maintenance_windows
  set status = 'selesai', ended_at = now(), ended_by = admin_id
  where id = p_id
  returning * into saved;

  insert into public.admin_audit_logs (admin_id, action, target_user, reason, details)
  values (admin_id, 'maintenance_end', null, clean_reason,
    jsonb_build_object('maintenance_id', p_id, 'before', private.maintenance_snapshot(previous), 'after', private.maintenance_snapshot(saved)));

  return private.maintenance_json(p_id);
end;
$$;

revoke all on function public.maintenance_status() from public;
revoke all on function public.maintenance_bypass() from public, anon;
revoke all on function public.admin_maintenance_windows() from public, anon;
revoke all on function public.admin_save_maintenance(uuid, timestamptz, timestamptz, integer, text, text, text, text) from public, anon;
revoke all on function public.admin_cancel_maintenance(uuid, text, text, text) from public, anon;
revoke all on function public.admin_end_maintenance(uuid, text) from public, anon;
grant execute on function public.maintenance_status() to anon, authenticated;
grant execute on function public.maintenance_bypass() to authenticated;
grant execute on function public.admin_maintenance_windows() to authenticated;
grant execute on function public.admin_save_maintenance(uuid, timestamptz, timestamptz, integer, text, text, text, text) to authenticated;
grant execute on function public.admin_cancel_maintenance(uuid, text, text, text) to authenticated;
grant execute on function public.admin_end_maintenance(uuid, text) to authenticated;
