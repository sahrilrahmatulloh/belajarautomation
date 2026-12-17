"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, CheckCircle2, ChevronsDown, ClipboardList, Flag, X } from "lucide-react";

import { completeLessonAction } from "@/app/learn/actions";
import { XP_PER_COURSE_COMPLETION, XP_PER_MODULE } from "@/data/xp";
import { completeLesson, useLessonProgress } from "@/lib/lessonProgress";
import { notify } from "@/lib/notify";
import { refreshRealProgress, useIsRealAccount } from "@/lib/realProgress";
import { useSession } from "@/lib/session";
import { CHALLENGE_TYPES } from "@/components/latihan/challengeTypes";
import { challengeHref } from "@/lib/challengeHref";
import { getCourseModules, getLessonModule } from "@/lib/xpRules";

interface LessonLink {
  slug: string;
  title: string;
}

interface LessonNavigationProps {
  courseSlug: string;
  courseTitle: string;
  lessonSlug: string;
  previous: LessonLink | null;
  next: LessonLink | null;
  // Lesson yang belum ditulis tidak bisa diselesaikan, agar progres dan XP tidak tercatat dari
  // materi yang belum dipelajari.
  hasContent: boolean;
}

const navLinkClassName =
  "flex min-w-0 flex-1 items-center gap-3 rounded-2xl border border-border bg-card p-4 transition-colors hover:bg-accent";

// Navigasi lesson sekaligus penanda selesai (PRD FR-04 A dan FR-05 v2.70): klik "Berikutnya" menandai
// lesson ini selesai, dan lesson terakhir diselesaikan dengan "Selesaikan course". Pada lesson
// terakhir modul yang punya Kuis Modul, "Berikutnya" menuju Kuis Modul. Side quest ditawarkan di akhir
// lesson terkait dan boleh dilewati. Lesson hanya tercatat selesai bila isinya sudah digulir sampai
// akhir; navigasi tetap bisa dipakai kapan saja.
export default function LessonNavigation({ courseSlug, courseTitle, lessonSlug, previous, next, hasContent }: LessonNavigationProps) {
  const session = useSession();
  const router = useRouter();
  const isReal = useIsRealAccount();
  const { isCompleted, completedSlugs, completedModuleKeys, passed } = useLessonProgress();
  const [hasReachedEnd, setHasReachedEnd] = useState(false);
  const [skippedQuests, setSkippedQuests] = useState<string[]>([]);
  const [isPending, startTransition] = useTransition();
  const endMarker = useRef<HTMLDivElement>(null);
  const courseHref = `/learn/${courseSlug}`;

  const canComplete = hasContent && Boolean(session);
  const isDone = canComplete && isCompleted(courseSlug, lessonSlug);
  // XP materi diberikan per modul (PRD FR-05 v2.70): lesson ini menuntaskan modulnya bila semua lesson
  // lain di modul yang sama sudah selesai dan Kuis Modul (bila ada) sudah lulus. Course tuntas bila
  // modul ini adalah modul terakhir yang belum selesai.
  const lessonModule = getLessonModule(courseSlug, lessonSlug);
  const done = completedSlugs(courseSlug);
  const quiz = lessonModule?.quiz;
  const lessonsDoneAfter = Boolean(lessonModule?.lessonSlugs.every((slug) => slug === lessonSlug || done.has(slug)));
  const doneModules = completedModuleKeys(courseSlug);
  const finishesModule = Boolean(lessonModule) && !doneModules.has(lessonModule!.key) && lessonsDoneAfter && (!quiz || passed.has(quiz.slug));
  const finishesCourse = finishesModule && doneModules.size + 1 >= getCourseModules(courseSlug).length;
  const xpOnComplete = (finishesModule ? XP_PER_MODULE : 0) + (finishesCourse ? XP_PER_COURSE_COMPLETION : 0);
  // Lesson terakhir modul menuju Kuis Modul yang belum lulus.
  const quizNext = quiz && lessonModule?.lessonSlugs.at(-1) === lessonSlug && !passed.has(quiz.slug) ? quiz : undefined;
  const sideQuests = (lessonModule?.sideQuests ?? []).filter((quest) => quest.afterLesson === lessonSlug && !skippedQuests.includes(quest.slug));

  // Penanda akhir isi lesson.
  useEffect(() => {
    const marker = endMarker.current;
    if (!marker || hasReachedEnd) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setHasReachedEnd(true);
    });
    observer.observe(marker);
    return () => observer.disconnect();
  }, [hasReachedEnd]);

  const shouldRecord = canComplete && !isDone && hasReachedEnd;

  // Mencatat lesson selesai. Akun demo dicatat di browser; akun sungguhan dicatat server.
  const record = async () => {
    if (!session) return;
    if (!isReal) {
      completeLesson(session.email, courseSlug, lessonSlug);
      notify.success(completionMessage(courseTitle, xpOnComplete, finishesCourse, finishesModule ? lessonModule?.title : undefined));
      return;
    }
    const result = await completeLessonAction(courseSlug, lessonSlug);
    if (!result.ok) {
      notify.error(result.message);
      return;
    }
    await refreshRealProgress();
    notify.success(completionMessage(courseTitle, result.xpAwarded, result.courseBonus, result.moduleBonus ? result.moduleTitle : undefined));
  };

  // "Berikutnya": pindah lesson tanpa menunggu pencatatan selesai.
  const onNext = () => {
    if (shouldRecord) void record();
  };

  // "Selesaikan course" dan menuju Kuis Modul: tunggu pencatatan, lalu pindah halaman, agar Kuis
  // Modul sudah terbuka saat halamannya dimuat.
  const goAfterRecord = (href: string) => {
    if (!shouldRecord) {
      router.push(href);
      return;
    }
    startTransition(async () => {
      await record();
      router.push(href);
    });
  };
  const finish = () => goAfterRecord(courseHref);

  return (
    <div className="space-y-3">
      <div ref={endMarker} aria-hidden="true" className="h-px w-full" />

      {isDone && (
        <div role="status" className="flex items-center gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-sm font-semibold text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
          Lesson selesai.
        </div>
      )}

      {canComplete && !isDone && !hasReachedEnd && (
        <p id="lesson-complete-hint" className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <ChevronsDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          Gulir sampai akhir materi agar lesson ini tercatat selesai.
        </p>
      )}

      {sideQuests.map((quest) => {
        const type = CHALLENGE_TYPES[quest.type];
        const TypeIcon = type.icon;
        return (
          <section key={quest.slug} aria-label={`Side quest ${quest.title}`} className="flex flex-col gap-3 rounded-2xl border border-primary/20 bg-primary/5 p-4 sm:flex-row sm:items-center">
            <TypeIcon className="h-5 w-5 shrink-0 text-primary-accent" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-muted-foreground">Side quest · {type.label} · opsional</p>
              <p className="text-sm font-semibold">{quest.title}</p>
              <p className="mt-0.5 text-sm text-muted-foreground">{quest.description}</p>
            </div>
            <div className="flex shrink-0 gap-2">
              <Link
                href={challengeHref(quest)}
                onClick={onNext}
                className="inline-flex min-h-10 items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary-hover"
              >
                Coba side quest
              </Link>
              <button
                type="button"
                onClick={() => setSkippedQuests((list) => [...list, quest.slug])}
                className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-border bg-background px-3 text-sm font-medium hover:bg-accent"
              >
                <X className="h-4 w-4" aria-hidden="true" />
                Lewati
              </button>
            </div>
          </section>
        );
      })}

      <nav aria-label="Navigasi lesson" className="flex flex-col gap-3 sm:flex-row">
        {previous && (
          <Link href={`${courseHref}/${previous.slug}`} className={navLinkClassName}>
            <ArrowLeft className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0">
              <span className="block text-xs text-muted-foreground">Sebelumnya</span>
              <span className="block text-sm font-semibold">{previous.title}</span>
            </span>
          </Link>
        )}

        {quizNext ? (
          <button
            type="button"
            onClick={() => goAfterRecord(challengeHref(quizNext))}
            disabled={isPending}
            className={`${navLinkClassName} justify-end text-right disabled:cursor-not-allowed disabled:opacity-60`}
          >
            <span className="min-w-0">
              <span className="block text-xs text-muted-foreground">{isPending ? "Menyimpan..." : "Berikutnya"}</span>
              <span className="block text-sm font-semibold">Kuis Modul: {quizNext.title}</span>
            </span>
            <ClipboardList className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          </button>
        ) : next ? (
          <Link href={`${courseHref}/${next.slug}`} onClick={onNext} className={`${navLinkClassName} justify-end text-right`}>
            <span className="min-w-0">
              <span className="block text-xs text-muted-foreground">
                {canComplete && !isDone && xpOnComplete > 0 ? `Berikutnya (+${xpOnComplete} XP, modul selesai)` : "Berikutnya"}
              </span>
              <span className="block text-sm font-semibold">{next.title}</span>
            </span>
            <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          </Link>
        ) : canComplete && !isDone ? (
          <button
            type="button"
            onClick={finish}
            disabled={isPending}
            className="flex min-w-0 flex-1 items-center justify-end gap-3 rounded-2xl bg-primary p-4 text-right text-primary-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
          >
            <span className="min-w-0">
              <span className="block text-xs">
                {finishesCourse
                  ? `+${xpOnComplete} XP termasuk bonus course`
                  : finishesModule
                    ? `+${xpOnComplete} XP, modul selesai`
                    : "Tandai lesson selesai"}
              </span>
              <span className="block text-sm font-semibold">
                {isPending ? "Menyimpan..." : finishesCourse ? "Selesaikan course" : "Selesai, lihat semua materi"}
              </span>
            </span>
            <Flag className="h-4 w-4 shrink-0" aria-hidden="true" />
          </button>
        ) : (
          <Link href={courseHref} className={`${navLinkClassName} justify-end text-right`}>
            <span className="text-sm font-semibold">Lihat semua materi</span>
            <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          </Link>
        )}
      </nav>
    </div>
  );
}

// Pesan setelah lesson tercatat selesai. XP hanya disebut bila modul atau course tuntas.
function completionMessage(courseTitle: string, xp: number, courseDone: boolean, moduleTitle?: string) {
  if (courseDone) return `Course ${courseTitle} tuntas! +${xp} XP termasuk bonus course.`;
  if (moduleTitle && xp > 0) return `Modul ${moduleTitle} selesai, +${xp} XP.`;
  return "Lesson selesai.";
}
