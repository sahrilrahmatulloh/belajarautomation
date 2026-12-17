import "server-only";

import { XP_PER_CHALLENGE, XP_PER_COURSE_COMPLETION, XP_PER_MODULE, XP_PER_QUIZ } from "@/data/xp";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getCourseModules, LessonModule } from "@/lib/xpRules";
import { ChallengeDetail } from "@/types/ChallengeDetail";
import { ModuleOutcome, XpOutcome } from "@/types/Xp";

// Pencatat XP di server (PRD FR-05). Identitas pengguna diambil dari sesi Supabase di cookie
// (diverifikasi ke server Auth), lalu XP dicatat lewat service role. Browser tidak pernah
// mengirim jumlah XP; nilainya ditentukan di sini dari aturan PRD.

export async function getAuthenticatedUserId(): Promise<string | null> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;
  try {
    const { data } = await supabase.auth.getUser();
    return data.user?.id ?? null;
  } catch {
    return null;
  }
}

// XP per jenis latihan. Test Case dinilai sendiri oleh pengguna, jadi tidak memberi XP
// (PRD FR-05: XP hanya untuk challenge yang tervalidasi).
export function challengeXp(type: ChallengeDetail["type"]) {
  if (type === "quiz") return XP_PER_QUIZ;
  if (type === "test-case") return 0;
  return XP_PER_CHALLENGE;
}

interface ChallengeRecordRow {
  xp_awarded: number;
  total_xp: number;
}

// Mengembalikan null untuk tamu, akun demo, atau bila pencatatan belum dikonfigurasi;
// penilaian tetap dikembalikan ke pengguna.
export async function recordChallengeAttempt(
  slug: string,
  type: ChallengeDetail["type"],
  score: number,
  passed: boolean,
  // Bila sudah diketahui pemanggil, agar sesi tidak diperiksa dua kali.
  knownUserId?: string | null
): Promise<XpOutcome | null> {
  const userId = knownUserId === undefined ? await getAuthenticatedUserId() : knownUserId;
  const admin = getSupabaseAdminClient();
  if (!userId || !admin) return null;

  const { data, error } = await admin.rpc("record_challenge_attempt", {
    p_user: userId,
    p_slug: slug,
    p_type: type,
    p_score: Math.max(0, Math.min(100, Math.round(score))),
    p_passed: passed,
    p_xp: challengeXp(type),
  });
  if (error || !data) return null;
  const row = data as ChallengeRecordRow;
  return { xpAwarded: row.xp_awarded, totalXp: row.total_xp };
}

// Lesson selesai milik pengguna di satu course, untuk memeriksa Kuis Modul sudah terbuka (PRD FR-04 A).
// null bila pencatatan belum dikonfigurasi atau gagal dibaca.
export async function getCompletedLessons(userId: string, courseSlug: string): Promise<Set<string> | null> {
  const admin = getSupabaseAdminClient();
  if (!admin) return null;
  const { data, error } = await admin.from("lesson_progress").select("lesson_slug").eq("user_id", userId).eq("course_slug", courseSlug);
  if (error || !data) return null;
  return new Set((data as { lesson_slug: string }[]).map((row) => row.lesson_slug));
}

// Argumen penyelesaian modul untuk fungsi database: modul, lesson-nya, Kuis Modul aktif, dan
// seluruh modul course dari katalog (PRD FR-05 v2.70).
export function moduleCompletionArgs(courseSlug: string, lessonModule: LessonModule) {
  return {
    p_course: courseSlug,
    p_module: lessonModule.key,
    p_module_lessons: lessonModule.lessonSlugs,
    p_module_quiz: lessonModule.quiz?.slug ?? null,
    p_course_modules: getCourseModules(courseSlug).map((item) => item.key),
    p_module_xp: XP_PER_MODULE,
    p_course_xp: XP_PER_COURSE_COMPLETION,
  };
}

interface ModuleRecordRow {
  xp_awarded: number;
  module_bonus: boolean;
  course_bonus: boolean;
  total_xp: number;
}

// Menuntaskan modul setelah Kuis Modul lulus: +XP modul, dan bonus course bila seluruh modul selesai.
export async function recordModuleCompletion(userId: string, courseSlug: string, lessonModule: LessonModule): Promise<ModuleOutcome | null> {
  const admin = getSupabaseAdminClient();
  if (!admin) return null;
  const { data, error } = await admin.rpc("record_module_completion", { p_user: userId, ...moduleCompletionArgs(courseSlug, lessonModule) });
  if (error || !data) return null;
  const row = data as ModuleRecordRow;
  return { xpAwarded: row.xp_awarded, moduleBonus: row.module_bonus, courseBonus: row.course_bonus, totalXp: row.total_xp };
}
