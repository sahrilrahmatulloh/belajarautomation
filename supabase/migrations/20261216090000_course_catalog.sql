-- Status katalog course di database (PRD FR-16 G): status katalog (available, coming-soon),
-- status konten (ready, draft), dan tingkat akses (free, premium). Baris hanya ada untuk course
-- yang pernah diubah Admin; course lain memakai data awal di data/courses.ts.
--
-- Semua orang boleh membaca (katalog bersifat publik, di-cache di server). Perubahan hanya lewat
-- admin_set_course_catalog yang dijalankan Server Action dengan service role, setelah sesi Admin
-- (aal2) dan aturan yang butuh data katalog di repository (course fondasi, XP materi gratis,
-- status ready di UAT dan Production) diperiksa di server.

create table public.course_catalog (
  course_slug text primary key check (course_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  availability text not null check (availability in ('available', 'coming-soon')),
  content_status text not null check (content_status in ('ready', 'draft')),
  access text not null check (access in ('free', 'premium')),
  -- Tanggal course mulai tersedia (WIB), untuk notifikasi "Course baru tersedia" (PRD 4.4).
  released_at date,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

alter table public.course_catalog enable row level security;
revoke all on public.course_catalog from anon, authenticated;
grant select on public.course_catalog to anon, authenticated;
create policy "Semua orang membaca katalog course"
  on public.course_catalog for select to anon, authenticated using (true);

-- p_before: status course sebelum diubah (dari repository bila belum pernah diubah), dikirim
-- server agar log mencatat perubahan yang sebenarnya.
create function public.admin_set_course_catalog(
  p_admin uuid,
  p_slug text,
  p_title text,
  p_before jsonb,
  p_availability text,
  p_content_status text,
  p_access text,
  p_reason text
)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  clean_reason text;
  previous public.course_catalog%rowtype;
  before_availability text := p_before ->> 'availability';
  before_access text := p_before ->> 'access';
  next_released date;
  saved public.course_catalog%rowtype;
begin
  if not exists (
    select 1
    from public.user_roles r
    join public.profiles p on p.id = r.user_id
    where r.user_id = p_admin and r.role = 'admin' and p.status = 'active'
  ) then
    raise exception 'bukan_admin' using errcode = '42501';
  end if;

  clean_reason := private.require_reason(p_reason);

  if p_slug is null or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    or p_availability not in ('available', 'coming-soon')
    or p_content_status not in ('ready', 'draft')
    or p_access not in ('free', 'premium')
    or before_availability not in ('available', 'coming-soon')
    or before_access not in ('free', 'premium')
  then
    raise exception 'isian_tidak_valid' using errcode = 'P0001';
  end if;

  -- Course gratis tidak dapat dijadikan premium setelah ada pengguna yang mempelajarinya.
  if before_access = 'free' and p_access = 'premium'
    and exists (select 1 from public.lesson_progress where course_slug = p_slug)
  then
    raise exception 'course_sudah_dipelajari' using errcode = 'P0001';
  end if;

  select * into previous from public.course_catalog where course_slug = p_slug;

  next_released := case
    when p_availability = 'coming-soon' then null
    when before_availability = 'coming-soon' then (now() at time zone 'Asia/Jakarta')::date
    else previous.released_at
  end;

  insert into public.course_catalog (course_slug, availability, content_status, access, released_at, updated_at, updated_by)
  values (p_slug, p_availability, p_content_status, p_access, next_released, now(), p_admin)
  on conflict (course_slug) do update
    set availability = excluded.availability,
        content_status = excluded.content_status,
        access = excluded.access,
        released_at = excluded.released_at,
        updated_at = excluded.updated_at,
        updated_by = excluded.updated_by
  returning * into saved;

  insert into public.admin_audit_logs (admin_id, action, target_user, reason, details)
  values (p_admin, 'catalog_course_update', null, clean_reason,
    jsonb_build_object(
      'course_slug', p_slug,
      'judul', p_title,
      'before', p_before,
      'after', jsonb_build_object('availability', p_availability, 'content_status', p_content_status, 'access', p_access)
    ));

  return json_build_object(
    'course_slug', saved.course_slug,
    'availability', saved.availability,
    'content_status', saved.content_status,
    'access', saved.access,
    'released_at', saved.released_at
  );
end;
$$;

revoke all on function public.admin_set_course_catalog(uuid, text, text, jsonb, text, text, text, text) from public, anon, authenticated;
grant execute on function public.admin_set_course_catalog(uuid, text, text, jsonb, text, text, text, text) to service_role;
