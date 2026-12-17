"use server";

import { loadCatalog } from "@/lib/catalogServer";
import { getLessonPageData } from "@/lib/courseLessons";
import { showsDraftLearning } from "@/lib/env";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getAuthenticatedUserId, moduleCompletionArgs } from "@/lib/xp/record";
import { getLessonModule } from "@/lib/xpRules";
import { LessonCompletionResult } from "@/types/Xp";

interface LessonRecordRow {
  xp_awarded: number;
  module_bonus: boolean;
  course_bonus: boolean;
  total_xp: number;
  lessons_completed: number;
}

// Menandai lesson selesai untuk akun Supabase (PRD FR-05 v2.70): +XP modul saat seluruh lesson
// modulnya selesai dan Kuis Modul (bila ada) lulus, dan bonus course saat seluruh modul course
// selesai. Lesson, modul, dan Kuis Modul aktif divalidasi dari katalog di server.
export async function completeLessonAction(courseSlug: string, lessonSlug: string): Promise<LessonCompletionResult> {
  // Status draf dan premium dari katalog di database (PRD FR-16 G).
  await loadCatalog();
  const data = typeof courseSlug === "string" && typeof lessonSlug === "string" ? getLessonPageData(courseSlug, lessonSlug) : null;
  const lessonModule = data ? getLessonModule(courseSlug, lessonSlug) : undefined;
  if (!data || !lessonModule) return { ok: false, message: "Lesson tidak ditemukan." };
  // Course draf hanya bisa diselesaikan di DEV dan UAT (lib/env.ts).
  if (data.course.contentStatus === "draft" && !showsDraftLearning) return { ok: false, message: "Lesson ini belum terbit." };
  // Hak akses membership belum tersambung ke backend (Fase 5), jadi XP course premium belum bisa dicatat.
  if (data.course.access === "premium") {
    return { ok: false, message: "XP course premium tersedia setelah hak akses membership aktif." };
  }

  const userId = await getAuthenticatedUserId();
  if (!userId) return { ok: false, message: "Sesi sudah berakhir. Silakan masuk lagi." };
  const admin = getSupabaseAdminClient();
  if (!admin) return { ok: false, message: "Pencatatan XP belum aktif. Coba lagi nanti." };

  const { data: row, error } = await admin.rpc("record_lesson_completion", {
    p_user: userId,
    p_lesson: lessonSlug,
    ...moduleCompletionArgs(courseSlug, lessonModule),
  });
  if (error || !row) return { ok: false, message: "Progres belum tersimpan. Coba lagi beberapa saat lagi." };

  const result = row as LessonRecordRow;
  return {
    ok: true,
    xpAwarded: result.xp_awarded,
    moduleBonus: result.module_bonus,
    moduleTitle: lessonModule.title,
    courseBonus: result.course_bonus,
    totalXp: result.total_xp,
    lessonsCompleted: result.lessons_completed,
  };
}
