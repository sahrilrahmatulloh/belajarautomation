-- Pengumuman Admin dari database (PRD FR-16 H dan 7.26): judul, isi, tautan tujuan, grup
-- notifikasi, target (semua pengguna, membership, atau peran), jadwal, status, dan pembuat.
--
-- - Admin dengan sesi verifikasi dua langkah (aal2) membuat draf, mengirim sekarang,
--   menjadwalkan, dan membatalkan jadwal. Setiap aksi tercatat di Log Aktivitas Admin.
-- - Pengumuman terjadwal dianggap terkirim begitu waktunya tiba, dihitung saat dibaca, sehingga
--   tidak butuh cron. Pembatalan hanya bisa sebelum waktu kirim.
-- - Pengguna membaca pengumuman terkirim yang sesuai targetnya lewat my_announcements. Tabel
--   tidak bisa dibaca langsung karena draf dan jadwal hanya untuk Admin.

create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  body text not null default '' check (char_length(body) <= 1000),
  -- Kosong berarti notifikasi dibuka di modal (PRD 4.4). Hanya tautan internal.
  href text not null default '' check (href = '' or (href ~ '^/([^/\s][^\s]*)?$' and char_length(href) <= 300)),
  notif_group text not null check (notif_group in ('content', 'system')),
  target_type text not null check (target_type in ('semua', 'membership', 'peran')),
  target_value text,
  status text not null check (status in ('draf', 'terjadwal', 'terkirim', 'dibatalkan')),
  scheduled_at timestamptz,
  sent_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (target_type = 'semua' and target_value is null)
    or (target_type = 'membership' and target_value in ('basic', 'pro', 'premium'))
    or (target_type = 'peran' and target_value in ('student', 'creator', 'reviewer', 'admin'))
  ),
  check (status <> 'terjadwal' or scheduled_at is not null),
  check (status <> 'terkirim' or sent_at is not null)
);

create index announcements_created_idx on public.announcements (created_at desc);

alter table public.announcements enable row level security;
revoke all on public.announcements from anon, authenticated;

create trigger announcements_set_updated_at
  before update on public.announcements
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- Status efektif: jadwal yang waktunya sudah lewat berarti terkirim pada waktu jadwalnya.
-- ---------------------------------------------------------------------------

create view private.announcements_effective
with (security_invoker = true)
as
select
  a.id,
  a.title,
  a.body,
  a.href,
  a.notif_group,
  a.target_type,
  a.target_value,
  case when a.status = 'terjadwal' and a.scheduled_at <= now() then 'terkirim' else a.status end as status,
  a.scheduled_at,
  case when a.status = 'terjadwal' and a.scheduled_at <= now() then a.scheduled_at else a.sent_at end as sent_at,
  a.created_by,
  a.created_at
from public.announcements a;

revoke all on private.announcements_effective from public, anon, authenticated;

create function private.announcement_json(p_id uuid)
returns json
language sql
stable
security definer
set search_path = ''
as $$
  select json_build_object(
    'id', e.id,
    'title', e.title,
    'body', e.body,
    'href', e.href,
    'group', e.notif_group,
    'target_type', e.target_type,
    'target_value', e.target_value,
    'status', e.status,
    'scheduled_at', e.scheduled_at,
    'sent_at', e.sent_at,
    'created_by', e.created_by,
    'created_by_name', coalesce(nullif(p.display_name, ''), u.email),
    'created_at', e.created_at
  )
  from private.announcements_effective e
  left join public.profiles p on p.id = e.created_by
  left join auth.users u on u.id = e.created_by
  where e.id = p_id;
$$;

revoke all on function private.announcement_json(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Admin: riwayat pengumuman dan perkiraan jumlah penerima per target (akun aktif).
-- ---------------------------------------------------------------------------

create function public.admin_announcements()
returns json
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  return json_build_object(
    'rows', (
      select coalesce(json_agg(private.announcement_json(a.id) order by a.created_at desc, a.id), '[]'::json)
      from public.announcements a
    ),
    'audience', (
      select json_build_object(
        'semua', count(*),
        'basic', count(*) filter (where t.tier = 'basic'),
        'pro', count(*) filter (where t.tier = 'pro'),
        'premium', count(*) filter (where t.tier = 'premium'),
        'student', count(*) filter (where 'student' = any (t.roles)),
        'creator', count(*) filter (where 'creator' = any (t.roles)),
        'reviewer', count(*) filter (where 'reviewer' = any (t.roles)),
        'admin', count(*) filter (where 'admin' = any (t.roles))
      )
      from (
        select
          private.active_tier(p.id) as tier,
          array(select r.role::text from public.user_roles r where r.user_id = p.id) as roles
        from public.profiles p
        where p.status = 'active'
      ) t
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin: simpan draf, kirim sekarang, atau jadwalkan. p_id diisi untuk mengubah draf.
-- ---------------------------------------------------------------------------

create function public.admin_save_announcement(
  p_id uuid,
  p_title text,
  p_body text,
  p_href text,
  p_group text,
  p_target_type text,
  p_target_value text,
  p_mode text,
  p_scheduled_at timestamptz default null
)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  admin_id uuid := private.require_admin();
  clean_title text := btrim(coalesce(p_title, ''));
  clean_body text := btrim(coalesce(p_body, ''));
  clean_href text := btrim(coalesce(p_href, ''));
  next_status text;
  next_scheduled timestamptz;
  next_sent timestamptz;
  previous public.announcements%rowtype;
  saved_id uuid;
begin
  if p_mode is null or p_mode not in ('draf', 'kirim', 'jadwal') then
    raise exception 'isian_tidak_valid' using errcode = 'P0001';
  end if;
  if clean_title = '' then
    raise exception 'judul_wajib' using errcode = 'P0001';
  end if;
  if p_mode <> 'draf' and clean_body = '' then
    raise exception 'isi_wajib' using errcode = 'P0001';
  end if;
  if char_length(clean_title) > 120 or char_length(clean_body) > 1000 then
    raise exception 'teks_terlalu_panjang' using errcode = 'P0001';
  end if;
  if clean_href <> '' and (clean_href !~ '^/([^/\s][^\s]*)?$' or char_length(clean_href) > 300) then
    raise exception 'tautan_tidak_valid' using errcode = 'P0001';
  end if;
  if p_group is null or p_group not in ('content', 'system') then
    raise exception 'isian_tidak_valid' using errcode = 'P0001';
  end if;
  if not (
    (p_target_type = 'semua' and p_target_value is null)
    or (p_target_type = 'membership' and p_target_value in ('basic', 'pro', 'premium'))
    or (p_target_type = 'peran' and p_target_value in ('student', 'creator', 'reviewer', 'admin'))
  ) then
    raise exception 'target_tidak_valid' using errcode = 'P0001';
  end if;

  if p_mode = 'jadwal' then
    if p_scheduled_at is null then
      raise exception 'jadwal_wajib' using errcode = 'P0001';
    end if;
    if p_scheduled_at <= now() then
      raise exception 'jadwal_lewat' using errcode = 'P0001';
    end if;
  end if;

  next_status := case p_mode when 'kirim' then 'terkirim' when 'jadwal' then 'terjadwal' else 'draf' end;
  next_scheduled := case when p_mode = 'jadwal' then p_scheduled_at end;
  next_sent := case when p_mode = 'kirim' then now() end;

  if p_id is not null then
    select * into previous from public.announcements where id = p_id for update;
    if not found then
      raise exception 'pengumuman_tidak_ditemukan' using errcode = 'P0001';
    end if;
    if previous.status <> 'draf' then
      raise exception 'bukan_draf' using errcode = 'P0001';
    end if;
    update public.announcements
    set title = clean_title,
        body = clean_body,
        href = clean_href,
        notif_group = p_group,
        target_type = p_target_type,
        target_value = p_target_value,
        status = next_status,
        scheduled_at = next_scheduled,
        sent_at = next_sent
    where id = p_id
    returning id into saved_id;
  else
    insert into public.announcements (title, body, href, notif_group, target_type, target_value, status, scheduled_at, sent_at, created_by)
    values (clean_title, clean_body, clean_href, p_group, p_target_type, p_target_value, next_status, next_scheduled, next_sent, admin_id)
    returning id into saved_id;
  end if;

  insert into public.admin_audit_logs (admin_id, action, target_user, reason, details)
  values (
    admin_id,
    case p_mode when 'kirim' then 'announcement_send' when 'jadwal' then 'announcement_schedule' else 'announcement_draft' end,
    null,
    null,
    jsonb_build_object(
      'announcement_id', saved_id,
      'judul', clean_title,
      'target_type', p_target_type,
      'target_value', p_target_value,
      'scheduled_at', next_scheduled,
      'edited_draft', p_id is not null
    )
  );

  return private.announcement_json(saved_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin: batalkan pengumuman terjadwal yang belum terkirim. Catatannya tetap di riwayat.
-- ---------------------------------------------------------------------------

create function public.admin_cancel_announcement(p_id uuid)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  admin_id uuid := private.require_admin();
  previous public.announcements%rowtype;
begin
  select * into previous from public.announcements where id = p_id for update;
  if not found then
    raise exception 'pengumuman_tidak_ditemukan' using errcode = 'P0001';
  end if;
  if previous.status = 'terjadwal' and previous.scheduled_at <= now() then
    raise exception 'sudah_terkirim' using errcode = 'P0001';
  end if;
  if previous.status <> 'terjadwal' then
    raise exception 'bukan_terjadwal' using errcode = 'P0001';
  end if;

  update public.announcements set status = 'dibatalkan' where id = p_id;

  insert into public.admin_audit_logs (admin_id, action, target_user, reason, details)
  values (
    admin_id,
    'announcement_cancel',
    null,
    null,
    jsonb_build_object(
      'announcement_id', p_id,
      'judul', previous.title,
      'target_type', previous.target_type,
      'target_value', previous.target_value,
      'scheduled_at', previous.scheduled_at
    )
  );

  return private.announcement_json(p_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Pengguna: pengumuman terkirim yang sesuai targetnya, 90 hari terakhir (PRD 4.4 Penyimpanan),
-- dan hanya yang terkirim setelah akunnya dibuat. Membership dan peran dibaca saat ini.
-- ---------------------------------------------------------------------------

create function public.my_announcements()
returns json
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select
      p.id,
      p.created_at,
      private.active_tier(p.id) as tier,
      array(select r.role::text from public.user_roles r where r.user_id = p.id) as roles
    from public.profiles p
    where p.id = (select auth.uid())
  )
  select coalesce(json_agg(json_build_object(
    'id', e.id,
    'title', e.title,
    'body', e.body,
    'href', e.href,
    'group', e.notif_group,
    'sent_at', e.sent_at
  ) order by e.sent_at desc), '[]'::json)
  from (
    select e.*
    from private.announcements_effective e
    cross join me
    where e.status = 'terkirim'
      and e.sent_at >= me.created_at
      and e.sent_at > now() - interval '90 days'
      and (
        e.target_type = 'semua'
        or (e.target_type = 'membership' and e.target_value = me.tier)
        or (e.target_type = 'peran' and e.target_value = any (me.roles))
      )
    order by e.sent_at desc
    limit 50
  ) e;
$$;

revoke all on function public.admin_announcements() from public, anon;
revoke all on function public.admin_save_announcement(uuid, text, text, text, text, text, text, text, timestamptz) from public, anon;
revoke all on function public.admin_cancel_announcement(uuid) from public, anon;
revoke all on function public.my_announcements() from public, anon;
grant execute on function public.admin_announcements() to authenticated;
grant execute on function public.admin_save_announcement(uuid, text, text, text, text, text, text, text, timestamptz) to authenticated;
grant execute on function public.admin_cancel_announcement(uuid) to authenticated;
grant execute on function public.my_announcements() to authenticated;
