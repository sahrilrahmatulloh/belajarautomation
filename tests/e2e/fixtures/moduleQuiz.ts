import { APIRequestContext, Page } from "@playwright/test";

import { CHALLENGES } from "@/data/challenges";
import { COURSE_DETAILS } from "@/data/courseDetails";

import { SUPABASE_TEST_URL } from "./supabaseMock";
import { ACCOUNTS } from "./testData";

// Kuis Modul baru terbuka setelah seluruh lesson modulnya selesai (PRD FR-04 A v2.70). Helper ini
// menyiapkan lesson modul tersebut agar test bisa langsung mengerjakan kuis.

// Lesson di modul tempat latihan berada.
export function moduleOf(slug: string) {
  const challenge = CHALLENGES.find((item) => item.slug === slug);
  const lessonModule = COURSE_DETAILS.find((item) => item.courseSlug === challenge?.courseSlug)?.modules.find((item) => item.id === challenge?.moduleId);
  if (!challenge || !lessonModule) throw new Error(`Latihan ${slug} tidak punya modul`);
  return { courseSlug: challenge.courseSlug, title: lessonModule.title, lessons: lessonModule.lessons.map((lesson) => lesson.slug) };
}

// Akun demo: lesson modul ditandai selesai di localStorage (lib/lessonProgress.ts) sebelum halaman dibuka.
export async function unlockModuleQuiz(page: Page, slug: string, email = ACCOUNTS.user.email) {
  const { courseSlug, lessons } = moduleOf(slug);
  const keys = lessons.map((lesson) => `${courseSlug}/${lesson}`);
  await page.addInitScript(
    ([owner, items]) => {
      const key = "belajarautomation-lesson-progress";
      try {
        const all = JSON.parse(window.localStorage.getItem(key) ?? "{}");
        all[owner] = [...new Set([...(all[owner] ?? []), ...items])];
        window.localStorage.setItem(key, JSON.stringify(all));
      } catch {
        // Halaman tanpa origin (about:blank) tidak punya localStorage.
      }
    },
    [email, keys] as const
  );
}

// Akun Supabase tiruan: lesson modul dicatat selesai di server tiruan.
export async function seedModuleLessons(request: APIRequestContext, userId: string, slug: string) {
  const { courseSlug, lessons } = moduleOf(slug);
  const at = new Date().toISOString();
  await request.post(`${SUPABASE_TEST_URL}/__test/history`, {
    data: { user: userId, lessons: lessons.map((lesson) => ({ course: courseSlug, lesson, at })) },
  });
}
