"use server";

import { MEOWTYPE_RULES } from "@/data/meowtype";
import { finishSession, getSession, maintenanceBlocksStart, maintenanceIsActive, startSession } from "@/lib/meowtype/record";
import { xpStatusOf } from "@/lib/meowtype/rules";
import { checkKeystrokes, scoreTyping } from "@/lib/meowtype/scoring";
import { findText, parseChoice, pickText, timeLimitOf } from "@/lib/meowtype/texts";
import { MeowTypeResult, MeowTypeStart } from "@/lib/meowtype/types";
import { getAuthenticatedUserId } from "@/lib/xp/record";

// Server Action MeowType (PRD FR-04 B "Anti-curang"): teks dikirim server saat permainan dimulai,
// dan hasil akun sungguhan dihitung ulang dari log ketikan di sini. Tamu dan akun demo memakai
// teks dari server yang sama, lalu dinilai di browser tanpa menulis ke database.

export async function startMeowType(choiceInput: unknown): Promise<MeowTypeStart> {
  const choice = parseChoice(choiceInput);
  if (!choice) return { error: "tidak-tersedia" };
  if (await maintenanceBlocksStart()) return { error: "maintenance" };
  const text = pickText(choice);
  if (!text) return { error: "tidak-tersedia" };
  const timeLimitSeconds = timeLimitOf(choice.level);

  const userId = await getAuthenticatedUserId();
  let sessionId: string | null = null;
  if (userId) {
    const session = await startSession(userId, text.id, choice, timeLimitSeconds);
    if (session && "error" in session) return { error: session.error };
    sessionId = session?.id ?? null;
  }
  return {
    game: { sessionId, textId: text.id, text: text.text, topic: text.topic, ...choice, timeLimitSeconds },
  };
}

// Hanya untuk akun sungguhan; null bila sesi tidak dikenal atau sudah dikirim.
export async function finishMeowType(sessionId: unknown, keystrokesInput: unknown): Promise<MeowTypeResult | null> {
  if (typeof sessionId !== "string") return null;
  const userId = await getAuthenticatedUserId();
  if (!userId) return null;
  const session = await getSession(userId, sessionId);
  if (!session || session.status !== "berjalan") return null;
  const text = findText(session.text_id);
  if (!text) return null;

  const checked = checkKeystrokes(keystrokesInput, text.text.length, MEOWTYPE_RULES);
  const stats = scoreTyping(text.text, checked.keystrokes, session.time_limit_seconds, MEOWTYPE_RULES.maxScore);
  const lastAt = checked.keystrokes.at(-1)?.[1] ?? 0;
  const typedMs = Math.min(lastAt, session.time_limit_seconds * 1000);
  const reject = checked.problem ?? ((await maintenanceIsActive()) ? "maintenance" : null);

  const row = await finishSession(userId, sessionId, checked.keystrokes, stats, typedMs, reject);
  if (!row) return null;
  return {
    stats,
    xp: {
      status: xpStatusOf(row.xp_awarded, row.week_xp, row.lifetime_xp, MEOWTYPE_RULES, row.status === "ditolak"),
      awarded: row.xp_awarded,
      dayBestBefore: row.day_best_before,
      dayBest: row.day_best,
      weekXp: row.week_xp,
      lifetimeXp: row.lifetime_xp,
    },
    personalBest: row.personal_best,
    totalXp: row.total_xp,
  };
}
