-- Kuis Modul dan aturan penyelesaian modul (PRD FR-04 A dan FR-05, v2.70).
-- - Modul selesai saat seluruh lesson-nya selesai dan Kuis Modul lulus. Modul tanpa Kuis Modul
--   aktif selesai dari lesson saja (masa peralihan). Server mengirim slug Kuis Modul (atau null)
--   dari katalog.
-- - Bonus course diberikan saat seluruh modul course selesai, bukan lagi saat seluruh lesson
--   selesai. Side quest tidak disyaratkan.
-- - Status modul selesai adalah transaksi XP 'module' (course/modul-<id>): unik per modul dan
--   tidak pernah dihapus. Modul yang selesai sebelum v2.70 tetap selesai dan XP-nya tidak
--   dikoreksi (PRD FR-05).

-- ---------------------------------------------------------------------------
-- Penyelesaian modul dan course (dipakai pencatat lesson dan Kuis Modul)
-- ---------------------------------------------------------------------------

-- Mengembalikan {xp modul, xp bonus course} yang baru diberikan pada panggilan ini.
create function private.complete_module(
  p_user uuid,
  p_course text,
  p_module text,
  p_module_lessons text[],
  p_module_quiz text,
  p_course_modules text[],
  p_module_xp integer,
  p_course_xp integer
)
returns integer[]
language plpgsql
set search_path = ''
as $$
declare
  lesson_count integer := coalesce(array_length(p_module_lessons, 1), 0);
  module_count integer := coalesce(array_length(p_course_modules, 1), 0);
  done_lessons integer;
  done_modules integer;
  module_xp integer := 0;
  course_xp integer := 0;
begin
  select count(*) into done_lessons
  from public.lesson_progress
  where user_id = p_user and course_slug = p_course and lesson_slug = any (p_module_lessons);

  if lesson_count > 0
    and done_lessons >= lesson_count
    and (
      p_module_quiz is null
      or exists (
        select 1 from public.challenge_attempts
        where user_id = p_user and challenge_slug = p_module_quiz and passed
      )
    )
  then
    module_xp := private.add_xp(p_user, 'module', p_course || '/' || p_module, p_module_xp);
  end if;

  select count(distinct source_id) into done_modules
  from public.xp_transactions
  where user_id = p_user
    and source_type = 'module'
    and source_id = any (array(select p_course || '/' || item from unnest(p_course_modules) as item));

  if module_count > 0 and done_modules >= module_count then
    course_xp := private.add_xp(p_user, 'course', p_course, p_course_xp);
  end if;

  return array[module_xp, course_xp];
end;
$$;

revoke all on function private.complete_module(uuid, text, text, text[], text, text[], integer, integer) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Pencatat lesson selesai (menggantikan versi v2.47)
-- ---------------------------------------------------------------------------

drop function public.record_lesson_completion(uuid, text, text, text, text[], integer, integer, integer);

-- Server memvalidasi lesson dan mengirim modulnya (kunci, daftar lesson, Kuis Modul aktif) serta
-- daftar kunci modul course dari katalog.
create function public.record_lesson_completion(
  p_user uuid,
  p_course text,
  p_lesson text,
  p_module text,
  p_module_lessons text[],
  p_module_quiz text,
  p_course_modules text[],
  p_module_xp integer,
  p_course_xp integer
)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  is_new boolean := false;
  awarded integer[];
  summary public.user_xp_summary%rowtype;
begin
  insert into public.lesson_progress (user_id, course_slug, lesson_slug)
  values (p_user, p_course, p_lesson)
  on conflict do nothing;
  is_new := found;

  if is_new then
    insert into public.user_xp_summary (user_id, lessons_completed)
    values (p_user, 1)
    on conflict (user_id) do update
      set lessons_completed = public.user_xp_summary.lessons_completed + 1, updated_at = now();
  end if;

  awarded := private.complete_module(p_user, p_course, p_module, p_module_lessons, p_module_quiz, p_course_modules, p_module_xp, p_course_xp);

  select * into summary from public.user_xp_summary where user_id = p_user;
  return json_build_object(
    'is_new', is_new,
    'xp_awarded', awarded[1] + awarded[2],
    'module_bonus', awarded[1] > 0,
    'course_bonus', awarded[2] > 0,
    'total_xp', coalesce(summary.total_xp, 0),
    'lessons_completed', coalesce(summary.lessons_completed, 0)
  );
end;
$$;

revoke all on function public.record_lesson_completion(uuid, text, text, text, text[], text, text[], integer, integer) from public, anon, authenticated;
grant execute on function public.record_lesson_completion(uuid, text, text, text, text[], text, text[], integer, integer) to service_role;

-- ---------------------------------------------------------------------------
-- Penyelesaian modul setelah Kuis Modul lulus
-- ---------------------------------------------------------------------------

-- Dipanggil server setelah percobaan Kuis Modul yang lulus dicatat (record_challenge_attempt).
-- Aman dipanggil berulang: XP modul dan bonus course hanya diberikan sekali.
create function public.record_module_completion(
  p_user uuid,
  p_course text,
  p_module text,
  p_module_lessons text[],
  p_module_quiz text,
  p_course_modules text[],
  p_module_xp integer,
  p_course_xp integer
)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  awarded integer[];
begin
  awarded := private.complete_module(p_user, p_course, p_module, p_module_lessons, p_module_quiz, p_course_modules, p_module_xp, p_course_xp);
  return json_build_object(
    'xp_awarded', awarded[1] + awarded[2],
    'module_bonus', awarded[1] > 0,
    'course_bonus', awarded[2] > 0,
    'total_xp', coalesce((select total_xp from public.user_xp_summary where user_id = p_user), 0)
  );
end;
$$;

revoke all on function public.record_module_completion(uuid, text, text, text[], text, text[], integer, integer) from public, anon, authenticated;
grant execute on function public.record_module_completion(uuid, text, text, text[], text, text[], integer, integer) to service_role;

-- ---------------------------------------------------------------------------
-- Progres milik pengguna yang login: ditambah daftar modul selesai
-- ---------------------------------------------------------------------------

create or replace function public.get_my_progress()
returns json
language sql
stable
security invoker
set search_path = ''
as $$
  select json_build_object(
    'total_xp', coalesce(s.total_xp, 0),
    'lessons_completed', coalesce(s.lessons_completed, 0),
    'challenges_completed', coalesce(s.challenges_completed, 0),
    'lessons', coalesce((
      select json_agg(json_build_object('course_slug', lp.course_slug, 'lesson_slug', lp.lesson_slug, 'completed_at', lp.completed_at) order by lp.completed_at)
      from public.lesson_progress lp where lp.user_id = u.uid
    ), '[]'::json),
    'modules', coalesce((
      select json_agg(x.source_id order by x.created_at, x.id)
      from public.xp_transactions x
      where x.user_id = u.uid and x.source_type = 'module'
    ), '[]'::json),
    'challenges', coalesce((
      select json_agg(row_to_json(c))
      from (
        select
          ca.challenge_slug as slug,
          bool_or(ca.passed) as passed,
          max(ca.score) as best_score,
          (array_agg(ca.score order by ca.created_at desc))[1] as last_score,
          count(*) as attempts
        from public.challenge_attempts ca
        where ca.user_id = u.uid
        group by ca.challenge_slug
      ) c
    ), '[]'::json)
  )
  from (select (select auth.uid()) as uid) u
  left join public.user_xp_summary s on s.user_id = u.uid
  where u.uid is not null;
$$;

-- ---------------------------------------------------------------------------
-- Data achievement: ditambah waktu modul selesai (course selesai = seluruh modul selesai)
-- ---------------------------------------------------------------------------

create or replace function public.get_achievement_data(candidate text default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with target as (
    select p.id
    from public.profiles p
    where (select auth.uid()) is not null
      and (
        (candidate is null and p.id = (select auth.uid()))
        or (
          candidate is not null
          and p.status = 'active'
          and lower(p.username) = lower(candidate)
          and (p.profile_public or p.id = (select auth.uid()))
        )
      )
  )
  select jsonb_build_object(
    'lessons', coalesce((
      select jsonb_agg(jsonb_build_object(
        'course_slug', l.course_slug,
        'lesson_slug', l.lesson_slug,
        'completed_at', l.completed_at
      ) order by l.completed_at)
      from public.lesson_progress l
      where l.user_id = (select id from target)
    ), '[]'::jsonb),
    'modules', coalesce((
      select jsonb_agg(jsonb_build_object(
        'module', x.source_id,
        'completed_at', x.created_at
      ) order by x.created_at, x.id)
      from public.xp_transactions x
      where x.user_id = (select id from target) and x.source_type = 'module'
    ), '[]'::jsonb),
    'attempts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'challenge_slug', a.challenge_slug,
        'challenge_type', a.challenge_type,
        'score', a.score,
        'passed', a.passed,
        'created_at', a.created_at
      ) order by a.created_at, a.id)
      from public.challenge_attempts a
      where a.user_id = (select id from target)
    ), '[]'::jsonb),
    'xp', coalesce((
      select jsonb_agg(jsonb_build_object(
        'xp', x.xp,
        'created_at', x.created_at
      ) order by x.created_at, x.id)
      from public.xp_transactions x
      where x.user_id = (select id from target)
    ), '[]'::jsonb)
  );
$$;

comment on function public.get_achievement_data(text) is
  'Riwayat lesson, modul selesai, percobaan latihan, dan XP untuk menghitung achievement (PRD FR-14). Tanpa candidate: pengguna yang login; dengan candidate: profil publik.';
