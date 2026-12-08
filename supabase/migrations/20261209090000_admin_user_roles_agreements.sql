-- Detail pengguna untuk Admin (PRD FR-16 C): admin_get_user ditambah riwayat perubahan peran
-- (dari admin_audit_logs, dicatat admin_set_role) dan riwayat kesepakatan Creator
-- (creator_agreements, dicatat admin_record_agreement). Panduan Backend Konten Bagian B, PR 2.
-- Hak akses tetap: hanya Admin dengan sesi verifikasi dua langkah (aal2).

create or replace function public.admin_get_user(p_user uuid)
returns json
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result json;
begin
  perform private.require_admin();
  select json_build_object(
    'user_id', p.id,
    'display_name', p.display_name,
    'username', p.username,
    'email', u.email,
    'status', p.status,
    'created_at', p.created_at,
    'total_xp', coalesce(s.total_xp, 0),
    'lessons_completed', coalesce(s.lessons_completed, 0),
    'challenges_completed', coalesce(s.challenges_completed, 0),
    'tier', private.active_tier(p.id),
    'roles', coalesce((select json_agg(ur.role order by ur.role) from public.user_roles ur where ur.user_id = p.id), '[]'::json),
    'xp_corrections', coalesce((
      select json_agg(json_build_object('amount', x.xp, 'reason', x.reason, 'created_at', x.created_at) order by x.created_at desc)
      from (select * from public.xp_transactions where user_id = p.id and source_type = 'correction' order by created_at desc limit 20) x
    ), '[]'::json),
    'memberships', coalesce((
      select json_agg(json_build_object(
        'id', g.id, 'tier', g.tier, 'source', g.source, 'reason', g.reason,
        'starts_at', g.starts_at, 'ends_at', g.ends_at,
        'revoked_at', g.revoked_at, 'revoke_reason', g.revoke_reason
      ) order by g.created_at desc)
      from (select * from public.membership_grants where user_id = p.id order by created_at desc limit 20) g
    ), '[]'::json),
    'role_history', coalesce((
      select json_agg(json_build_object(
        'action', case when l.action = 'role_add' then 'tambah' else 'cabut' end,
        'role', l.details ->> 'role',
        'reason', l.reason,
        'admin_name', a.display_name,
        'created_at', l.created_at
      ) order by l.created_at desc, l.id desc)
      from (
        select * from public.admin_audit_logs
        where target_user = p.id and action in ('role_add', 'role_remove')
        order by created_at desc, id desc limit 20
      ) l
      left join public.profiles a on a.id = l.admin_id
    ), '[]'::json),
    'agreements', coalesce((
      select json_agg(json_build_object(
        'id', c.id,
        'signed_on', c.signed_on,
        'document', c.document,
        'recorded_by_name', r.display_name,
        'created_at', c.created_at
      ) order by c.created_at desc, c.id desc)
      from (
        select * from public.creator_agreements
        where user_id = p.id
        order by created_at desc, id desc limit 20
      ) c
      left join public.profiles r on r.id = c.recorded_by
    ), '[]'::json)
  ) into result
  from public.profiles p
  join auth.users u on u.id = p.id
  left join public.user_xp_summary s on s.user_id = p.id
  where p.id = p_user;

  if result is null then
    raise exception 'pengguna_tidak_ditemukan' using errcode = 'P0001';
  end if;
  return result;
end;
$$;

revoke all on function public.admin_get_user(uuid) from public, anon;
grant execute on function public.admin_get_user(uuid) to authenticated;
