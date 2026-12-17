import { CHALLENGES } from "@/data/challenges";
import { COURSE_DETAILS } from "@/data/courseDetails";
import { Achievement } from "@/types/Achievement";
import { ChallengeType } from "@/types/Challenge";

// Daftar final achievement PRD FR-14 (v2.56, disesuaikan v2.70): 42 achievement dalam 6 kategori. Hanya tampil di
// profil, tidak memberikan XP, dan tidak dapat dibeli. Syaratnya dihitung di lib/achievements.ts
// dari riwayat lesson, percobaan latihan, dan XP.

// Jumlah modul course, agar target achievement course selalu sama dengan isi course. Course selesai
// setelah seluruh modulnya selesai, termasuk Kuis Modul (PRD FR-14 dan FR-05 v2.70).
export function courseModuleCount(courseSlug: string) {
  return COURSE_DETAILS.find((item) => item.courseSlug === courseSlug)?.modules.length ?? 0;
}

export function challengeCount(type?: ChallengeType) {
  return CHALLENGES.filter((challenge) => !type || challenge.type === type).length;
}

// Side quest: semua latihan selain Kuis Modul.
export const sideQuestCount = () => CHALLENGES.filter((challenge) => challenge.type !== "quiz").length;

export const ACHIEVEMENTS: Achievement[] = [
  // Belajar
  { id: "first-steps", name: "First Steps", description: "Menyelesaikan materi pertama", category: "Belajar", icon: "Footprints" },
  { id: "warming-up", name: "Warming Up", description: "Menyelesaikan 10 materi", category: "Belajar", icon: "Sparkles", target: 10 },
  { id: "steady-learner", name: "Steady Learner", description: "Menyelesaikan 25 materi", category: "Belajar", icon: "BookMarked", target: 25 },
  { id: "rajin-belajar", name: "Rajin Belajar", description: "Menyelesaikan 50 materi", category: "Belajar", icon: "BookOpen", target: 50 },
  { id: "knowledge-keeper", name: "Knowledge Keeper", description: "Menyelesaikan 70 materi", category: "Belajar", icon: "Library", target: 70 },
  { id: "course-finisher", name: "Course Finisher", description: "Menyelesaikan satu course (seluruh modul, termasuk Kuis Modul)", category: "Belajar", icon: "GraduationCap" },
  { id: "course-collector", name: "Course Collector", description: "Menyelesaikan 3 course", category: "Belajar", icon: "Layers", target: 3 },
  { id: "course-master", name: "Course Master", description: "Menyelesaikan 5 course", category: "Belajar", icon: "Medal", target: 5 },
  { id: "qa-foundation", name: "QA Foundation", description: "Menyelesaikan course QA Fundamental", category: "Belajar", icon: "ShieldCheck", target: courseModuleCount("qa-fundamentals") },
  { id: "web-api-explorer", name: "Web & API Explorer", description: "Menyelesaikan course Dasar Web & API", category: "Belajar", icon: "Globe", target: courseModuleCount("dasar-web-api") },

  // Testing
  { id: "test-designer", name: "Test Designer", description: "Menyelesaikan course Test Design & Test Case", category: "Testing", icon: "ClipboardList", target: courseModuleCount("test-design") },
  { id: "bug-reporter", name: "Bug Reporter", description: "Menyelesaikan course Bug Reporting", category: "Testing", icon: "FileWarning", target: courseModuleCount("bug-reporting") },
  { id: "bug-hunter", name: "Bug Hunter", description: "Lulus challenge bug hunt pertama", category: "Testing", icon: "Bug" },
  { id: "bug-slayer", name: "Bug Slayer", description: "Lulus semua challenge bug hunt", category: "Testing", icon: "BugOff", target: challengeCount("bug-hunt") },
  { id: "test-case-writer", name: "Test Case Writer", description: "Lulus challenge test case pertama", category: "Testing", icon: "ListChecks" },

  // Automation
  { id: "automation-starter", name: "Automation Starter", description: "Menyelesaikan materi automation pertama", category: "Automation", icon: "Bot" },
  { id: "locator-pro", name: "Locator Pro", description: "Lulus challenge locator pertama", category: "Automation", icon: "Crosshair" },
  { id: "playwright-graduate", name: "Playwright Graduate", description: "Menyelesaikan course Playwright", category: "Automation", icon: "Drama", target: courseModuleCount("playwright") },
  { id: "git-ready", name: "Git Ready", description: "Menyelesaikan course Git & GitHub", category: "Automation", icon: "GitBranch", target: courseModuleCount("git-github") },
  { id: "code-ready", name: "Code Ready", description: "Menyelesaikan course JavaScript", category: "Automation", icon: "Code", target: courseModuleCount("javascript") },
  { id: "type-safe", name: "Type Safe", description: "Menyelesaikan course TypeScript", category: "Automation", icon: "FileCode", target: courseModuleCount("typescript") },

  // Challenge (kuis tidak dihitung sebagai challenge)
  { id: "challenge-starter", name: "Challenge Starter", description: "Lulus challenge pertama", category: "Challenge", icon: "Swords" },
  { id: "challenge-runner", name: "Challenge Runner", description: "Lulus 5 challenge", category: "Challenge", icon: "Target", target: 5 },
  { id: "quiz-rookie", name: "Quiz Rookie", description: "Lulus kuis pertama", category: "Challenge", icon: "CircleHelp" },
  { id: "quiz-master", name: "Quiz Master", description: "Mencapai skor minimal 90% di sebuah kuis", category: "Challenge", icon: "BrainCircuit" },
  { id: "quiz-collector", name: "Quiz Collector", description: "Lulus semua Kuis Modul", category: "Challenge", icon: "BadgeCheck", target: challengeCount("quiz") },
  { id: "perfect-score", name: "Perfect Score", description: "Mencapai skor 100% di latihan apa pun", category: "Challenge", icon: "Star" },
  { id: "first-try", name: "First Try", description: "Lulus latihan pada percobaan pertama", category: "Challenge", icon: "Zap" },
  { id: "pantang-menyerah", name: "Pantang Menyerah", description: "Lulus latihan setelah gagal minimal 3 kali di latihan yang sama", category: "Challenge", icon: "Dumbbell" },
  { id: "all-rounder", name: "All Rounder", description: "Lulus minimal satu dari setiap jenis latihan: kuis, bug hunt, test case, dan locator", category: "Challenge", icon: "Shapes", target: 4 },
  // Id lama dipertahankan agar achievement yang sudah diperoleh tetap terbaca (PRD v2.70: Side Quest Champion).
  { id: "playground-champion", name: "Side Quest Champion", description: "Lulus semua side quest", category: "Challenge", icon: "Trophy", target: sideQuestCount() },

  // Konsistensi (hari dan jam dalam WIB)
  { id: "on-fire", name: "On Fire", description: "Aktif belajar 3 hari berturut-turut", category: "Konsistensi", icon: "Flame", target: 3 },
  { id: "consistent-learner", name: "Consistent Learner", description: "Aktif belajar 7 hari berturut-turut", category: "Konsistensi", icon: "CalendarCheck", target: 7 },
  { id: "unstoppable", name: "Unstoppable", description: "Aktif belajar 30 hari berturut-turut", category: "Konsistensi", icon: "Rocket", target: 30 },
  { id: "marathon", name: "Marathon", description: "Menyelesaikan 5 materi dalam satu hari", category: "Konsistensi", icon: "Timer", target: 5 },
  { id: "early-bird", name: "Early Bird", description: "Belajar antara pukul 04.00 dan 07.00 WIB", category: "Konsistensi", icon: "Sunrise" },
  { id: "night-owl", name: "Night Owl", description: "Belajar antara pukul 22.00 dan 04.00 WIB", category: "Konsistensi", icon: "Moon" },
  { id: "weekend-warrior", name: "Weekend Warrior", description: "Belajar di hari Sabtu dan Minggu pada pekan yang sama", category: "Konsistensi", icon: "CalendarDays" },

  // Milestone
  { id: "rising-star", name: "Rising Star", description: "Mencapai rank Practitioner", category: "Milestone", icon: "TrendingUp" },
  { id: "grand-learner", name: "Grand Learner", description: "Mencapai rank Master", category: "Milestone", icon: "Crown" },
  { id: "roadmap-finisher", name: "Roadmap Finisher", description: "Menuntaskan satu roadmap", category: "Milestone", icon: "Map" },
  { id: "roadmap-conqueror", name: "Roadmap Conqueror", description: "Menuntaskan 3 roadmap", category: "Milestone", icon: "Mountain", target: 3 },
];

export function getAchievement(id: string) {
  return ACHIEVEMENTS.find((achievement) => achievement.id === id);
}
