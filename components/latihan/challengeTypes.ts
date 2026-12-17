import { Bug, ClipboardList, Crosshair, FileCheck2, LucideIcon } from "lucide-react";

import { ChallengeType } from "@/types/Challenge";

// Nilai, label, dan ikon tiap jenis latihan (PRD FR-04 A v2.70). Kuis adalah Kuis Modul; jenis lain
// adalah side quest.
export const CHALLENGE_TYPES: Record<
  ChallengeType,
  { value: string; label: string; icon: LucideIcon }
> = {
  quiz: { value: "kuis", label: "Kuis Modul", icon: ClipboardList },
  "bug-hunt": { value: "bug-hunt", label: "Bug Hunt", icon: Bug },
  "test-case": { value: "test-case", label: "Test Case Writing", icon: FileCheck2 },
  locator: { value: "locator", label: "Locator Challenge", icon: Crosshair },
};
