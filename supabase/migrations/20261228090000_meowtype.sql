-- MeowType, game mengetik kode (PRD FR-04 B, FR-05, FR-16 D, 7.29).
--
-- - typing_sessions: satu baris per permainan akun sungguhan. Sesi dibuat server saat teks dikirim
--   (waktu mulai dari server), lalu dikirim sekali saja. Server Next.js menghitung ulang nilai dari
--   log ketikan dengan fungsi penilaian yang sama dengan browser (lib/meowtype/scoring.ts), lalu
--   memanggil finish_typing_session untuk memeriksa durasi dan mencatat XP secara atomik.
-- - XP: nilai terbaik per hari WIB, diberikan sebesar selisih saat rekor harian naik, maksimal
--   per minggu (Senin–Minggu WIB) dan sepanjang waktu. Dicatat di xp_transactions dengan sumber
--   'meowtype', sehingga ikut total XP, rank, leaderboard, popup naik rank, dan batas Moderasi
--   harian. XP MeowType tidak dihitung sebagai materi selesai, challenge selesai, aktif belajar,
--   maupun XP materi gratis: semuanya dihitung dari lesson_progress, challenge_attempts, dan data
--   katalog, bukan dari typing_sessions.
-- - Hasil di atas batas WPM tidak diberi XP dan membuat penandaan Moderasi 'meowtype-tidak-wajar'.
-- - Angka aturan (batas XP, WPM, jumlah sesi per menit, toleransi waktu) ditetapkan di satu tempat,
--   data/meowtype.ts, dan dikirim sebagai argumen oleh server, seperti nilai XP latihan.

alter table public.xp_transactions drop constraint xp_transactions_source_type_check;
alter table public.xp_transactions add constraint xp_transactions_source_type_check
  check (source_type in ('lesson', 'module', 'course', 'quiz', 'challenge', 'correction', 'meowtype'));

alter table public.moderation_flags drop constraint moderation_flags_reason_check;
alter table public.moderation_flags add constraint moderation_flags_reason_check
  check (reason in ('lonjakan-xp', 'lesson-terlalu-cepat', 'meowtype-tidak-wajar'));

create table public.typing_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  text_id text not null,
  mode text not null check (mode in ('code-sprint', 'locator-rush')),
  language text check (language in ('javascript', 'typescript', 'python', 'java', 'sql')),
  level text not null check (level in ('mudah', 'sedang', 'sulit')),
  time_limit_seconds integer not null check (time_limit_seconds > 0),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  -- Log ketikan [[tombol, ms], ...] untuk pemeriksaan anti-curang.
  keystrokes jsonb,
  score integer check (score between 0 and 10),
  wpm integer check (wpm >= 0),
  accuracy integer check (accuracy between 0 and 100),
  typos integer check (typos >= 0),
  correct_chars integer check (correct_chars >= 0),
  total_chars integer check (total_chars >= 0),
  xp_awarded integer not null default 0 check (xp_awarded >= 0),
  status text not null default 'berjalan' check (status in ('berjalan', 'selesai', 'ditolak')),
  reject_reason text,
  check ((mode = 'code-sprint') = (language is not null))
);

comment on table public.typing_sessions is
  'Permainan MeowType (PRD 7.29). Ditulis hanya lewat start_typing_session dan finish_typing_session (service role).';

create index typing_sessions_user_started_idx on public.typing_sessions (user_id, started_at desc);
-- Ledger XP harian/mingguan dan rekor pribadi.
create index typing_sessions_user_finished_idx on public.typing_sessions (user_id, finished_at) where status = 'selesai';

alter table public.typing_sessions enable row level security;
revoke all on public.typing_sessions from anon, authenticated;
grant select on public.typing_sessions to authenticated;
create policy "Pengguna membaca permainannya sendiri"
  on public.typing_sessions for select to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Mulai permainan
-- ---------------------------------------------------------------------------

-- Mencatat sesi baru dengan waktu mulai dari server. Paket teks dipilih acak oleh server Next.js
-- dari data/typingTexts.ts. Mengembalikan {id, started_at}, atau {error: 'terlalu-sering'} bila
-- pengguna sudah memulai p_max_per_minute sesi dalam satu menit terakhir.
create function public.start_typing_session(
  p_user uuid,
  p_text_id text,
  p_mode text,
  p_language text,
  p_level text,
  p_time_limit integer,
  p_max_per_minute integer
)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  recent integer;
  session public.typing_sessions%rowtype;
begin
  -- Satu kunci per pengguna agar batas per menit tidak terlewati oleh permintaan bersamaan.
  perform pg_advisory_xact_lock(hashtext('meowtype:' || p_user::text));
  select count(*) into recent
  from public.typing_sessions
  where user_id = p_user and started_at > now() - interval '1 minute';
  if recent >= p_max_per_minute then
    return json_build_object('error', 'terlalu-sering');
  end if;

  insert into public.typing_sessions (user_id, text_id, mode, language, level, time_limit_seconds)
  values (p_user, p_text_id, p_mode, p_language, p_level, p_time_limit)
  returning * into session;
  return json_build_object('id', session.id, 'started_at', session.started_at);
end;
$$;

-- ---------------------------------------------------------------------------
-- Kirim hasil
-- ---------------------------------------------------------------------------

-- Menyelesaikan sesi: hanya sekali, hanya oleh pemiliknya, dengan durasi yang masuk akal terhadap
-- waktu server. Nilai dan statistik sudah dihitung ulang server dari log; p_reject berisi alasan
-- penolakan dari pemeriksaan log (mis. 'ketikan-tidak-wajar', 'maintenance').
create function public.finish_typing_session(
  p_user uuid,
  p_session uuid,
  p_keystrokes jsonb,
  p_score integer,
  p_wpm integer,
  p_accuracy integer,
  p_typos integer,
  p_correct integer,
  p_total integer,
  -- Waktu ketikan terakhir yang dihitung di log (ms sejak permainan dimulai).
  p_typed_ms integer,
  p_reject text,
  p_max_wpm integer,
  p_weekly_cap integer,
  p_lifetime_cap integer,
  p_grace_seconds integer,
  p_prestart_seconds integer
)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  session public.typing_sessions%rowtype;
  elapsed_ms numeric;
  rejection text := p_reject;
  today date := (now() at time zone 'Asia/Jakarta')::date;
  week_start date := date_trunc('week', (now() at time zone 'Asia/Jakarta'))::date;
  day_best integer;
  week_xp integer;
  lifetime_xp integer;
  room integer;
  awarded integer := 0;
  best record;
  personal_best boolean := false;
  total integer;
begin
  perform pg_advisory_xact_lock(hashtext('meowtype:' || p_user::text));
  select * into session from public.typing_sessions where id = p_session and user_id = p_user for update;
  if not found then
    raise exception 'sesi_tidak_ditemukan';
  end if;
  if session.status <> 'berjalan' then
    raise exception 'sesi_sudah_dikirim';
  end if;

  -- Durasi: log tidak boleh lebih lama dari waktu server sejak teks dikirim, tidak melewati batas
  -- waktu, dan sesi tidak boleh dibiarkan terlalu lama sebelum dikirim.
  elapsed_ms := extract(epoch from now() - session.started_at) * 1000;
  if rejection is null and (
    p_typed_ms < 0
    or p_typed_ms > (session.time_limit_seconds + p_grace_seconds) * 1000
    or elapsed_ms + p_grace_seconds * 1000 < p_typed_ms
  ) then
    rejection := 'durasi-tidak-wajar';
  end if;
  if rejection is null and elapsed_ms > (session.time_limit_seconds + p_prestart_seconds + p_grace_seconds) * 1000 then
    rejection := 'kedaluwarsa';
  end if;
  if rejection is null and p_wpm > p_max_wpm then
    rejection := 'wpm-tidak-wajar';
    insert into public.moderation_flags (user_id, reason, flag_day, detail)
    values (p_user, 'meowtype-tidak-wajar', today, jsonb_build_object('wpm', p_wpm, 'max_wpm', p_max_wpm, 'session', p_session))
    on conflict (user_id, reason, flag_day) do update
      set detail = excluded.detail
      where public.moderation_flags.status = 'terbuka';
  end if;

  -- Ledger sebelum permainan ini (sesi yang selesai saja).
  select coalesce(max(score), 0) into day_best
  from public.typing_sessions
  where user_id = p_user and status = 'selesai' and (finished_at at time zone 'Asia/Jakarta')::date = today;
  select coalesce(sum(xp_awarded), 0) into week_xp
  from public.typing_sessions
  where user_id = p_user and status = 'selesai' and (finished_at at time zone 'Asia/Jakarta')::date >= week_start;
  select coalesce(sum(xp_awarded), 0) into lifetime_xp
  from public.typing_sessions
  where user_id = p_user and status = 'selesai';

  if rejection is null then
    select score, wpm, accuracy into best
    from public.typing_sessions
    where user_id = p_user and status = 'selesai'
      and mode = session.mode and language is not distinct from session.language and level = session.level
    order by score desc, wpm desc, accuracy desc
    limit 1;
    personal_best := best is null or best.score is null or (p_score, p_wpm, p_accuracy) > (best.score, best.wpm, best.accuracy);

    room := greatest(0, least(p_weekly_cap - week_xp, p_lifetime_cap - lifetime_xp));
    awarded := least(greatest(0, p_score - day_best), room);
    if awarded > 0 then
      awarded := private.add_xp(p_user, 'meowtype', 'sesi/' || p_session::text, awarded);
    end if;
  end if;

  update public.typing_sessions
  set finished_at = now(),
      keystrokes = p_keystrokes,
      score = p_score,
      wpm = p_wpm,
      accuracy = p_accuracy,
      typos = p_typos,
      correct_chars = p_correct,
      total_chars = p_total,
      xp_awarded = awarded,
      status = case when rejection is null then 'selesai' else 'ditolak' end,
      reject_reason = rejection
  where id = p_session;

  select coalesce(s.total_xp, 0) into total from public.user_xp_summary s where s.user_id = p_user;
  return json_build_object(
    'status', case when rejection is null then 'selesai' else 'ditolak' end,
    'reason', rejection,
    'xp_awarded', awarded,
    'day_best_before', day_best,
    'day_best', case when rejection is null then greatest(day_best, p_score) else day_best end,
    'week_xp', week_xp + awarded,
    'lifetime_xp', lifetime_xp + awarded,
    'personal_best', personal_best,
    'total_xp', coalesce(total, 0)
  );
end;
$$;

revoke all on function public.start_typing_session(uuid, text, text, text, text, integer, integer) from public, anon, authenticated;
revoke all on function public.finish_typing_session(uuid, uuid, jsonb, integer, integer, integer, integer, integer, integer, integer, text, integer, integer, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.start_typing_session(uuid, text, text, text, text, integer, integer) to service_role;
grant execute on function public.finish_typing_session(uuid, uuid, jsonb, integer, integer, integer, integer, integer, integer, integer, text, integer, integer, integer, integer, integer) to service_role;

-- ---------------------------------------------------------------------------
-- Ringkasan untuk halaman MeowType dan profil
-- ---------------------------------------------------------------------------

-- XP MeowType minggu ini dan sepanjang waktu, nilai terbaik hari ini, serta rekor pribadi per
-- mode, bahasa, dan tingkat milik pengguna yang login (RLS typing_sessions).
create function public.get_my_meowtype()
returns json
language sql
stable
security invoker
set search_path = ''
as $$
  with mine as (
    select * from public.typing_sessions
    where user_id = (select auth.uid()) and status = 'selesai'
  )
  select json_build_object(
    'week_xp', coalesce((
      select sum(xp_awarded) from mine
      where (finished_at at time zone 'Asia/Jakarta')::date >= date_trunc('week', (now() at time zone 'Asia/Jakarta'))::date
    ), 0),
    'lifetime_xp', coalesce((select sum(xp_awarded) from mine), 0),
    'today_best', coalesce((
      select max(score) from mine
      where (finished_at at time zone 'Asia/Jakarta')::date = (now() at time zone 'Asia/Jakarta')::date
    ), 0),
    'records', coalesce((
      select json_agg(json_build_object(
        'mode', r.mode, 'language', r.language, 'level', r.level,
        'score', r.score, 'wpm', r.wpm, 'accuracy', r.accuracy, 'finished_at', r.finished_at
      ))
      from (
        select distinct on (mode, language, level) mode, language, level, score, wpm, accuracy, finished_at
        from mine
        order by mode, language, level, score desc, wpm desc, accuracy desc
      ) r
    ), '[]'::json)
  )
  where (select auth.uid()) is not null;
$$;

revoke all on function public.get_my_meowtype() from public, anon;
grant execute on function public.get_my_meowtype() to authenticated;

-- ---------------------------------------------------------------------------
-- Laporan Admin: bermain MeowType bukan aktivitas belajar (PRD FR-04 B "XP game")
-- ---------------------------------------------------------------------------

create or replace function private.active_users_within(p_window interval)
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
     or exists (
       select 1 from public.xp_transactions t
       where t.user_id = p.id and t.source_type <> 'meowtype' and t.created_at >= now() - p_window
     );
$$;
