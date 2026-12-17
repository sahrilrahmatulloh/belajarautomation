import "server-only";

import { MEOWTYPE_RULES } from "@/data/meowtype";
import { getCurrentMaintenance } from "@/lib/maintenanceServer";
import { TypingStats } from "@/lib/meowtype/scoring";
import { MeowTypeChoice } from "@/lib/meowtype/texts";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

// Pencatat MeowType di server (PRD FR-04 B): sesi dan XP akun sungguhan dicatat lewat service role.
// Angka aturan berasal dari data/meowtype.ts dan dikirim ke fungsi database.

// Game tidak dapat dimulai sejak tahap Persiapan maintenance (PRD FR-16 K v2.70).
export async function maintenanceBlocksStart(now = Date.now()) {
  const current = await getCurrentMaintenance();
  return Boolean(current && now >= Date.parse(current.start_at) - current.prep_minutes * 60_000);
}

// Permainan yang terpotong maintenance Aktif tidak memberi XP.
export async function maintenanceIsActive(now = Date.now()) {
  const current = await getCurrentMaintenance();
  return Boolean(current && now >= Date.parse(current.start_at));
}

export async function startSession(userId: string, textId: string, choice: MeowTypeChoice, timeLimitSeconds: number) {
  const admin = getSupabaseAdminClient();
  if (!admin) return null;
  const { data, error } = await admin.rpc("start_typing_session", {
    p_user: userId,
    p_text_id: textId,
    p_mode: choice.mode,
    p_language: choice.language,
    p_level: choice.level,
    p_time_limit: timeLimitSeconds,
    p_max_per_minute: MEOWTYPE_RULES.maxSessionsPerMinute,
  });
  if (error || !data) return null;
  return data as { id: string; started_at: string } | { error: "terlalu-sering" };
}

export interface SessionRow {
  id: string;
  text_id: string;
  mode: string;
  language: string | null;
  level: string;
  time_limit_seconds: number;
  status: string;
}

export async function getSession(userId: string, sessionId: string): Promise<SessionRow | null> {
  const admin = getSupabaseAdminClient();
  if (!admin) return null;
  const { data, error } = await admin
    .from("typing_sessions")
    .select("id, text_id, mode, language, level, time_limit_seconds, status")
    .eq("id", sessionId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error || !data) return null;
  return data as SessionRow;
}

export interface FinishRow {
  status: "selesai" | "ditolak";
  reason: string | null;
  xp_awarded: number;
  day_best_before: number;
  day_best: number;
  week_xp: number;
  lifetime_xp: number;
  personal_best: boolean;
  total_xp: number;
}

export async function finishSession(
  userId: string,
  sessionId: string,
  keystrokes: unknown[],
  stats: TypingStats,
  typedMs: number,
  reject: string | null
): Promise<FinishRow | null> {
  const admin = getSupabaseAdminClient();
  if (!admin) return null;
  const { data, error } = await admin.rpc("finish_typing_session", {
    p_user: userId,
    p_session: sessionId,
    p_keystrokes: keystrokes,
    p_score: stats.score,
    p_wpm: stats.wpm,
    p_accuracy: stats.accuracy,
    p_typos: stats.typos,
    p_correct: stats.correct,
    p_total: stats.total,
    p_typed_ms: Math.round(typedMs),
    p_reject: reject,
    p_max_wpm: MEOWTYPE_RULES.maxWpm,
    p_weekly_cap: MEOWTYPE_RULES.weeklyXpCap,
    p_lifetime_cap: MEOWTYPE_RULES.lifetimeXpCap,
    p_grace_seconds: MEOWTYPE_RULES.graceSeconds,
    p_prestart_seconds: MEOWTYPE_RULES.preStartMaxSeconds,
  });
  if (error || !data) return null;
  return data as FinishRow;
}
