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
  PlayCircle,
  Target,
} from "lucide-react";

import ContentCover from "@/components/common/ContentCover";
import { getCourses } from "@/lib/catalog";
import { useLessonProgress } from "@/lib/lessonProgress";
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
  const { completedSlugs: completedSlugsIn } = useLessonProgress();

  // Status selesai berasal dari riwayat aktivitas dan progres pengguna, sama dengan dashboard dan profil.
  const completedSlugs = completedSlugsIn(course.slug);

  const completedLessons = detail.modules
    .flatMap((module) => module.lessons)
    .filter((lesson) => completedSlugs.has(lesson.slug)).length;

  const totalLessons = detail.modules
    .flatMap((module) => module.lessons).length;

  // Modul yang sedang berjalan terbuka lebih dulu; bila semua tuntas, modul pertama.
  const currentModule =
    detail.modules.find((module) =>
      module.lessons.some((lesson) => !completedSlugs.has(lesson.slug))
    ) ?? detail.modules[0];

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
              {completedLessons} / {totalLessons} materi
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
            Pelajari materi secara bertahap dari fundamental hingga advanced.
          </p>
        </div>

        {detail.modules.map((module, moduleIndex) => {
          const completedInModule = module.lessons.filter((lesson) =>
            completedSlugs.has(lesson.slug)
          ).length;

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
                </p>
              </div>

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
                  <Link
                    key={lesson.id}
                    href={lessonHref}
                  >
                    {content}
                  </Link>
                );
              })}
            </div>
          </details>
          );
        })}
      </section>
    </div>
  );
}
