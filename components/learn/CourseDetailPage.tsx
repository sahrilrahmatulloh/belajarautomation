"use client";

import Link from "next/link";

import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Code2,
  Crown,
  ListChecks,
  Lock,
  PlayCircle,
  Target,
} from "lucide-react";

import ContentCover from "@/components/common/ContentCover";
import { CHALLENGE_TYPES } from "@/components/latihan/challengeTypes";
import { MODULE_QUIZ_LOCKED_MESSAGE } from "@/components/latihan/ModuleQuizGate";
import { getCourses } from "@/lib/catalog";
import { challengeHref } from "@/lib/challengeHref";
import { useLessonProgress } from "@/lib/lessonProgress";
import { getCourseModules, moduleLessonsDone } from "@/lib/xpRules";
import { Challenge } from "@/types/Challenge";
import { AvailableCourse } from "@/types/Course";
import { CourseDetail } from "@/types/CourseDetail";

interface CourseDetailPageProps {
  // Slug, bukan objek course: ikonnya tidak bisa dioper dari Server Component.
  courseSlug: string;
  detail: CourseDetail;
}

export default function CourseDetailPage({
  courseSlug,
  detail,
}: CourseDetailPageProps) {
  const course = getCourses().find((item) => item.slug === courseSlug) as AvailableCourse;
  const Icon = course.icon;
  const { completedSlugs: completedSlugsIn, completedModuleKeys, passed } = useLessonProgress();

  // Status selesai berasal dari riwayat aktivitas dan progres pengguna, sama dengan dashboard dan profil.
  const completedSlugs = completedSlugsIn(course.slug);
  // Isi modul: lesson, side quest, dan Kuis Modul yang aktif (PRD FR-04 A v2.70).
  const modules = getCourseModules(course.slug);
  const doneModules = completedModuleKeys(course.slug);

  const completedLessons = detail.modules
    .flatMap((module) => module.lessons)
    .filter((lesson) => completedSlugs.has(lesson.slug)).length;

  const totalLessons = detail.modules
    .flatMap((module) => module.lessons).length;

  // Modul yang sedang berjalan terbuka lebih dulu; bila semua tuntas, modul pertama.
  const currentModule =
    detail.modules.find((module) => !doneModules.has(modules.find((item) => item.id === module.id)?.key ?? "")) ?? detail.modules[0];

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <Link
        href="/learn"
        className="inline-flex items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        Kembali ke Belajar
      </Link>

      {/* Course Header */}
      <section className="rounded-3xl border border-border bg-card p-6 sm:p-8">
        <div className="relative mb-6 aspect-video w-full overflow-hidden rounded-2xl bg-muted md:mb-8 md:aspect-[2/1]">
          <ContentCover
            src={course.cover}
            title={course.title}
            category={course.category}
            kind="course"
            alt={`Sampul course ${course.title}`}
            sizes="(min-width: 1280px) 1100px, (min-width: 1024px) 70vw, 100vw"
            priority
          />
        </div>

        <div className="flex flex-col gap-6 md:flex-row md:items-start md:justify-between">
          <div className="flex gap-5">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground">
              <Icon className="h-7 w-7" />
            </div>

            <div>
              <p className="text-sm font-medium text-muted-foreground">
                {course.category}
              </p>

              <h1 className="mt-1 text-3xl font-bold tracking-tight">
                {course.title}
              </h1>

              <p className="mt-3 max-w-2xl leading-7 text-muted-foreground">
                {detail.overview}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <span className="w-fit rounded-full bg-muted px-3 py-1.5 text-xs font-medium">
              {course.level}
            </span>

            <span className="flex w-fit items-center gap-1.5 rounded-full bg-muted px-3 py-1.5 text-xs font-medium">
              <Clock3 className="h-3.5 w-3.5" />
              {course.estimatedDuration}
            </span>

            {course.languages.length > 0 && (
              <span className="flex w-fit items-center gap-1.5 rounded-full bg-muted px-3 py-1.5 text-xs font-medium">
                <Code2 className="h-3.5 w-3.5" />
                {course.languages.join(", ")}
              </span>
            )}

            {course.access === "premium" && (
              <span className="flex w-fit items-center gap-1.5 rounded-full bg-amber-400/15 px-3 py-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
                <Crown className="h-3.5 w-3.5" aria-hidden="true" />
                Premium
              </span>
            )}
          </div>
        </div>

        {/* Course premium: pengguna Basic tetap melihat detail dan daftar modul (PRD FR-02).
            Hak akses sebenarnya wajib diverifikasi backend. */}
        {course.access === "premium" && (
          <div className="mt-6 flex flex-col gap-3 rounded-2xl border border-amber-400/40 bg-amber-400/10 p-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm">
              <span className="font-semibold">Course premium.</span>{" "}
              <span className="text-muted-foreground">
                Tersedia untuk pengguna Pro dan Premium. Kamu tetap bisa melihat daftar modul dan cuplikannya.
              </span>
            </p>
            <Link
              href="/membership"
              className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary-hover"
            >
              Lihat Membership
            </Link>
          </div>
        )}

        <div className="mt-8">
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium">
              Progres Course
            </span>

            <span className="text-muted-foreground">
              <span>{completedLessons} / {totalLessons} materi</span> · <span>{doneModules.size} / {modules.length} modul selesai</span>
            </span>
          </div>

          <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-primary"
              style={{
                width: `${
                  totalLessons > 0
                    ? (completedLessons / totalLessons) * 100
                    : 0
                }%`,
              }}
            />
          </div>
        </div>
      </section>

      {/* Objectives & Prerequisites */}
      <section className="grid gap-4 md:grid-cols-2">
        <div className="rounded-3xl border border-border bg-card p-6">
          <h2 className="flex items-center gap-2 font-semibold">
            <Target className="h-5 w-5 text-primary-accent" />
            Tujuan Pembelajaran
          </h2>

          <ul className="mt-4 space-y-3">
            {detail.objectives.map((objective) => (
              <li
                key={objective}
                className="flex items-start gap-3 text-sm leading-6 text-muted-foreground"
              >
                <CheckCircle2 className="mt-1 h-4 w-4 shrink-0 text-primary-accent" />
                {objective}
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-3xl border border-border bg-card p-6">
          <h2 className="flex items-center gap-2 font-semibold">
            <ListChecks className="h-5 w-5 text-primary-accent" />
            Prasyarat
          </h2>

          <ul className="mt-4 space-y-3">
            {detail.prerequisites.map((prerequisite) => (
              <li
                key={prerequisite}
                className="flex items-start gap-3 text-sm leading-6 text-muted-foreground"
              >
                <span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-muted-foreground" />
                {prerequisite}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Modules */}
      <section className="space-y-5">
        <div>
          <h2 className="text-2xl font-bold">
            Isi Course
          </h2>

          <p className="mt-1 text-muted-foreground">
            Pelajari materi secara bertahap dari fundamental hingga advanced. Modul selesai setelah semua
            lesson-nya selesai dan Kuis Modul lulus; side quest boleh dikerjakan kapan saja.
          </p>
        </div>

        {detail.modules.map((module, moduleIndex) => {
          const completedInModule = module.lessons.filter((lesson) =>
            completedSlugs.has(lesson.slug)
          ).length;
          const items = modules.find((item) => item.id === module.id);
          const isModuleDone = Boolean(items && doneModules.has(items.key));
          const sideQuestsAfter = (lessonSlug: string) => items?.sideQuests.filter((quest) => quest.afterLesson === lessonSlug) ?? [];
          const looseSideQuests = items?.sideQuests.filter((quest) => !module.lessons.some((lesson) => lesson.slug === quest.afterLesson)) ?? [];

          return (
          <details
            key={module.id}
            open={module.id === currentModule?.id}
            className="group overflow-hidden rounded-3xl border border-border bg-card"
          >
            <summary className="flex cursor-pointer list-none items-center gap-3 p-5 transition-colors hover:bg-accent group-open:border-b group-open:border-border [&::-webkit-details-marker]:hidden">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-muted text-sm font-bold">
                {moduleIndex + 1}
              </div>

              <div className="min-w-0 flex-1">
                <h3 className="font-semibold">
                  {module.title}
                </h3>

                <p className="mt-1 text-xs text-muted-foreground">
                  {module.lessons.length} materi
                  {completedInModule > 0 && ` · ${completedInModule} selesai`}
                  {items?.quiz && " · Kuis Modul"}
                  {items && items.sideQuests.length > 0 && ` · ${items.sideQuests.length} side quest`}
                </p>
              </div>

              {isModuleDone && (
                <span className="flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Modul selesai
                </span>
              )}

              <ChevronDown
                className="h-5 w-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>

            <div className="divide-y divide-border">
              {module.lessons.map((lesson) => {
                const lessonHref =
                  `/learn/${course.slug}/${lesson.slug}`;

                const content = (
                  <div className="flex items-center gap-4 px-5 py-4 transition-colors hover:bg-accent">
                    <div className="shrink-0">
                      {completedSlugs.has(lesson.slug) ? (
                        <CheckCircle2 role="img" aria-label="Selesai" className="h-5 w-5 text-primary-accent" />
                      ) : (
                        <PlayCircle className="h-5 w-5 text-muted-foreground" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">
                        {lesson.title}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Clock3 className="h-3.5 w-3.5" />
                      {lesson.duration}
                    </div>
                  </div>
                );

                return (
                  <div key={lesson.id} className="divide-y divide-border">
                    <Link href={lessonHref} className="block">
                      {content}
                    </Link>
                    {sideQuestsAfter(lesson.slug).map((quest) => (
                      <SideQuestRow key={quest.slug} quest={quest} passed={passed.has(quest.slug)} />
                    ))}
                  </div>
                );
              })}
              {looseSideQuests.map((quest) => (
                <SideQuestRow key={quest.slug} quest={quest} passed={passed.has(quest.slug)} />
              ))}
              {items?.quiz && (
                <ModuleQuizRow
                  quiz={items.quiz}
                  passed={passed.has(items.quiz.slug)}
                  isOpen={moduleLessonsDone(items, completedSlugs)}
                />
              )}
            </div>
          </details>
          );
        })}
      </section>
    </div>
  );
}

function SideQuestRow({ quest, passed }: { quest: Challenge; passed: boolean }) {
  const type = CHALLENGE_TYPES[quest.type];
  const TypeIcon = type.icon;
  return (
    <Link href={challengeHref(quest)} className="flex items-center gap-4 py-4 pl-10 pr-5 transition-colors hover:bg-accent">
      <div className="shrink-0">
        {passed ? (
          <CheckCircle2 role="img" aria-label="Lulus" className="h-5 w-5 text-primary-accent" />
        ) : (
          <TypeIcon className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{quest.title}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{type.label} · opsional</p>
      </div>
      <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-xs font-medium">Side quest</span>
    </Link>
  );
}

// Kuis Modul selalu di akhir modul dan terbuka setelah seluruh lesson modul selesai (PRD FR-04 A).
function ModuleQuizRow({ quiz, passed, isOpen }: { quiz: Challenge; passed: boolean; isOpen: boolean }) {
  const Icon = CHALLENGE_TYPES.quiz.icon;
  const body = (
    <>
      <div className="shrink-0">
        {passed ? (
          <CheckCircle2 role="img" aria-label="Lulus" className="h-5 w-5 text-primary-accent" />
        ) : isOpen ? (
          <Icon className="h-5 w-5 text-primary-accent" aria-hidden="true" />
        ) : (
          <Lock role="img" aria-label="Terkunci" className="h-5 w-5 text-muted-foreground" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">Kuis Modul: {quiz.title}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {passed ? "Lulus" : isOpen ? `${quiz.questionCount ?? ""} soal · lulus minimal 70%` : MODULE_QUIZ_LOCKED_MESSAGE}
        </p>
      </div>
    </>
  );

  if (!isOpen && !passed) {
    return <div className="flex items-center gap-4 bg-muted/30 px-5 py-4">{body}</div>;
  }
  return (
    <Link href={challengeHref(quiz)} className="flex items-center gap-4 bg-primary/5 px-5 py-4 transition-colors hover:bg-accent">
      {body}
    </Link>
  );
}
