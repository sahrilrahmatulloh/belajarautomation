-- Log Aktivitas Admin dari database (PRD FR-16 J): seluruh aksi Admin dengan waktu, Admin,
-- aksi, target, dan alasan; pencarian dan filter Admin, jenis aksi, serta rentang tanggal WIB.
-- Hanya Admin dengan sesi verifikasi dua langkah (aal2). Log tidak dapat diubah atau dihapus.

-- ---------------------------------------------------------------------------
-- Log hanya bisa ditambah. Satu-satunya perubahan yang diizinkan adalah pengosongan
-- admin_id atau target_user oleh foreign key saat akun dihapus (on delete set null).
-- ---------------------------------------------------------------------------

create function private.block_audit_log_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE'
    and new.id = old.id
    and new.action = old.action
    and new.reason is not distinct from old.reason
    and new.details = old.details
    and new.created_at = old.created_at
    and (new.admin_id is not distinct from old.admin_id or new.admin_id is null)
    and (new.target_user is not distinct from old.target_user or new.target_user is null)
  then
    return new;
  end if;
  raise exception 'log_tidak_dapat_diubah' using errcode = '42501';
end;
$$;

create trigger admin_audit_logs_append_only
  before update or delete on public.admin_audit_logs
  for each row execute function private.block_audit_log_change();

create trigger admin_audit_logs_no_truncate
  before truncate on public.admin_audit_logs
  for each statement execute function private.block_audit_log_change();

-- Filter rentang tanggal memakai hari WIB (PRD FR-16 Prinsip).
create index admin_audit_logs_created_idx on public.admin_audit_logs (created_at desc, id desc);

-- ---------------------------------------------------------------------------
-- Daftar log untuk Panel Admin, 20 baris per halaman, terbaru di atas.
-- p_query mencari nama, username, dan email target maupun Admin, alasan, serta judul konten.
-- ---------------------------------------------------------------------------

create function public.admin_audit_log(
  p_query text default '',
  p_admin uuid default null,
  p_action text default null,
  p_from date default null,
  p_to date default null,
  p_page integer default 1
)
returns json
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  page_size constant integer := 20;
  needle text := lower(btrim(coalesce(p_query, '')));
  page_number integer := greatest(coalesce(p_page, 1), 1);
  result json;
begin
  perform private.require_admin();

  with entries as (
    select
      l.id,
      l.action,
      l.reason,
      l.details,
      l.created_at,
      l.admin_id,
      coalesce(nullif(actor.display_name, ''), actor_user.email) as admin_name,
      l.target_user,
      coalesce(nullif(target.display_name, ''), target_user.email) as target_name,
      target.username as target_username,
      lower(concat_ws(' ',
        target.display_name, target.username, target_user.email,
        actor.display_name, actor.username, actor_user.email,
        l.reason, l.details ->> 'judul'
      )) as haystack
    from public.admin_audit_logs l
    left join public.profiles target on target.id = l.target_user
    left join auth.users target_user on target_user.id = l.target_user
    left join public.profiles actor on actor.id = l.admin_id
    left join auth.users actor_user on actor_user.id = l.admin_id
  ),
  filtered as (
    select *
    from entries e
    where (needle = '' or strpos(e.haystack, needle) > 0)
      and (p_admin is null or e.admin_id = p_admin)
      and (p_action is null or p_action = '' or e.action = p_action)
      and (p_from is null or (e.created_at at time zone 'Asia/Jakarta')::date >= p_from)
      and (p_to is null or (e.created_at at time zone 'Asia/Jakarta')::date <= p_to)
  )
  select json_build_object(
    'total', (select count(*) from filtered),
    'page_size', page_size,
    'rows', coalesce((
      select json_agg(json_build_object(
        'id', f.id,
        'action', f.action,
        'reason', f.reason,
        'details', f.details,
        'created_at', f.created_at,
        'admin_id', f.admin_id,
        'admin_name', f.admin_name,
        'target_user', f.target_user,
        'target_name', f.target_name,
        'target_username', f.target_username
      ) order by f.created_at desc, f.id desc)
      from (
        select * from filtered
        order by created_at desc, id desc
        limit page_size offset (page_number - 1) * page_size
      ) f
    ), '[]'::json),
    'admins', coalesce((
      select json_agg(json_build_object('id', a.admin_id, 'name', a.admin_name) order by a.admin_name)
      from (select distinct admin_id, admin_name from entries where admin_id is not null) a
    ), '[]'::json)
  ) into result;

  return result;
end;
$$;

revoke all on function public.admin_audit_log(text, uuid, text, date, date, integer) from public, anon;
grant execute on function public.admin_audit_log(text, uuid, text, date, date, integer) to authenticated;
