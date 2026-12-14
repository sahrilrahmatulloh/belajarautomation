-- 1. Status roadmap dan latihan Playground di database (PRD FR-16 G). Baris hanya ada untuk item
--    yang pernah diubah Admin; item lain memakai data awal di data/roadmap.ts dan
--    data/challenges.ts. Roadmap nonaktif tampil "Segera hadir" dan halamannya tidak bisa dibuka;
--    latihan nonaktif disembunyikan, halamannya tidak bisa dibuka, dan jawabannya tidak dinilai.
--    Semua orang boleh membaca (katalog publik, di-cache di server). Perubahan hanya lewat
--    admin_set_catalog_item yang dijalankan Server Action dengan service role, setelah sesi Admin
--    (aal2) dan aturan XP materi gratis diperiksa di server.
-- 2. Dashboard Admin: jumlah akun dengan penandaan Moderasi yang masih terbuka (PRD FR-16 A, D).

create table public.catalog_items (
  kind text not null check (kind in ('roadmap', 'latihan')),
  item_id text not null check (item_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  active boolean not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  primary key (kind, item_id)
);

alter table public.catalog_items enable row level security;
revoke all on public.catalog_items from anon, authenticated;
grant select (kind, item_id, active) on public.catalog_items to anon, authenticated;
create policy "Semua orang membaca status roadmap dan latihan"
  on public.catalog_items for select to anon, authenticated using (true);

-- p_before: status sebelum diubah (dari repository bila belum pernah diubah), dikirim server agar
-- log mencatat perubahan yang sebenarnya.
create function public.admin_set_catalog_item(
  p_admin uuid,
  p_kind text,
  p_id text,
  p_title text,
  p_before boolean,
  p_active boolean,
  p_reason text
)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  clean_reason text;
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

  if p_kind is null or p_kind not in ('roadmap', 'latihan')
    or p_id is null or p_id !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    or p_before is null or p_active is null
  then
    raise exception 'isian_tidak_valid' using errcode = 'P0001';
  end if;

  if p_before = p_active then
    raise exception 'status_sama' using errcode = 'P0001';
  end if;

  insert into public.catalog_items (kind, item_id, active, updated_at, updated_by)
  values (p_kind, p_id, p_active, now(), p_admin)
  on conflict (kind, item_id) do update
    set active = excluded.active,
        updated_at = excluded.updated_at,
        updated_by = excluded.updated_by;

  insert into public.admin_audit_logs (admin_id, action, target_user, reason, details)
  values (p_admin, 'catalog_item_update', null, clean_reason,
    jsonb_build_object('kind', p_kind, 'item_id', p_id, 'judul', p_title, 'before', p_before, 'after', p_active));

  return json_build_object('kind', p_kind, 'item_id', p_id, 'active', p_active);
end;
$$;

revoke all on function public.admin_set_catalog_item(uuid, text, text, text, boolean, boolean, text) from public, anon, authenticated;
grant execute on function public.admin_set_catalog_item(uuid, text, text, text, boolean, boolean, text) to service_role;

-- Dashboard Admin ditambah flagged_accounts: akun dengan penandaan Moderasi berstatus terbuka.
create or replace function public.admin_dashboard_stats(p_rank_thresholds integer[])
returns json
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  return json_build_object(
    'total_users', (select count(*) from public.profiles),
    'new_users_7d', (select count(*) from public.profiles where created_at >= now() - interval '7 days'),
    'active_users', (select count(*) from public.profiles where status = 'active'),
    'memberships', json_build_object(
      'pro', (select count(*) from public.profiles p where private.active_tier(p.id) = 'pro'),
      'premium', (select count(*) from public.profiles p where private.active_tier(p.id) = 'premium')
    ),
    'total_xp', (select coalesce(sum(total_xp), 0) from public.user_xp_summary),
    'flagged_accounts', (select count(distinct m.user_id) from public.moderation_flags m where m.status = 'terbuka'),
    'rank_counts', (
      select coalesce(json_agg(bucket.n order by bucket.position), '[]'::json)
      from (
        select t.position, (
          select count(*)
          from public.profiles p
          left join public.user_xp_summary s on s.user_id = p.id
          where coalesce(s.total_xp, 0) >= t.min_xp
            and (t.next_min is null or coalesce(s.total_xp, 0) < t.next_min)
        ) as n
        from (
          select position, min_xp, lead(min_xp) over (order by position) as next_min
          from unnest(p_rank_thresholds) with ordinality as x(min_xp, position)
        ) t
      ) bucket
    ),
    'recent_actions', (
      select coalesce(json_agg(row_to_json(a) order by a.created_at desc), '[]'::json)
      from (
        select l.action, l.reason, l.created_at,
          coalesce(nullif(target.display_name, ''), target_user.email) as target_name,
          coalesce(nullif(actor.display_name, ''), actor_user.email) as admin_name
        from public.admin_audit_logs l
        left join public.profiles target on target.id = l.target_user
        left join auth.users target_user on target_user.id = l.target_user
        left join public.profiles actor on actor.id = l.admin_id
        left join auth.users actor_user on actor_user.id = l.admin_id
        order by l.created_at desc
        limit 5
      ) a
    )
  );
end;
$$;
