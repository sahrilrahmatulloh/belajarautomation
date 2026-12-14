-- Laporan Admin dari database (PRD FR-16 I): pengguna baru, pengguna aktif 7 dan 30 hari, course
-- yang dimulai dan diselesaikan, serta konten terbit, dengan rentang tanggal WIB.
--
-- - Pengguna aktif: login (auth.users.last_sign_in_at) atau aktivitas belajar (lesson selesai,
--   percobaan kuis dan latihan, atau XP) dalam 7 atau 30 x 24 jam terakhir. Selalu dihitung dari
--   saat ini, tidak mengikuti rentang tanggal.
-- - Course dimulai: akun yang lesson pertamanya di course itu selesai dalam rentang. Course
--   diselesaikan: bonus XP course (semua lesson selesai) tercatat dalam rentang.
-- - Penjualan belum ada sampai pembayaran tersambung (Fase 5), jadi tidak dihitung di sini.
-- Hanya Admin dengan sesi aal2; hanya membaca, tidak dicatat di log Admin.

create index if not exists lesson_progress_course_idx on public.lesson_progress (course_slug, user_id, completed_at);
create index if not exists content_status_events_action_idx on public.content_status_events (action, created_at);

create function public.admin_report(p_from date default null, p_to date default null)
returns json
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  tz constant text := 'Asia/Jakarta';
begin
  perform private.require_admin();

  return json_build_object(
    'new_users', (
      select count(*)
      from public.profiles p
      where (p_from is null or (p.created_at at time zone tz)::date >= p_from)
        and (p_to is null or (p.created_at at time zone tz)::date <= p_to)
    ),
    'active_7d', private.active_users_within(interval '7 days'),
    'active_30d', private.active_users_within(interval '30 days'),
    'courses', (
      select coalesce(json_agg(row_to_json(c) order by c.started desc, c.completed desc, c.course_slug), '[]'::json)
      from (
        select
          slugs.course_slug,
          (
            select count(*)
            from (
              select lp.user_id, min(lp.completed_at) as first_at
              from public.lesson_progress lp
              where lp.course_slug = slugs.course_slug
              group by lp.user_id
            ) firsts
            where (p_from is null or (firsts.first_at at time zone tz)::date >= p_from)
              and (p_to is null or (firsts.first_at at time zone tz)::date <= p_to)
          ) as started,
          (
            select count(*)
            from public.xp_transactions t
            where t.source_type = 'course'
              and t.source_id = slugs.course_slug
              and (p_from is null or (t.created_at at time zone tz)::date >= p_from)
              and (p_to is null or (t.created_at at time zone tz)::date <= p_to)
          ) as completed
        from (select distinct lp.course_slug from public.lesson_progress lp) slugs
      ) c
      where c.started > 0 or c.completed > 0
    ),
    'published', (
      select coalesce(json_agg(row_to_json(e) order by e.published_at desc, e.id desc), '[]'::json)
      from (
        select ev.id, ev.content_id, nullif(ci.judul, '') as title, ci.type, ev.created_at as published_at
        from public.content_status_events ev
        join public.content_items ci on ci.id = ev.content_id
        where ev.action = 'terbitkan'
          and (p_from is null or (ev.created_at at time zone tz)::date >= p_from)
          and (p_to is null or (ev.created_at at time zone tz)::date <= p_to)
      ) e
    )
  );
end;
$$;

-- Jumlah akun yang login atau belajar dalam selang waktu terakhir.
create function private.active_users_within(p_window interval)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)
  from public.profiles p
  join auth.users u on u.id = p.id
  where u.last_sign_in_at >= now() - p_window
     or exists (select 1 from public.lesson_progress lp where lp.user_id = p.id and lp.completed_at >= now() - p_window)
     or exists (select 1 from public.challenge_attempts ca where ca.user_id = p.id and ca.created_at >= now() - p_window)
     or exists (select 1 from public.xp_transactions t where t.user_id = p.id and t.created_at >= now() - p_window);
$$;

revoke all on function public.admin_report(date, date) from public, anon;
grant execute on function public.admin_report(date, date) to authenticated;
revoke all on function private.active_users_within(interval) from public, anon, authenticated;
