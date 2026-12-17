"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight, CheckCircle2, RotateCcw, XCircle } from "lucide-react";

import { useAppearance } from "@/lib/useAppearance";
import { ChallengeScore } from "@/types/ChallengeDetail";

// Langkah lanjutan setelah lulus, mis. lesson pertama modul berikutnya.
export interface NextStep {
  href: string;
  label: string;
}

interface ResultSummaryProps {
  result: ChallengeScore;
  // Halaman course tempat latihan berada.
  backHref: string;
  // Hanya ditawarkan bila lulus.
  next?: NextStep | null;
  // Keterangan tambahan, mis. modul selesai setelah Kuis Modul lulus.
  note?: string;
  xp: number;
  // Rincian singkat, mis. "8 dari 10 jawaban benar".
  detail: string;
  onRetry: () => void;
  // Latihan yang dinilai sendiri (Test Case) tidak memberi XP (PRD FR-05).
  givesXp?: boolean;
}

export default function ResultSummary({ result, backHref, next, note, xp, detail, onRetry, givesXp = true }: ResultSummaryProps) {
  const showNext = result.passed && next;
  const { avatar } = useAppearance();
  const Icon = result.passed ? CheckCircle2 : XCircle;

  return (
    <section
      aria-label="Hasil latihan"
      className={`flex flex-wrap items-center gap-4 rounded-2xl border p-4 sm:p-5 ${
        result.passed ? "border-emerald-500/30 bg-emerald-500/10" : "border-amber-500/30 bg-amber-500/10"
      }`}
    >
      <Image src={avatar.image} alt="" width={64} height={64} className="h-16 w-16 shrink-0" />

      <div className="min-w-0 flex-1 basis-48">
        <h2
          className={`flex items-center gap-1.5 text-xl font-bold ${
            result.passed ? "text-emerald-700 dark:text-emerald-300" : "text-amber-800 dark:text-amber-300"
          }`}
        >
          <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
          {result.passed ? "Lulus" : "Belum lulus"}
        </h2>
        <p className="mt-1 text-sm font-semibold">Skor {result.score}%</p>
        <p className="mt-0.5 text-sm text-muted-foreground">{detail}</p>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {!givesXp
            ? "Test Case dinilai sendiri, jadi tidak memberi XP. Hasilnya tetap tercatat sebagai latihan selesai."
            : xp > 0
            ? `Kamu mendapat +${xp} XP.`
            : result.passed
              ? "Tidak ada XP tambahan karena kamu sudah pernah lulus."
              : "XP diberikan saat kamu lulus untuk pertama kalinya."}
        </p>
        {note && <p className="mt-0.5 text-sm font-semibold">{note}</p>}
      </div>

      <div className="flex w-full flex-wrap gap-2 sm:w-auto">
        {showNext && (
          <Link
            href={next.href}
            className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover sm:flex-none"
          >
            {next.label}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        )}
        <button
          type="button"
          onClick={onRetry}
          className={`inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-semibold transition-colors sm:flex-none ${
            showNext ? "border border-border bg-background hover:bg-accent" : "bg-primary text-primary-foreground hover:bg-primary-hover"
          }`}
        >
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          Ulangi latihan
        </button>
        <Link
          href={backHref}
          className="inline-flex min-h-10 flex-1 items-center justify-center rounded-xl border border-border bg-background px-4 text-sm font-medium transition-colors hover:bg-accent sm:flex-none"
        >
          Kembali ke course
        </Link>
      </div>
    </section>
  );
}
