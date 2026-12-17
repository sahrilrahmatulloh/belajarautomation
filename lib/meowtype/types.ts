import type { MeowTypeLanguage, MeowTypeLevel, MeowTypeMode } from "@/data/meowtype";
import type { TypingStats } from "@/lib/meowtype/scoring";
import type { PersonalRecord, XpResult } from "@/lib/meowtype/rules";

// Permainan yang sedang berjalan. sessionId hanya untuk akun sungguhan (sesi di database).
export interface MeowTypeGame {
  sessionId: string | null;
  textId: string;
  text: string;
  topic: string;
  mode: MeowTypeMode;
  language: MeowTypeLanguage | null;
  level: MeowTypeLevel;
  timeLimitSeconds: number;
}

export type MeowTypeStartError = "terlalu-sering" | "maintenance" | "tidak-tersedia";

export type MeowTypeStart = { game: MeowTypeGame } | { error: MeowTypeStartError };

export interface MeowTypeResult {
  stats: TypingStats;
  // null untuk tamu: hasil tidak disimpan dan tanpa XP.
  xp: XpResult | null;
  personalBest: boolean;
  // Total XP akun sungguhan sesudah permainan ini, untuk memperbarui rank.
  totalXp: number | null;
}

export interface MeowTypeRecord extends PersonalRecord {
  mode: MeowTypeMode;
  language: MeowTypeLanguage | null;
  level: MeowTypeLevel;
}

export interface MeowTypeSummary {
  weekXp: number;
  lifetimeXp: number;
  todayBest: number;
  records: MeowTypeRecord[];
}

export const recordKey = (item: { mode: MeowTypeMode; language: MeowTypeLanguage | null; level: MeowTypeLevel }) =>
  `${item.mode}/${item.language ?? "-"}/${item.level}`;
