"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { JetBrains_Mono } from "next/font/google";
import { Crosshair, Gauge, Info, LogOut, RotateCcw, XCircle, Zap } from "lucide-react";

import { Button } from "@/components/ui/button";
import { MEOWTYPE_RULES } from "@/data/meowtype";
import { BACKSPACE, buildLayout, Keystroke, replay, statsOf, TypingState } from "@/lib/meowtype/scoring";
import { CharColor, useSyntaxColors } from "@/lib/meowtype/syntax";
import { MeowTypeGame } from "@/lib/meowtype/types";
import { notify } from "@/lib/notify";

import { choiceLabel, formatClock } from "./format";

const jetBrainsMono = JetBrains_Mono({ subsets: ["latin"], display: "swap" });

const TICK_MS = 200;
const ONE_MINUTE_MS = 60_000;
const FINAL_SECONDS_MS = 10_000;

interface PlayScreenProps {
  game: MeowTypeGame;
  onFinish: (keystrokes: Keystroke[]) => void;
  onRestart: () => void;
  onExit: () => void;
}

const isPrintable = (key: string) => key.length === 1 && key.charCodeAt(0) >= 32 && key.charCodeAt(0) <= 126;

// Satu karakter teks kode. Benar: warna sintaks; salah: merah bergaris bawah; belum diketik: redup.
function CodeChar({ char, status, color, isCursor }: { char: string; status: "indent" | "correct" | "wrong" | "pending"; color?: CharColor; isCursor: boolean }) {
  const isNewline = char === "\n";
  // Baris baru tampil sebagai slot 1 karakter di akhir baris agar kursor dan kesalahannya terlihat.
  const shown = isNewline ? (status === "wrong" ? "↵" : " ") : char;
  const style = status === "correct" && color ? ({ "--mt-light": color.light, "--mt-dark": color.dark } as React.CSSProperties) : undefined;
  const className = {
    indent: "bg-muted/70",
    correct: color ? "text-[var(--mt-light)] dark:text-[var(--mt-dark)]" : "text-foreground",
    wrong: `text-destructive underline decoration-2 underline-offset-4 ${char === " " ? "bg-destructive/15" : ""}`,
    pending: "text-muted-foreground",
  }[status];
  return (
    <span data-status={status} style={style} className={`relative ${className}`}>
      {isCursor && <span data-cursor aria-hidden="true" className="meowtype-caret absolute inset-y-0 -left-px w-0.5 rounded bg-primary" />}
      {shown}
    </span>
  );
}

// Layar bermain (PRD FR-04 B): mengetik langsung di atas teks kode, tanpa kotak ketik terlihat.
// Waktu mulai berjalan saat karakter pertama diketik; Enter dipakai untuk baris baru.
export default function PlayScreen({ game, onFinish, onRestart, onExit }: PlayScreenProps) {
  const layout = useMemo(() => buildLayout(game.text), [game.text]);
  const positionOf = useMemo(() => new Map(layout.typeable.map((index, position) => [index, position])), [layout]);
  const colors = useSyntaxColors(game.text, game.language);
  const limitMs = game.timeLimitSeconds * 1000;

  const keystrokes = useRef<Keystroke[]>([]);
  const startedAt = useRef<number | null>(null);
  const finished = useRef(false);
  const warned = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const codeArea = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<TypingState>(() => replay(layout, []));
  const [elapsed, setElapsed] = useState(0);
  const [isRunning, setRunning] = useState(false);

  const finish = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    onFinish([...keystrokes.current]);
  }, [onFinish]);

  const press = useCallback(
    (key: string) => {
      if (finished.current) return;
      const now = performance.now();
      if (startedAt.current === null) {
        // Backspace sebelum mulai tidak memulai waktu.
        if (key === BACKSPACE) return;
        startedAt.current = now;
        setRunning(true);
      }
      const at = Math.round(now - startedAt.current);
      if (at > limitMs) return finish();
      keystrokes.current.push([key, at]);
      const next = replay(layout, keystrokes.current, limitMs);
      setState(next);
      setElapsed(at);
      if (next.completed) finish();
    },
    [finish, layout, limitMs]
  );

  useEffect(() => {
    input.current?.focus();
  }, []);

  // Waktu berjalan; saat habis, karakter yang belum diketik dihitung salah.
  useEffect(() => {
    if (!isRunning) return;
    const timer = window.setInterval(() => {
      if (startedAt.current === null || finished.current) return;
      const now = performance.now() - startedAt.current;
      setElapsed(now);
      if (!warned.current && limitMs > ONE_MINUTE_MS && limitMs - now <= ONE_MINUTE_MS) {
        warned.current = true;
        notify.warning("Sisa waktu 1 menit", { id: "meowtype-sisa-waktu" });
      }
      if (now >= limitMs) finish();
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, [finish, isRunning, limitMs]);

  // Kursor tetap terlihat saat baris panjang atau teks lebih tinggi dari layar.
  useEffect(() => {
    codeArea.current?.querySelector("[data-cursor]")?.parentElement?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [state.cursor]);

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) {
      // Tempel (paste) diblokir (PRD FR-04 B "Anti-curang"); pintasan lain dibiarkan.
      if (event.key.toLowerCase() === "v") event.preventDefault();
      return;
    }
    if (event.key === "Tab" || event.key === "Escape") return;
    if (event.key === "Backspace") {
      event.preventDefault();
      press(BACKSPACE);
    } else if (event.key === "Enter") {
      event.preventDefault();
      press("\n");
    } else if (isPrintable(event.key)) {
      event.preventDefault();
      press(event.key);
    }
  };

  // Keyboard layar ponsel sering mengirim karakter lewat input, bukan keydown.
  const onInput = (event: React.FormEvent<HTMLTextAreaElement>) => {
    const target = event.currentTarget;
    const native = event.nativeEvent as InputEvent;
    const value = target.value;
    target.value = "";
    if (native.inputType?.startsWith("insertFromPaste") || native.inputType === "insertFromDrop") return;
    for (const char of value) if (char === "\n" || isPrintable(char)) press(char);
  };

  const blockPaste = (event: React.ClipboardEvent | React.DragEvent) => event.preventDefault();

  const stats = statsOf(state, Math.max(elapsed, 1), MEOWTYPE_RULES.maxScore);
  const remaining = Math.max(0, limitMs - elapsed);
  const isFinal = isRunning && remaining <= FINAL_SECONDS_MS;
  const ring = 2 * Math.PI * 44;
  const cursorIndex = layout.typeable[state.cursor];

  const lines: { start: number; end: number }[] = [];
  let lineStart = 0;
  for (let index = 0; index <= game.text.length; index += 1) {
    if (index === game.text.length || game.text[index] === "\n") {
      lines.push({ start: lineStart, end: index });
      lineStart = index + 1;
    }
  }

  const statusOf = (index: number): "indent" | "correct" | "wrong" | "pending" => {
    if (layout.indentation.has(index)) return "indent";
    const position = positionOf.get(index)!;
    if (position >= state.cursor) return "pending";
    return state.current[position] === game.text[index] ? "correct" : "wrong";
  };

  const panel = (
    <aside aria-label="Statistik permainan" className="rounded-2xl border border-border bg-card p-4 lg:order-last">
      <div className="flex items-center gap-4 lg:flex-col">
        <div role="timer" aria-label={`Sisa waktu ${formatClock(remaining, true)} dari ${formatClock(limitMs)}`} className="relative h-24 w-24 shrink-0 lg:h-32 lg:w-32">
          <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-hidden="true">
            <circle cx="50" cy="50" r="44" fill="none" strokeWidth="8" className="stroke-muted" />
            <circle
              cx="50"
              cy="50"
              r="44"
              fill="none"
              strokeWidth="8"
              strokeLinecap="round"
              strokeDasharray={ring}
              strokeDashoffset={ring * (1 - remaining / limitMs)}
              className={isFinal ? "stroke-destructive" : "stroke-primary"}
            />
          </svg>
          <span aria-hidden="true" className="absolute inset-0 flex flex-col items-center justify-center">
            <span className={`text-xl font-bold tabular-nums lg:text-3xl ${isFinal ? "text-destructive" : ""}`}>{formatClock(remaining, true)}</span>
            <span className="text-xs text-muted-foreground">/ {formatClock(limitMs)}</span>
          </span>
        </div>

        <dl className="grid min-w-0 flex-1 grid-cols-2 gap-x-4 gap-y-2 text-sm lg:w-full lg:grid-cols-1">
          <div className="col-span-2 lg:col-span-1">
            <dt className="sr-only">Progres karakter</dt>
            <dd className="font-semibold tabular-nums">
              {state.cursor} / {stats.total} karakter
              <div role="progressbar" aria-label="Progres karakter" aria-valuemin={0} aria-valuemax={stats.total} aria-valuenow={state.cursor} className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-primary" style={{ width: `${(state.cursor / Math.max(stats.total, 1)) * 100}%` }} />
              </div>
            </dd>
          </div>
          {[
            { label: "Akurasi", value: `${stats.accuracy}%`, icon: Crosshair },
            { label: "WPM", value: String(stats.wpm), icon: Gauge },
            { label: "Typo", value: String(stats.typos), icon: XCircle },
          ].map(({ label, value, icon: Icon }) => (
            <div key={label} className="flex items-center justify-between gap-2">
              <dt className="flex items-center gap-1.5 text-muted-foreground">
                <Icon className="h-4 w-4" aria-hidden="true" />
                {label}
              </dt>
              <dd className="font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button variant="outline" onClick={onRestart}>
          <RotateCcw aria-hidden="true" />
          Ulangi
        </Button>
        <Button variant="outline" onClick={onExit}>
          <LogOut aria-hidden="true" />
          Keluar
        </Button>
      </div>
    </aside>
  );

  return (
    <div className="space-y-4">
      <section aria-label="Permainan" className="rounded-2xl border border-border bg-card p-4">
        <p className="flex flex-wrap items-center gap-2">
          <Zap className="h-5 w-5 text-amber-500" aria-hidden="true" />
          <span className="rounded-full bg-primary px-3 py-1 text-sm font-semibold text-primary-foreground">{choiceLabel(game)}</span>
        </p>
        <p className="mt-2 text-sm text-muted-foreground">Ketik kode setepat mungkin sebelum waktu habis.</p>
      </section>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_16rem]">
        {panel}

        <div
          ref={codeArea}
          onClick={() => input.current?.focus()}
          className="relative min-w-0 overflow-x-auto rounded-2xl border border-border bg-card focus-within:ring-2 focus-within:ring-ring"
        >
          <textarea
            ref={input}
            aria-label="Ketik kode di sini"
            aria-describedby="meowtype-petunjuk"
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            onKeyDown={onKeyDown}
            onInput={onInput}
            onPaste={blockPaste}
            onDrop={blockPaste}
            className="absolute inset-0 h-full w-full resize-none cursor-text opacity-0"
          />
          <pre aria-hidden="true" className={`${jetBrainsMono.className} pointer-events-none py-4 text-sm leading-7 sm:text-base`}>
            {lines.map((line, number) => (
              <div key={line.start} className="flex">
                <span className="w-12 shrink-0 select-none pr-4 text-right text-muted-foreground">{number + 1}</span>
                <span className="whitespace-pre pr-4">
                  {Array.from({ length: line.end - line.start + (line.end < game.text.length ? 1 : 0) }, (_, offset) => {
                    const index = line.start + offset;
                    return <CodeChar key={index} char={game.text[index]} status={statusOf(index)} color={colors?.[index]} isCursor={index === cursorIndex} />;
                  })}
                </span>
              </div>
            ))}
          </pre>
        </div>
      </div>

      <p id="meowtype-petunjuk" className="flex items-center gap-2 rounded-2xl border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
        <Info className="h-4 w-4 shrink-0 text-primary-accent" aria-hidden="true" />
        {isRunning ? "Tempel (paste) dinonaktifkan." : "Waktu mulai berjalan saat kamu mengetik karakter pertama. Tempel (paste) dinonaktifkan."}
      </p>
    </div>
  );
}
