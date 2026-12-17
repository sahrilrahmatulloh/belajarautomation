import { ACHIEVEMENTS } from "@/data/achievements";
import { CHALLENGES } from "@/data/challenges";
import { COURSE_DETAILS } from "@/data/courseDetails";
import { COURSES } from "@/data/courses";
import {
  DUMMY_ACHIEVEMENT_PROGRESS,
  DUMMY_EARNED_ACHIEVEMENTS,
  EarnedAchievement,
} from "@/data/dummy/userAchievements";
import { RANKS } from "@/data/ranks";
import { ROADMAPS } from "@/data/roadmap";
import { Achievement } from "@/types/Achievement";
import { ChallengeType } from "@/types/Challenge";
import { RoadmapCourseNode } from "@/types/Roadmap";

export interface AchievementState {
  achievement: Achievement;
  earned?: EarnedAchievement;
  // Progres saat ini, hanya untuk achievement bertahap yang belum diperoleh.
  progress?: number;
}

// Yang terbaru diperoleh lebih dulu.
export function compareEarned(a: AchievementState, b: AchievementState) {
  return a.earned!.daysAgo - b.earned!.daysAgo || b.earned!.time.localeCompare(a.earned!.time);
}

// Achievement akun demo (data dummy).
export function getAchievementStates(): AchievementState[] {
  return ACHIEVEMENTS.map((achievement) => {
    const earned = DUMMY_EARNED_ACHIEVEMENTS.find((item) => item.achievementId === achievement.id);
    return {
      achievement,
      earned,
      progress: !earned && achievement.target ? (DUMMY_ACHIEVEMENT_PROGRESS[achievement.id] ?? 0) : undefined,
    };
  });
}

// ---------------------------------------------------------------------------
// Achievement dari riwayat nyata (PRD FR-14 v2.56)
// ---------------------------------------------------------------------------

export interface AchievementData {
  lessons: { courseSlug: string; lessonSlug: string; completedAt: string }[];
  // Modul selesai (PRD FR-05 v2.70); course selesai setelah seluruh modulnya selesai.
  modules: { courseSlug: string; moduleKey: string; completedAt: string }[];
  attempts: { slug: string; type: ChallengeType; score: number; passed: boolean; at: string }[];
  xp: { xp: number; at: string }[];
}

export interface AchievementDbData {
  lessons?: { course_slug: string; lesson_slug: string; completed_at: string }[] | null;
  // module: "<course>/modul-<id>".
  modules?: { module: string; completed_at: string }[] | null;
  attempts?: { challenge_slug: string; challenge_type: ChallengeType; score: number; passed: boolean; created_at: string }[] | null;
  xp?: { xp: number; created_at: string }[] | null;
}

export function fromDbData(row: AchievementDbData | null | undefined): AchievementData {
  return {
    lessons: (row?.lessons ?? []).map((item) => ({ courseSlug: item.course_slug, lessonSlug: item.lesson_slug, completedAt: item.completed_at })),
    modules: (row?.modules ?? []).map((item) => {
      const [courseSlug, moduleKey] = item.module.split("/");
      return { courseSlug, moduleKey, completedAt: item.completed_at };
    }),
    attempts: (row?.attempts ?? []).map((item) => ({
      slug: item.challenge_slug,
      type: item.challenge_type,
      score: Number(item.score),
      passed: Boolean(item.passed),
      at: item.created_at,
    })),
    xp: (row?.xp ?? []).map((item) => ({ xp: Number(item.xp), at: item.created_at })),
  };
}

export interface ComputedAchievement {
  achievement: Achievement;
  // Waktu diperoleh (ISO), atau undefined bila belum.
  earnedAt?: string;
  progress?: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const time = (value: string) => new Date(value).getTime();
const wibDay = (value: string) => Math.floor((time(value) + WIB_OFFSET_MS) / DAY_MS);
const wibHour = (value: string) => new Date(time(value) + WIB_OFFSET_MS).getUTCHours();
// 0 = Minggu, 6 = Sabtu.
const wibWeekday = (value: string) => new Date(time(value) + WIB_OFFSET_MS).getUTCDay();
const byTime = (a: string, b: string) => time(a) - time(b);

// Course yang dihitung sebagai materi automation.
const AUTOMATION_COURSES = new Set(
  COURSES.filter((course) => course.category === "Web Automation" || ["katalon", "api-automation", "appium"].includes(course.slug)).map(
    (course) => course.slug
  )
);

// Kunci modul per course (modul-<id>, sama dengan lib/xpRules.ts).
const COURSE_MODULES = new Map(COURSE_DETAILS.map((detail) => [detail.courseSlug, detail.modules.map((module) => `modul-${module.id}`)]));

// Waktu ke-n (1-based) dari daftar waktu, atau undefined.
function nth(times: string[], n: number) {
  return [...times].sort(byTime)[n - 1];
}

function latest(times: (string | undefined)[]) {
  if (times.some((item) => !item)) return undefined;
  return [...(times as string[])].sort(byTime).at(-1);
}

export function computeAchievements(data: AchievementData): ComputedAchievement[] {
  const lessons = [...data.lessons].sort((a, b) => byTime(a.completedAt, b.completedAt));
  const attempts = [...data.attempts].sort((a, b) => byTime(a.at, b.at));

  // Lesson selesai, lalu modul selesai per course dan waktu course tuntas (seluruh modul selesai,
  // termasuk Kuis Modul; PRD FR-05 v2.70).
  const lessonDone = new Map<string, string>();
  for (const lesson of lessons) {
    const key = `${lesson.courseSlug}/${lesson.lessonSlug}`;
    if (!lessonDone.has(key)) lessonDone.set(key, lesson.completedAt);
  }
  const lessonTimes = [...lessonDone.values()];
  const moduleDone = new Map<string, string>();
  for (const item of [...data.modules].sort((a, b) => byTime(a.completedAt, b.completedAt))) {
    const key = `${item.courseSlug}/${item.moduleKey}`;
    if (!moduleDone.has(key)) moduleDone.set(key, item.completedAt);
  }
  const courseProgress = (slug: string) => (COURSE_MODULES.get(slug) ?? []).filter((key) => moduleDone.has(`${slug}/${key}`)).length;
  const courseCompletedAt = (slug: string) => {
    const keys = COURSE_MODULES.get(slug) ?? [];
    if (keys.length === 0) return undefined;
    return latest(keys.map((key) => moduleDone.get(`${slug}/${key}`)));
  };
  const completedCourses = [...COURSE_MODULES.keys()].flatMap((slug) => {
    const at = courseCompletedAt(slug);
    return at ? [at] : [];
  });

  // Lulus pertama per latihan.
  const firstPass = new Map<string, { type: ChallengeType; at: string }>();
  const failsBeforePass = new Map<string, number>();
  const firstAttemptPassed: string[] = [];
  const seen = new Set<string>();
  for (const attempt of attempts) {
    const isFirst = !seen.has(attempt.slug);
    seen.add(attempt.slug);
    if (firstPass.has(attempt.slug)) continue;
    if (attempt.passed) {
      firstPass.set(attempt.slug, { type: attempt.type, at: attempt.at });
      if (isFirst) firstAttemptPassed.push(attempt.at);
    } else {
      failsBeforePass.set(attempt.slug, (failsBeforePass.get(attempt.slug) ?? 0) + 1);
    }
  }
  const passTimes = (filter: (type: ChallengeType) => boolean) =>
    [...firstPass.values()].filter((item) => filter(item.type)).map((item) => item.at);
  const challengePasses = passTimes((type) => type !== "quiz");
  const allOf = (slugs: string[]) => latest(slugs.map((slug) => firstPass.get(slug)?.at));
  const slugsOf = (type?: ChallengeType) => CHALLENGES.filter((challenge) => !type || challenge.type === type).map((challenge) => challenge.slug);
  const passedCount = (slugs: string[]) => slugs.filter((slug) => firstPass.has(slug)).length;
  const sideQuests = CHALLENGES.filter((challenge) => challenge.type !== "quiz").map((challenge) => challenge.slug);

  const comeback = [...firstPass.entries()]
    .filter(([slug]) => (failsBeforePass.get(slug) ?? 0) >= 3)
    .map(([, item]) => item.at);

  // Jenis latihan yang sudah dilulusi beserta waktu pertama tiap jenis.
  const typeFirst = new Map<ChallengeType, string>();
  for (const item of [...firstPass.values()].sort((a, b) => byTime(a.at, b.at))) {
    if (!typeFirst.has(item.type)) typeFirst.set(item.type, item.at);
  }
  const allTypes: ChallengeType[] = ["quiz", "bug-hunt", "test-case", "locator"];

  // Aktivitas belajar: lesson selesai dan percobaan latihan.
  const activity = [...lessons.map((lesson) => lesson.completedAt), ...attempts.map((attempt) => attempt.at)].sort(byTime);
  const firstOfDay = new Map<number, string>();
  for (const at of activity) {
    const day = wibDay(at);
    if (!firstOfDay.has(day)) firstOfDay.set(day, at);
  }
  // Waktu ketika rangkaian hari berturut-turut mencapai panjang n, dan rangkaian terpanjang.
  const days = [...firstOfDay.keys()].sort((a, b) => a - b);
  const streakReached = new Map<number, string>();
  let bestStreak = 0;
  let run = 0;
  days.forEach((day, index) => {
    run = index > 0 && days[index - 1] === day - 1 ? run + 1 : 1;
    bestStreak = Math.max(bestStreak, run);
    if (!streakReached.has(run)) streakReached.set(run, firstOfDay.get(day)!);
  });

  // Lesson per hari.
  const lessonsPerDay = new Map<number, string[]>();
  for (const at of lessonTimes.sort(byTime)) {
    const day = wibDay(at);
    lessonsPerDay.set(day, [...(lessonsPerDay.get(day) ?? []), at]);
  }
  const busiestDay = Math.max(0, ...[...lessonsPerDay.values()].map((items) => items.length));
  const marathonAt = [...lessonsPerDay.values()]
    .filter((items) => items.length >= 5)
    .map((items) => items[4])
    .sort(byTime)[0];

  const earlyBird = activity.find((at) => wibHour(at) >= 4 && wibHour(at) < 7);
  const nightOwl = activity.find((at) => wibHour(at) >= 22 || wibHour(at) < 4);
  const weekendAt = days
    .filter((day) => wibWeekday(firstOfDay.get(day)!) === 6 && firstOfDay.has(day + 1))
    .map((day) => firstOfDay.get(day + 1)!)[0];

  // Rank dari riwayat XP: saat total pertama kali mencapai batas rank.
  const xpRows = [...data.xp].sort((a, b) => byTime(a.at, b.at));
  const xpReached = (min: number) => {
    let running = 0;
    for (const row of xpRows) {
      running += row.xp;
      if (running >= min) return row.at;
    }
    return undefined;
  };
  const rankAt = (name: string) => {
    const rank = RANKS.find((item) => item.name === name);
    return rank ? xpReached(rank.minXp) : undefined;
  };

  // Roadmap tuntas: semua node wajib selesai; cabang cukup satu opsi.
  const nodeCourses = (nodes: RoadmapCourseNode[]) => nodes.filter((node) => !node.optional).map((node) => courseCompletedAt(node.courseSlug));
  const roadmapDone = ROADMAPS.flatMap((roadmap) => {
    const parts = roadmap.nodes.map((node) => {
      if (node.type === "course") return node.optional ? null : courseCompletedAt(node.courseSlug);
      const options = node.options.map((option) => latest(nodeCourses(option.nodes))).filter(Boolean) as string[];
      return options.sort(byTime)[0];
    });
    const required = parts.filter((part) => part !== null);
    const at = required.length > 0 ? latest(required) : undefined;
    return at ? [at] : [];
  });

  const quizTimes = passTimes((type) => type === "quiz");
  const quizMaster = attempts.filter((attempt) => attempt.type === "quiz" && attempt.score >= 90).map((attempt) => attempt.at)[0];
  const perfect = attempts.find((attempt) => attempt.score >= 100)?.at;

  const rules: Record<string, { at?: string; progress?: number }> = {
    "first-steps": { at: nth(lessonTimes, 1) },
    "warming-up": { at: nth(lessonTimes, 10), progress: lessonTimes.length },
    "steady-learner": { at: nth(lessonTimes, 25), progress: lessonTimes.length },
    "rajin-belajar": { at: nth(lessonTimes, 50), progress: lessonTimes.length },
    "knowledge-keeper": { at: nth(lessonTimes, 70), progress: lessonTimes.length },
    "course-finisher": { at: nth(completedCourses, 1) },
    "course-collector": { at: nth(completedCourses, 3), progress: completedCourses.length },
    "course-master": { at: nth(completedCourses, 5), progress: completedCourses.length },
    "qa-foundation": { at: courseCompletedAt("qa-fundamentals"), progress: courseProgress("qa-fundamentals") },
    "web-api-explorer": { at: courseCompletedAt("dasar-web-api"), progress: courseProgress("dasar-web-api") },
    "test-designer": { at: courseCompletedAt("test-design"), progress: courseProgress("test-design") },
    "bug-reporter": { at: courseCompletedAt("bug-reporting"), progress: courseProgress("bug-reporting") },
    "bug-hunter": { at: nth(passTimes((type) => type === "bug-hunt"), 1) },
    "bug-slayer": { at: allOf(slugsOf("bug-hunt")), progress: passedCount(slugsOf("bug-hunt")) },
    "test-case-writer": { at: nth(passTimes((type) => type === "test-case"), 1) },
    "automation-starter": { at: lessons.find((lesson) => AUTOMATION_COURSES.has(lesson.courseSlug))?.completedAt },
    "locator-pro": { at: nth(passTimes((type) => type === "locator"), 1) },
    "playwright-graduate": { at: courseCompletedAt("playwright"), progress: courseProgress("playwright") },
    "git-ready": { at: courseCompletedAt("git-github"), progress: courseProgress("git-github") },
    "code-ready": { at: courseCompletedAt("javascript"), progress: courseProgress("javascript") },
    "type-safe": { at: courseCompletedAt("typescript"), progress: courseProgress("typescript") },
    "challenge-starter": { at: nth(challengePasses, 1) },
    "challenge-runner": { at: nth(challengePasses, 5), progress: challengePasses.length },
    "quiz-rookie": { at: nth(quizTimes, 1) },
    "quiz-master": { at: quizMaster },
    "quiz-collector": { at: allOf(slugsOf("quiz")), progress: passedCount(slugsOf("quiz")) },
    "perfect-score": { at: perfect },
    "first-try": { at: nth(firstAttemptPassed, 1) },
    "pantang-menyerah": { at: nth(comeback, 1) },
    "all-rounder": { at: latest(allTypes.map((type) => typeFirst.get(type))), progress: typeFirst.size },
    "playground-champion": { at: allOf(sideQuests), progress: passedCount(sideQuests) },
    "on-fire": { at: streakReached.get(3), progress: bestStreak },
    "consistent-learner": { at: streakReached.get(7), progress: bestStreak },
    unstoppable: { at: streakReached.get(30), progress: bestStreak },
    marathon: { at: marathonAt, progress: busiestDay },
    "early-bird": { at: earlyBird },
    "night-owl": { at: nightOwl },
    "weekend-warrior": { at: weekendAt },
    "rising-star": { at: rankAt("Practitioner") },
    "grand-learner": { at: rankAt("Master") },
    "roadmap-finisher": { at: nth(roadmapDone, 1) },
    "roadmap-conqueror": { at: nth(roadmapDone, 3), progress: roadmapDone.length },
  };

  return ACHIEVEMENTS.map((achievement) => {
    const rule = rules[achievement.id] ?? {};
    return {
      achievement,
      earnedAt: rule.at,
      progress: !rule.at && achievement.target ? Math.min(rule.progress ?? 0, achievement.target - 1) : undefined,
    };
  });
}

// Mengubah hasil hitung menjadi state tampilan; hari dan jam mengikuti zona waktu browser,
// sama seperti tanggal di tab Pencapaian.
export function toAchievementStates(computed: ComputedAchievement[], now = Date.now()): AchievementState[] {
  const today = new Date(now);
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  return computed.map(({ achievement, earnedAt, progress }) => {
    if (!earnedAt) return { achievement, progress };
    const date = new Date(earnedAt);
    const startOfDay = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    return {
      achievement,
      earned: {
        achievementId: achievement.id,
        daysAgo: Math.max(0, Math.round((startOfToday - startOfDay) / DAY_MS)),
        time: `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`,
      },
    };
  });
}

// Semua achievement belum diperoleh, untuk saat data belum termuat atau tidak tersedia.
export function emptyAchievementStates(): AchievementState[] {
  return ACHIEVEMENTS.map((achievement) => ({ achievement, progress: achievement.target ? 0 : undefined }));
}
