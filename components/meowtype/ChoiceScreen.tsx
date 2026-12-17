"use client";

import { useSyncExternalStore } from "react";
import { BarChart3, Code2, Crosshair, Keyboard, Play, Star, Trophy, Zap } from "lucide-react";

import { Button } from "@/components/ui/button";
import { MEOWTYPE_LANGUAGES, MEOWTYPE_LEVELS, MEOWTYPE_MODES, MEOWTYPE_RULES, MeowTypeLanguage, MeowTypeLevel, MeowTypeMode } from "@/data/meowtype";
import { MeowTypeSummary, recordKey } from "@/lib/meowtype/types";

import GuestPrompt from "./GuestPrompt";

export interface MeowTypeChoiceState {
  mode: MeowTypeMode;
  // Bahasa terakhir dipilih tetap diingat saat berpindah ke Locator Rush.
  language: MeowTypeLanguage;
  level: MeowTypeLevel;
}

interface ChoiceScreenProps {
  choice: MeowTypeChoiceState;
  onChange: (choice: MeowTypeChoiceState) => void;
  isGuest: boolean;
  summary: MeowTypeSummary | null;
  starting: boolean;
  onStart: () => void;
}

const noopSubscribe = () => () => {};

const MODE_ICON = { "code-sprint": Zap, "locator-rush": Crosshair } as const;
const LEVEL_DOT = { mudah: "bg-emerald-500", sedang: "bg-amber-500", sulit: "bg-rose-500" } as const;

function SectionTitle({ id, icon: Icon, children }: { id: string; icon: typeof Zap; children: React.ReactNode }) {
  return (
    <h2 id={id} className="flex items-center gap-2 text-base font-semibold">
      <Icon className="h-5 w-5 text-primary-accent" aria-hidden="true" />
      {children}
    </h2>
  );
}

const chip = (active: boolean) =>
  `inline-flex min-h-10 items-center justify-center gap-2 rounded-full border px-4 text-sm font-semibold transition-colors ${
    active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-muted"
  }`;

// Layar pilihan (PRD FR-04 B "Alur dan tampilan"): Mode → Bahasa (khusus Code Sprint) → Tingkat → Mulai.
export default function ChoiceScreen({ choice, onChange, isGuest, summary, starting, onStart }: ChoiceScreenProps) {
  // Mulai baru aktif setelah halaman siap di browser; klik sebelumnya tidak melakukan apa-apa.
  const isHydrated = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const isCodeSprint = choice.mode === "code-sprint";
  const language = isCodeSprint ? choice.language : null;
  const records = new Map((summary?.records ?? []).map((record) => [recordKey(record), record]));
  const weekXp = Math.min(summary?.weekXp ?? 0, MEOWTYPE_RULES.weeklyXpCap);

  return (
    <div className="space-y-6">
      <section aria-labelledby="pilih-mode" className="space-y-3">
        <SectionTitle id="pilih-mode" icon={Zap}>Pilih Mode</SectionTitle>
        <div role="group" aria-labelledby="pilih-mode" className="flex flex-wrap gap-2">
          {MEOWTYPE_MODES.map((mode) => {
            const Icon = MODE_ICON[mode.id];
            return (
              <button key={mode.id} type="button" aria-pressed={choice.mode === mode.id} onClick={() => onChange({ ...choice, mode: mode.id })} className={chip(choice.mode === mode.id)}>
                <Icon className="h-4 w-4" aria-hidden="true" />
                {mode.label}
              </button>
            );
          })}
        </div>
      </section>

      {isCodeSprint && (
        <section aria-labelledby="pilih-bahasa" className="space-y-3">
          <SectionTitle id="pilih-bahasa" icon={Code2}>Pilih Bahasa</SectionTitle>
          {/* Mobile memakai dropdown agar pilihan bahasa tidak memenuhi layar. */}
          <div role="group" aria-labelledby="pilih-bahasa" className="hidden flex-wrap gap-2 sm:flex">
            {MEOWTYPE_LANGUAGES.map((item) => (
              <button key={item.id} type="button" aria-pressed={choice.language === item.id} onClick={() => onChange({ ...choice, language: item.id })} className={chip(choice.language === item.id)}>
                {item.label}
              </button>
            ))}
          </div>
          <select
            aria-label="Bahasa"
            value={choice.language}
            onChange={(event) => onChange({ ...choice, language: event.target.value as MeowTypeLanguage })}
            className="h-10 w-full rounded-lg border border-border bg-card px-3 text-sm sm:hidden"
          >
            {MEOWTYPE_LANGUAGES.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </section>
      )}

      <section aria-labelledby="pilih-tingkat" className="space-y-3">
        <SectionTitle id="pilih-tingkat" icon={BarChart3}>Pilih Tingkat Kesulitan</SectionTitle>
        <div className={`grid gap-3 ${isGuest ? "sm:grid-cols-3" : "sm:grid-cols-3 xl:grid-cols-4"}`}>
          <div role="group" aria-labelledby="pilih-tingkat" className="contents">
            {MEOWTYPE_LEVELS.map((level) => {
              const active = choice.level === level.id;
              const record = records.get(recordKey({ mode: choice.mode, language, level: level.id }));
              return (
                <button
                  key={level.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChange({ ...choice, level: level.id })}
                  className={`flex flex-col gap-1 rounded-2xl border bg-card p-4 text-left transition-colors ${active ? "border-primary ring-2 ring-primary/30" : "border-border hover:bg-muted/60"}`}
                >
                  <span className="flex items-center gap-2 font-semibold">
                    <span className={`h-2.5 w-2.5 rounded-full ${LEVEL_DOT[level.id]}`} aria-hidden="true" />
                    {level.label}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    ± {level.targetLength} karakter · {level.timeLimitSeconds} detik
                  </span>
                  {!isGuest && (
                    <span className="mt-2 flex items-start gap-1.5 border-t border-border pt-2 text-sm">
                      <Trophy className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />
                      {record ? (
                        <span>
                          Rekor pribadi: {record.score} / {MEOWTYPE_RULES.maxScore} · {record.wpm} WPM · {record.accuracy}%
                        </span>
                      ) : (
                        <span className="text-muted-foreground">Belum ada rekor</span>
                      )}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {!isGuest && (
            <section aria-labelledby="xp-minggu-ini" className="rounded-2xl border border-border bg-card p-4 sm:col-span-3 xl:col-span-1">
              <h3 id="xp-minggu-ini" className="flex items-center gap-2 text-sm font-semibold">
                <Star className="h-4 w-4 text-amber-500" aria-hidden="true" />
                XP minggu ini
              </h3>
              <p className="mt-2 text-2xl font-bold tabular-nums">
                {summary ? `${weekXp} / ${MEOWTYPE_RULES.weeklyXpCap} XP` : "…"}
              </p>
              <div
                role="progressbar"
                aria-label="XP minggu ini"
                aria-valuemin={0}
                aria-valuemax={MEOWTYPE_RULES.weeklyXpCap}
                aria-valuenow={weekXp}
                className="mt-3 h-2 overflow-hidden rounded-full bg-muted"
              >
                <div className="h-full rounded-full bg-primary" style={{ width: `${(weekXp / MEOWTYPE_RULES.weeklyXpCap) * 100}%` }} />
              </div>
              <p className="mt-3 text-sm text-muted-foreground">Nilai terbaik setiap hari menjadi XP.</p>
            </section>
          )}
        </div>
      </section>

      {isGuest && <GuestPrompt />}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <Button size="lg" className="w-full sm:w-72" onClick={onStart} disabled={starting || !isHydrated}>
          <Play aria-hidden="true" />
          {starting ? "Menyiapkan teks..." : "Mulai"}
        </Button>
        <p className="flex items-center gap-2 text-sm text-muted-foreground sm:hidden">
          <Keyboard className="h-4 w-4 shrink-0" aria-hidden="true" />
          Paling nyaman dimainkan dengan keyboard
        </p>
      </div>
    </div>
  );
}
