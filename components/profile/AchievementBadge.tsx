import {
  BadgeCheck,
  BookMarked,
  BookOpen,
  Bot,
  BrainCircuit,
  Bug,
  BugOff,
  CalendarCheck,
  CalendarDays,
  CircleHelp,
  ClipboardList,
  Code,
  Crosshair,
  Crown,
  Drama,
  Dumbbell,
  FileCode,
  FileWarning,
  Flame,
  Footprints,
  GitBranch,
  Globe,
  GraduationCap,
  Layers,
  Library,
  ListChecks,
  LucideIcon,
  Map,
  Medal,
  Moon,
  Mountain,
  Rocket,
  Shapes,
  ShieldCheck,
  Sparkles,
  Star,
  Sunrise,
  Swords,
  Target,
  Timer,
  TrendingUp,
  Trophy,
  Zap,
} from "lucide-react";

import { AchievementCategory, AchievementIcon } from "@/types/Achievement";

// Ikon sementara sampai desain badge final tersedia.
const ICONS: Record<AchievementIcon, LucideIcon> = {
  Footprints,
  Sparkles,
  BookMarked,
  BookOpen,
  Library,
  GraduationCap,
  Layers,
  Medal,
  ShieldCheck,
  Globe,
  ClipboardList,
  FileWarning,
  Bug,
  BugOff,
  ListChecks,
  Bot,
  Crosshair,
  Drama,
  GitBranch,
  Code,
  FileCode,
  Swords,
  Target,
  CircleHelp,
  BrainCircuit,
  BadgeCheck,
  Star,
  Zap,
  Dumbbell,
  Shapes,
  Trophy,
  Flame,
  CalendarCheck,
  Rocket,
  Timer,
  Sunrise,
  Moon,
  CalendarDays,
  TrendingUp,
  Crown,
  Map,
  Mountain,
};

const CATEGORY_COLORS: Record<AchievementCategory, string> = {
  Belajar: "#2563EB",
  Testing: "#0891B2",
  Automation: "#4F46E5",
  Challenge: "#DB2777",
  Konsistensi: "#EA580C",
  Milestone: "#0D9488",
};

// Badge achievement berbentuk heksagon agar tidak tertukar dengan emblem tameng
// rank (PRD FR-14). Berwarna sesuai kategori, abu-abu bila belum diperoleh.
export default function AchievementBadge({
  icon,
  category,
  earned,
  size = 56,
}: {
  icon: AchievementIcon;
  category: AchievementCategory;
  earned: boolean;
  size?: number;
}) {
  const Icon = ICONS[icon];

  return (
    <span aria-hidden="true" className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full">
        <polygon
          points="50,3 91,26.5 91,73.5 50,97 9,73.5 9,26.5"
          strokeWidth="4"
          strokeLinejoin="round"
          className={earned ? "stroke-white/35" : "fill-muted stroke-border"}
          style={earned ? { fill: CATEGORY_COLORS[category] } : undefined}
        />
      </svg>
      <Icon
        className={`relative ${earned ? "text-white" : "text-muted-foreground"}`}
        style={{ width: size * 0.42, height: size * 0.42 }}
      />
    </span>
  );
}
