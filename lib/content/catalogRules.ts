import CATALOG_RULES from "@/data/catalogRules.json";
import { CHALLENGES } from "@/data/challenges";
import { COURSES } from "@/data/courses";
import { getRank, RANKS } from "@/data/ranks";
import { COURSE_DETAILS } from "@/data/courseDetails";
import { XP_PER_COURSE_COMPLETION, XP_PER_MODULE, XP_PER_QUIZ } from "@/data/xp";
import { CatalogOverride, CourseCatalogState } from "@/types/AdminPlatform";

// Aturan katalog (PRD FR-02, FR-05, dan FR-16 G). Daftar course fondasi dan target lesson ada di
// data/catalogRules.json, sumber yang sama dengan scripts/check-content.mjs.
const LESSON_TARGETS: Record<string, number> = CATALOG_RULES.lessonTargets;

export const MASTER_XP = RANKS[RANKS.length - 1].minXp;

export function isRequiredFree(courseSlug: string) {
  return CATALOG_RULES.requiredFree.includes(courseSlug);
}

// Status course setelah perubahan simulasi. Data di repository tetap sumber kebenaran.
export function courseCatalogState(courseSlug: string, overrides: Record<string, CatalogOverride>): CourseCatalogState | null {
  const course = COURSES.find((item) => item.slug === courseSlug);
  if (!course) return null;
  return { availability: course.availability, contentStatus: course.contentStatus, access: course.access, ...overrides[courseSlug] };
}

// XP materi diberikan per modul (PRD FR-05 v2.47). Course yang sudah punya daftar modul memakai
// jumlah modulnya; course lain diperkirakan 3 lesson per modul dari target lesson kurikulum.
const LESSONS_PER_MODULE = 3;
function moduleCount(courseSlug: string) {
  const detail = COURSE_DETAILS.find((item) => item.courseSlug === courseSlug);
  return detail ? detail.modules.length : Math.ceil((LESSON_TARGETS[courseSlug] ?? 0) / LESSONS_PER_MODULE);
}

function courseXp(courseSlug: string) {
  return moduleCount(courseSlug) * XP_PER_MODULE + XP_PER_COURSE_COMPLETION;
}

// Total XP dari materi gratis untuk jaminan rank Master (PRD FR-05 v2.70): XP modul, bonus course,
// dan Kuis Modul yang ada di data. Side quest dan game mengetik tidak dihitung. Kuis Modul yang
// dinonaktifkan Admin (inactiveChallenges) tidak dihitung.
export function freeXpTotal(overrides: Record<string, CatalogOverride>, inactiveChallenges: ReadonlySet<string> = new Set()) {
  const isFree = (courseSlug: string) => courseCatalogState(courseSlug, overrides)?.access === "free";
  const fromCourses = COURSES.filter((course) => isFree(course.slug)).reduce((total, course) => total + courseXp(course.slug), 0);
  const fromQuizzes = CHALLENGES.filter((challenge) => challenge.type === "quiz" && isFree(challenge.courseSlug) && !inactiveChallenges.has(challenge.slug)).length * XP_PER_QUIZ;
  return fromCourses + fromQuizzes;
}

// Jumlah modul course yang belum punya Kuis Modul aktif. Course yang Tersedia tidak boleh berstatus
// Siap selama masih ada modul seperti ini (PRD FR-04 A dan FR-16 G v2.70).
export function modulesWithoutQuiz(courseSlug: string, inactiveChallenges: ReadonlySet<string> = new Set()) {
  const modules = COURSE_DETAILS.find((item) => item.courseSlug === courseSlug)?.modules ?? [];
  const withQuiz = new Set(
    CHALLENGES.filter((challenge) => challenge.type === "quiz" && challenge.courseSlug === courseSlug && !inactiveChallenges.has(challenge.slug)).map((challenge) => challenge.moduleId)
  );
  return modules.filter((module) => !withQuiz.has(module.id)).length;
}

export const modulesWithoutQuizMessage = (count: number) =>
  `Course yang Tersedia belum bisa berstatus Siap: ${count} modul belum punya Kuis Modul aktif.`;

export { getRank };
