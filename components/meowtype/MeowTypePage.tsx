"use client";

import { useState } from "react";

import { MEOWTYPE_RULES } from "@/data/meowtype";
import { useMeowTypeGame, useMeowTypeSummary } from "@/lib/meowtype/client";
import { Keystroke, scoreTyping } from "@/lib/meowtype/scoring";
import { MeowTypeGame, MeowTypeResult, MeowTypeStartError } from "@/lib/meowtype/types";
import { notify } from "@/lib/notify";

import ChoiceScreen, { MeowTypeChoiceState } from "./ChoiceScreen";
import MeowTypeBanner from "./MeowTypeBanner";
import PlayScreen from "./PlayScreen";
import ResultScreen from "./ResultScreen";

type Screen =
  | { kind: "pilih" }
  | { kind: "main"; game: MeowTypeGame; round: number }
  | { kind: "menilai"; game: MeowTypeGame }
  | { kind: "hasil"; game: MeowTypeGame; result: MeowTypeResult; saveFailed: boolean };

const START_ERROR: Record<MeowTypeStartError, string> = {
  "terlalu-sering": "Terlalu sering memulai permainan. Tunggu sebentar, lalu coba lagi.",
  maintenance: "MeowType tidak dapat dimulai karena maintenance akan segera berlangsung.",
  "tidak-tersedia": "Teks untuk pilihan ini belum tersedia.",
};

// Halaman MeowType (PRD FR-04 B): layar pilihan → bermain → hasil.
export default function MeowTypePage() {
  const { account, start, finish } = useMeowTypeGame();
  const { summary, reload } = useMeowTypeSummary();
  const [choice, setChoice] = useState<MeowTypeChoiceState>({ mode: "code-sprint", language: "javascript", level: "mudah" });
  const [screen, setScreen] = useState<Screen>({ kind: "pilih" });
  const [starting, setStarting] = useState(false);
  const isGuest = account === "guest";

  const begin = async () => {
    if (starting) return;
    setStarting(true);
    try {
      const started = await start({ mode: choice.mode, language: choice.mode === "code-sprint" ? choice.language : null, level: choice.level });
      if ("error" in started) {
        notify.error(START_ERROR[started.error], { id: "meowtype-mulai" });
        setScreen({ kind: "pilih" });
        return;
      }
      setScreen((current) => ({ kind: "main", game: started.game, round: current.kind === "main" ? current.round + 1 : 0 }));
    } catch {
      notify.error("Permainan tidak dapat dimulai. Periksa koneksi, lalu coba lagi.", { id: "meowtype-mulai" });
    } finally {
      setStarting(false);
    }
  };

  const complete = async (game: MeowTypeGame, keystrokes: Keystroke[]) => {
    setScreen({ kind: "menilai", game });
    let result: MeowTypeResult | null = null;
    try {
      result = await finish(game, keystrokes);
    } catch {
      result = null;
    }
    const saveFailed = result === null;
    // Bila server gagal mencatat, hasil tetap ditampilkan dari penilaian di browser tanpa XP.
    const shown = result ?? { stats: scoreTyping(game.text, keystrokes, game.timeLimitSeconds, MEOWTYPE_RULES.maxScore), xp: null, personalBest: false, totalXp: null };
    setScreen({ kind: "hasil", game, result: shown, saveFailed });
    void reload();
  };

  return (
    <div className="space-y-5">
      <MeowTypeBanner />

      {screen.kind === "pilih" && (
        <ChoiceScreen choice={choice} onChange={setChoice} isGuest={isGuest} summary={summary} starting={starting} onStart={begin} />
      )}

      {screen.kind === "main" && (
        <PlayScreen
          key={`${screen.game.textId}-${screen.round}`}
          game={screen.game}
          onFinish={(keystrokes) => void complete(screen.game, keystrokes)}
          onRestart={begin}
          onExit={() => setScreen({ kind: "pilih" })}
        />
      )}

      {screen.kind === "menilai" && (
        <p role="status" className="rounded-2xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
          Menilai hasil...
        </p>
      )}

      {screen.kind === "hasil" && (
        <ResultScreen
          game={screen.game}
          result={screen.result}
          isGuest={isGuest}
          saveFailed={screen.saveFailed}
          onPlayAgain={begin}
          onChangeLevel={() => setScreen({ kind: "pilih" })}
        />
      )}
    </div>
  );
}
