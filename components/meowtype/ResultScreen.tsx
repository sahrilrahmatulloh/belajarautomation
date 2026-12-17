"use client";

import Image from "next/image";
import { BarChart3, Play, Share2, Star, Trophy } from "lucide-react";

import { Button } from "@/components/ui/button";
import { MEOWTYPE_RULES } from "@/data/meowtype";
import { xpStatusMessage } from "@/lib/meowtype/rules";
import { MeowTypeGame, MeowTypeResult } from "@/lib/meowtype/types";
import { notify } from "@/lib/notify";

import { choiceLabel, formatClock } from "./format";
import GuestPrompt from "./GuestPrompt";

interface ResultScreenProps {
  game: MeowTypeGame;
  result: MeowTypeResult;
  isGuest: boolean;
  // Akun sungguhan: hasil tidak tersimpan, mis. sesi sudah kedaluwarsa.
  saveFailed: boolean;
  onPlayAgain: () => void;
  onChangeLevel: () => void;
}

// Layar hasil (PRD FR-04 B): nilai, statistik, status XP, dan maskot kucing putih yang senang
// tanpa mahkota atau elemen yang menyerupai identitas rank.
export default function ResultScreen({ game, result, isGuest, saveFailed, onPlayAgain, onChangeLevel }: ResultScreenProps) {
  const { stats, xp } = result;
  const xpTone = xp?.status === "bertambah" ? "border-emerald-500/40 bg-emerald-500/10" : "border-border bg-muted/50";

  const share = async () => {
    const text = `Nilaiku ${stats.score}/${MEOWTYPE_RULES.maxScore} di MeowType (${choiceLabel(game)}): ${stats.wpm} WPM, akurasi ${stats.accuracy}%.`;
    const url = `${window.location.origin}/meowtype`;
    try {
      if (navigator.share) {
        await navigator.share({ text, url });
        return;
      }
      await navigator.clipboard.writeText(`${text} ${url}`);
      notify.success("Hasil disalin. Tempel untuk membagikannya.");
    } catch (error) {
      if ((error as Error).name !== "AbortError") notify.error("Hasil tidak dapat dibagikan.");
    }
  };

  return (
    <section aria-labelledby="hasil-meowtype" className="rounded-2xl border border-border bg-card p-5 sm:p-6">
      <h2 id="hasil-meowtype" className="sr-only">
        Hasil permainan
      </h2>
      <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center">
        <Image src="/profile/basic/mochi.webp" alt="" width={144} height={144} className="h-28 w-28 shrink-0 sm:h-36 sm:w-36" />
        <div className="flex flex-col items-center gap-3 sm:items-start">
          <p className="text-sm font-semibold text-muted-foreground">{choiceLabel(game)}</p>
          <p className="text-5xl font-bold tabular-nums text-primary-accent" aria-label={`Nilai ${stats.score} dari ${MEOWTYPE_RULES.maxScore}`}>
            {stats.score} / {MEOWTYPE_RULES.maxScore}
          </p>
          {result.personalBest && (
            <p className="inline-flex items-center gap-2 rounded-full bg-amber-400 px-4 py-1.5 text-sm font-bold text-slate-950">
              <Star className="h-4 w-4" aria-hidden="true" />
              Rekor pribadi baru!
            </p>
          )}
        </div>
      </div>

      <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-5">
        {[
          ["WPM", String(stats.wpm)],
          ["Akurasi", `${stats.accuracy}%`],
          ["Typo", String(stats.typos)],
          ["Karakter", `${stats.correct} / ${stats.total}`],
          ["Waktu", formatClock(stats.elapsedMs)],
        ].map(([label, value]) => (
          <div key={label} className="flex items-center justify-between gap-2 sm:flex-col sm:items-start">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-lg font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>

      {isGuest ? (
        <GuestPrompt className="mt-5" />
      ) : (
        <p role="status" className={`mt-5 flex items-start gap-2 rounded-xl border p-3 text-sm ${xpTone}`}>
          <Trophy className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />
          {xp ? xpStatusMessage(xp, MEOWTYPE_RULES) : saveFailed ? "Hasil tidak dapat disimpan. Coba main lagi." : "Hasil ini tidak dapat diberi XP."}
        </p>
      )}

      <div className="mt-5 flex flex-wrap gap-2">
        <Button onClick={onPlayAgain}>
          <Play aria-hidden="true" />
          Main lagi
        </Button>
        <Button variant="outline" onClick={onChangeLevel}>
          <BarChart3 aria-hidden="true" />
          Ganti tingkat
        </Button>
        <Button variant="outline" onClick={share}>
          <Share2 aria-hidden="true" />
          Bagikan hasil
        </Button>
      </div>
    </section>
  );
}
