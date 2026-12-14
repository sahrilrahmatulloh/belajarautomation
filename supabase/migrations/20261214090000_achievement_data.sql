-- Data mentah untuk menghitung achievement (PRD FR-14, PRD 2.56).
-- Achievement dihitung di aplikasi dari riwayat lesson, percobaan latihan, dan XP, sehingga
-- tidak ada tabel achievement yang bisa berbeda dari riwayat aslinya.
--
-- candidate kosong (null) = pengguna yang login. Untuk pengguna lain, aturan sama dengan
-- get_public_profile: hanya pengguna yang login, akun aktif, dan profil publik; bila profil
-- ditutup, data kosong dikembalikan kecuali untuk pemiliknya sendiri.

create function public.get_achievement_data(candidate text default null)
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

revoke all on function public.get_achievement_data(text) from public, anon;
grant execute on function public.get_achievement_data(text) to authenticated;

comment on function public.get_achievement_data(text) is
  'Riwayat lesson, percobaan latihan, dan XP untuk menghitung achievement (PRD FR-14). Tanpa candidate: pengguna yang login; dengan candidate: profil publik.';
