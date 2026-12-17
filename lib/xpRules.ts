import { COURSE_DETAILS } from "@/data/courseDetails";
import { XP_PER_COURSE_COMPLETION, XP_PER_MODULE } from "@/data/xp";
import { getChallenges } from "@/lib/catalog";
import { Challenge } from "@/types/Challenge";

// Struktur modul dan aturan penyelesaian (PRD FR-04 A dan FR-05 v2.70). Dipakai server (Server
// Action) dan browser (halaman course, lesson, dan akun demo).
// - Modul selesai saat seluruh lesson-nya selesai dan Kuis Modul lulus. Modul yang belum punya Kuis
//   Modul aktif selesai dari lesson saja (masa peralihan).
// - Course selesai saat seluruh modulnya selesai; side quest tidak disyaratkan.
// - XP materi: +XP_PER_MODULE per modul selesai, dan bonus course saat seluruh modul selesai.
// Latihan yang dinonaktifkan Admin tidak ikut (getChallenges), jadi di server panggil loadCatalog
// lebih dulu.

export interface LessonModule {
  // Kunci modul di riwayat XP dan progres modul: modul-<id>, unik di dalam course.
  key: string;
  id: number;
  title: string;
  lessonSlugs: string[];
  // Kuis Modul yang aktif, atau undefined selama masa peralihan.
  quiz?: Challenge;
  // Side quest aktif di modul ini, urut seperti di data/challenges.ts.
  sideQuests: Challenge[];
}

export const moduleKey = (moduleId: number) => `modul-${moduleId}`;

export function getCourseModules(courseSlug: string): LessonModule[] {
  const detail = COURSE_DETAILS.find((item) => item.courseSlug === courseSlug);
  const challenges = getChallenges().filter((challenge) => challenge.courseSlug === courseSlug);
  return (detail?.modules ?? []).map((module) => {
    const own = challenges.filter((challenge) => challenge.moduleId === module.id);
    return {
      key: moduleKey(module.id),
      id: module.id,
      title: module.title,
      lessonSlugs: module.lessons.map((lesson) => lesson.slug),
      quiz: own.find((challenge) => challenge.type === "quiz"),
      sideQuests: own.filter((challenge) => challenge.type !== "quiz"),
    };
  });
}

export function getLessonModule(courseSlug: string, lessonSlug: string) {
  return getCourseModules(courseSlug).find((module) => module.lessonSlugs.includes(lessonSlug));
}

// Modul tempat sebuah latihan berada.
export function getChallengeModule(challenge: Challenge) {
  return getCourseModules(challenge.courseSlug).find((module) => module.id === challenge.moduleId);
}

export function moduleLessonsDone(module: LessonModule, completedLessons: ReadonlySet<string>) {
  return module.lessonSlugs.every((slug) => completedLessons.has(slug));
}

// Syarat modul selesai: semua lesson dan, bila ada, Kuis Modul lulus.
export function isModuleComplete(module: LessonModule, completedLessons: ReadonlySet<string>, passedChallenges: ReadonlySet<string>) {
  return moduleLessonsDone(module, completedLessons) && (!module.quiz || passedChallenges.has(module.quiz.slug));
}

// Modul yang sudah memenuhi syarat selesai.
export function completedModules(courseSlug: string, completedLessons: ReadonlySet<string>, passedChallenges: ReadonlySet<string> = new Set()) {
  return getCourseModules(courseSlug).filter((module) => isModuleComplete(module, completedLessons, passedChallenges));
}

// XP materi satu course: per modul selesai, ditambah bonus course bila seluruh modul selesai.
export function courseModuleXp(courseSlug: string, completedLessons: ReadonlySet<string>, passedChallenges: ReadonlySet<string> = new Set()) {
  const total = getCourseModules(courseSlug).length;
  const done = completedModules(courseSlug, completedLessons, passedChallenges).length;
  return done * XP_PER_MODULE + (total > 0 && done === total ? XP_PER_COURSE_COMPLETION : 0);
}
