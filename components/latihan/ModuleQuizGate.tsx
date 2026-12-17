"use client";

import Link from "next/link";
import { Lock } from "lucide-react";

import { COURSE_DETAILS } from "@/data/courseDetails";
import { useLessonProgress } from "@/lib/lessonProgress";
import { useIsRealAccount, useRealProgress } from "@/lib/realProgress";
import { useHydrated } from "@/lib/useHydrated";

interface ModuleQuizGateProps {
  courseSlug: string;
  moduleLessons: string[];
  children: React.ReactNode;
}

export const MODULE_QUIZ_LOCKED_MESSAGE = "Selesaikan semua lesson di modul ini untuk membuka kuis.";

// Kuis Modul terbuka setelah seluruh lesson di modulnya selesai (PRD FR-04 A v2.70). Sebelum itu
// kuis tampil terkunci dan waktunya belum berjalan. Untuk akun Supabase, server memeriksa ulang
// saat jawaban dikirim.
export default function ModuleQuizGate({ courseSlug, moduleLessons, children }: ModuleQuizGateProps) {
  const isHydrated = useHydrated();
  const isReal = useIsRealAccount();
  const real = useRealProgress();
  const { completedSlugs } = useLessonProgress();

  if (!isHydrated || (isReal && !real)) {
    return <p className="text-sm text-muted-foreground">Memuat progres modul...</p>;
  }

  const done = completedSlugs(courseSlug);
  const remaining = moduleLessons.filter((slug) => !done.has(slug));
  if (remaining.length === 0) return children;

  const lessons = COURSE_DETAILS.find((item) => item.courseSlug === courseSlug)?.modules.flatMap((module) => module.lessons) ?? [];
  const firstRemaining = lessons.find((lesson) => lesson.slug === remaining[0]);

  return (
    <section aria-label="Kuis Modul terkunci" className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
      <div className="flex items-start gap-3">
        <Lock className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div>
          <h2 className="font-semibold">Kuis Modul masih terkunci</h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">{MODULE_QUIZ_LOCKED_MESSAGE}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {moduleLessons.length - remaining.length} dari {moduleLessons.length} lesson selesai.
          </p>
        </div>
      </div>
      {firstRemaining && (
        <Link
          href={`/learn/${courseSlug}/${firstRemaining.slug}`}
          className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary-hover"
        >
          Lanjutkan lesson
        </Link>
      )}
    </section>
  );
}
