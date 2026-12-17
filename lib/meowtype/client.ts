"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

import { finishMeowType, startMeowType } from "@/app/meowtype/actions";
import { MEOWTYPE_RULES } from "@/data/meowtype";
import { refreshRealProgress } from "@/lib/realProgress";
import { beatsRecord, ledgerOf, PlayedGame, playGame, recordsOf } from "@/lib/meowtype/rules";
import { checkKeystrokes, Keystroke, scoreTyping } from "@/lib/meowtype/scoring";
import { MeowTypeGame, MeowTypeRecord, MeowTypeResult, MeowTypeStart, MeowTypeSummary, recordKey } from "@/lib/meowtype/types";
import { useSession } from "@/lib/session";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { Session } from "@/types/Auth";

// Lapisan MeowType di browser (PRD FR-04 B "Akun demo dan tamu"). Ketiga jenis akun memulai lewat
// Server Action yang sama agar teks selalu berasal dari server.
// - Akun Supabase: hasil dihitung ulang dan dicatat server (app/meowtype/actions.ts).
// - Akun demo: dinilai di browser dengan aturan XP yang sama dan disimpan di localStorage; XP-nya
//   tidak masuk total XP akun demo.
// - Tamu: hanya dinilai di browser, tidak disimpan dan tanpa XP.
const STORAGE_KEY = "belajarautomation-meowtype";

type DemoStore = Record<string, PlayedGame[]>;

let cache: DemoStore | null = null;
const listeners = new Set<() => void>();
const EMPTY: DemoStore = {};

function readStore(): DemoStore {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}");
    return parsed && typeof parsed === "object" ? (parsed as DemoStore) : {};
  } catch {
    return {};
  }
}

function getSnapshot() {
  if (cache === null) cache = readStore();
  return cache;
}

function writeStore(next: DemoStore) {
  cache = next;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) {
      cache = null;
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

type Account = "real" | "demo" | "guest";

function accountOf(session: Session | null): Account {
  if (session?.source === "supabase") return "real";
  return session ? "demo" : "guest";
}

const demoKey = (session: Session | null) => session?.userId ?? "demo";

function demoSummary(games: PlayedGame[]): MeowTypeSummary {
  const ledger = ledgerOf(games, Date.now());
  return { weekXp: ledger.weekXp, lifetimeXp: ledger.lifetimeXp, todayBest: ledger.dayBest, records: recordsOf(games) };
}

interface SummaryRow {
  week_xp: number;
  lifetime_xp: number;
  today_best: number;
  records: { mode: MeowTypeRecord["mode"]; language: MeowTypeRecord["language"]; level: MeowTypeRecord["level"]; score: number; wpm: number; accuracy: number }[];
}

async function loadRealSummary(): Promise<MeowTypeSummary | null> {
  const client = getSupabaseBrowserClient();
  if (!client) return null;
  const { data, error } = await client.rpc("get_my_meowtype");
  if (error || !data) return null;
  const row = data as SummaryRow;
  return { weekXp: row.week_xp, lifetimeXp: row.lifetime_xp, todayBest: row.today_best, records: row.records ?? [] };
}

// Kuota XP minggu ini, nilai terbaik hari ini, dan rekor pribadi. null untuk tamu atau selama dimuat.
export function useMeowTypeSummary() {
  const session = useSession();
  const account = accountOf(session);
  const store = useSyncExternalStore(subscribe, getSnapshot, () => EMPTY);
  const [real, setReal] = useState<{ userId: string; summary: MeowTypeSummary | null } | null>(null);
  const userId = account === "real" ? (session?.userId ?? null) : null;

  const reload = useCallback(async () => {
    if (!userId) return;
    const summary = await loadRealSummary();
    setReal({ userId, summary });
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    void loadRealSummary().then((summary) => {
      if (!cancelled) setReal({ userId, summary });
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  if (account === "guest") return { summary: null, reload };
  if (account === "demo") return { summary: demoSummary(store[demoKey(session)] ?? []), reload };
  return { summary: real?.userId === userId ? real.summary : null, reload };
}

// Memulai dan mengirim permainan sesuai jenis akun yang sedang login.
export function useMeowTypeGame() {
  const session = useSession();
  const account = accountOf(session);

  const start = useCallback((choice: Pick<MeowTypeGame, "mode" | "language" | "level">): Promise<MeowTypeStart> => startMeowType(choice), []);

  const finish = useCallback(
    async (game: MeowTypeGame, keystrokes: Keystroke[]): Promise<MeowTypeResult | null> => {
      if (account === "real") {
        if (!game.sessionId) return null;
        const result = await finishMeowType(game.sessionId, keystrokes);
        if (result?.xp && result.xp.awarded > 0) void refreshRealProgress();
        return result;
      }

      const checked = checkKeystrokes(keystrokes, game.text.length, MEOWTYPE_RULES);
      const stats = scoreTyping(game.text, checked.keystrokes, game.timeLimitSeconds, MEOWTYPE_RULES.maxScore);
      if (account === "guest") return { stats, xp: null, personalBest: false, totalXp: null };

      const store = getSnapshot();
      const key = demoKey(session);
      const games = store[key] ?? [];
      const rejected = checked.problem !== null || stats.wpm > MEOWTYPE_RULES.maxWpm;
      const record = recordsOf(games).find((item) => recordKey(item) === recordKey(game)) ?? null;
      const played = playGame(
        games,
        { finishedAt: Date.now(), mode: game.mode, language: game.language, level: game.level, score: stats.score, wpm: stats.wpm, accuracy: stats.accuracy, rejected },
        MEOWTYPE_RULES
      );
      writeStore({ ...store, [key]: [...games, played.game] });
      return { stats, xp: played.xp, personalBest: !rejected && beatsRecord(stats, record), totalXp: null };
    },
    [account, session]
  );

  return { account, start, finish };
}
