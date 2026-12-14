export type AchievementCategory =
  | "Belajar"
  | "Testing"
  | "Automation"
  | "Challenge"
  | "Konsistensi"
  | "Milestone";

// Nama ikon lucide-react yang dipakai badge achievement (sementara, sampai desain badge final).
export type AchievementIcon =
  | "Footprints"
  | "Sparkles"
  | "BookMarked"
  | "BookOpen"
  | "Library"
  | "GraduationCap"
  | "Layers"
  | "Medal"
  | "ShieldCheck"
  | "Globe"
  | "ClipboardList"
  | "FileWarning"
  | "Bug"
  | "BugOff"
  | "ListChecks"
  | "Bot"
  | "Crosshair"
  | "Drama"
  | "GitBranch"
  | "Code"
  | "FileCode"
  | "Swords"
  | "Target"
  | "CircleHelp"
  | "BrainCircuit"
  | "BadgeCheck"
  | "Star"
  | "Zap"
  | "Dumbbell"
  | "Shapes"
  | "Trophy"
  | "Flame"
  | "CalendarCheck"
  | "Rocket"
  | "Timer"
  | "Sunrise"
  | "Moon"
  | "CalendarDays"
  | "TrendingUp"
  | "Crown"
  | "Map"
  | "Mountain";

export interface Achievement {
  id: string;
  name: string;
  // Syarat memperoleh achievement.
  description: string;
  category: AchievementCategory;
  icon: AchievementIcon;
  // Hanya untuk achievement bertahap, mis. 50 pada "Selesaikan 50 materi".
  target?: number;
}
