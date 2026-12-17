"use client";

import { useState, useTransition } from "react";
import { ArrowLeft, ArrowRight, Check, X } from "lucide-react";

import { submitQuiz } from "@/app/learn/[slug]/latihan/[id]/actions";
import PendingSubmitNotice from "@/components/maintenance/PendingSubmitNotice";
import { useProtectedSubmit } from "@/components/maintenance/useProtectedSubmit";
import { Progress } from "@/components/ui/progress";
import { XP_PER_COURSE_COMPLETION, XP_PER_MODULE } from "@/data/xp";
import { getCourses } from "@/lib/catalog";
import { useRecordChallengeAttempt } from "@/lib/challengeAttempts";
import { useChallengeDraft } from "@/lib/challengeDrafts";
import { useChallengeTimer } from "@/lib/challengeTimer";
import { useLessonProgress } from "@/lib/lessonProgress";
import { notify } from "@/lib/notify";
import { useIsRealAccount } from "@/lib/realProgress";
import { getChallengeModule, getCourseModules } from "@/lib/xpRules";
import { Challenge } from "@/types/Challenge";
import { PublicChallengeDetail, QuizResult } from "@/types/ChallengeDetail";

import ChallengeTimer from "./ChallengeTimer";
import ResultSummary, { NextStep } from "./ResultSummary";
import SubmitError from "./SubmitError";

type QuizData = Extract<PublicChallengeDetail, { type: "quiz" }>;

function QuizReview({ result }: { result: QuizResult }) {
  return (
    <ol aria-label="Pembahasan" className="space-y-3">
      {result.review.map((item, index) => {
        const isCorrect = item.userIndex === item.correctIndex;
        const isAnswered = item.userIndex !== null;

        return (
          <li key={item.question} className="rounded-2xl border border-border bg-card p-4 sm:p-5">
            <p className="text-xs font-medium text-muted-foreground">Soal {index + 1}</p>
            <h3 className="mt-1 font-semibold leading-snug">{item.question}</h3>

            <dl className="mt-3 space-y-2 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Jawaban kamu</dt>
                <dd
                  className={`flex items-start gap-1.5 font-medium ${
                    isCorrect ? "text-emerald-700 dark:text-emerald-300" : "text-destructive"
                  }`}
                >
                  {isCorrect ? (
                    <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <X className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  )}
                  {isAnswered ? item.options[item.userIndex!] : "Tidak dijawab"}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Jawaban benar</dt>
                <dd className="font-medium">{item.options[item.correctIndex]}</dd>
              </div>
            </dl>

            <p className="mt-3 rounded-xl bg-muted/60 p-3 text-sm leading-6 text-muted-foreground">
              {item.explanation}
            </p>
          </li>
        );
      })}
    </ol>
  );
}

interface QuizWorkspaceProps {
  challenge: Challenge;
  data: QuizData;
  backHref: string;
  next: NextStep | null;
}

// Modul yang dituntaskan kelulusan Kuis Modul ini (PRD FR-05 v2.70).
interface ModuleDone {
  xp: number;
  courseDone: boolean;
}

export default function QuizWorkspace({ challenge, data, backHref, next }: QuizWorkspaceProps) {
  const { slug, courseSlug } = challenge;
  const recordAttempt = useRecordChallengeAttempt();
  const isReal = useIsRealAccount();
  const { completedModuleKeys } = useLessonProgress();
  const lessonModule = getChallengeModule(challenge);
  const courseTitle = getCourses().find((item) => item.slug === courseSlug)?.title ?? "";
  const { questions } = data;
  // Jawaban dan posisi soal tersimpan setiap kali berubah, agar bisa dilanjutkan (PRD FR-16 K).
  const draft = useChallengeDraft(
    slug,
    { current: 0, answers: questions.map((): number | null => null) },
    (state) => `${state.answers.filter((answer) => answer !== null).length} dari ${questions.length} soal terjawab`
  );
  const { current, answers } = draft.state;
  const setCurrent = (change: (value: number) => number) => draft.setState((state) => ({ ...state, current: change(state.current) }));
  const [outcome, setOutcome] = useState<{ result: QuizResult; xp: number; timedOut: boolean; moduleDone: ModuleDone | null } | null>(null);
  const [failed, setFailed] = useState(false);
  const [isPending, startTransition] = useTransition();

  const answeredCount = answers.filter((answer) => answer !== null).length;
  const allAnswered = answeredCount === questions.length;
  const question = questions[current];

  // Waktu habis: jawaban yang sudah diisi langsung dikirim, soal kosong dihitung salah.
  const timer = useChallengeTimer({
    slug,
    type: "quiz",
    running: !outcome,
    onExpire: () => {
      if (!isPending) submit(true);
    },
  });

  const submit = (timedOut = false) => {
    setFailed(false);
    startTransition(async () => {
      try {
        // Akun demo: modul dihitung selesai di browser dengan aturan yang sama dengan server.
        const doneBefore = completedModuleKeys(courseSlug);
        const result = await submitQuiz(slug, answers);
        if (!result) return setFailed(true);
        const xp = recordAttempt(slug, "quiz", result);
        let moduleDone: ModuleDone | null = null;
        if (isReal) {
          if (result.module?.moduleBonus) moduleDone = { xp: XP_PER_MODULE, courseDone: result.module.courseBonus };
        } else if (result.passed && lessonModule && !doneBefore.has(lessonModule.key)) {
          const courseDone = doneBefore.size + 1 >= getCourseModules(courseSlug).length;
          moduleDone = { xp: XP_PER_MODULE + (courseDone ? XP_PER_COURSE_COMPLETION : 0), courseDone };
        }
        if (moduleDone && lessonModule) {
          notify.success(moduleDone.courseDone ? `Course ${courseTitle} tuntas!` : `Modul ${lessonModule.title} selesai, +${XP_PER_MODULE} XP.`);
        }
        // XP server untuk akun Supabase sudah termasuk XP modul dan bonus course.
        setOutcome({ result, xp: isReal ? xp : xp + (moduleDone?.xp ?? 0), timedOut, moduleDone });
        draft.clear();
        timer.stop();
      } catch {
        setFailed(true);
      }
    });
  };

  const protectedSubmit = useProtectedSubmit(draft, () => submit());

  const retry = () => {
    setOutcome(null);
    draft.clear();
    timer.restart();
  };

  if (outcome) {
    return (
      <div className="space-y-4">
        <ResultSummary
          backHref={backHref}
          next={outcome.moduleDone?.courseDone ? null : next}
          note={
            outcome.moduleDone
              ? outcome.moduleDone.courseDone
                ? `Course ${courseTitle} tuntas! Seluruh modul sudah selesai.`
                : `Modul ${lessonModule?.title ?? ""} selesai.`
              : undefined
          }
          result={outcome.result}
          xp={outcome.xp}
          detail={`${outcome.timedOut ? "Waktu habis, jawaban dikirim otomatis. " : ""}${outcome.result.correctCount} dari ${questions.length} jawaban benar. Lulus minimal ${outcome.result.passingScore}%.`}
          onRetry={retry}
        />
        <QuizReview result={outcome.result} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <ChallengeTimer remaining={timer.remaining} limitMinutes={timer.limitMinutes} isPaused={timer.isPaused} />
      <section aria-label="Pengerjaan kuis" className="space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-6">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <p className="font-semibold">
              Soal {current + 1} dari {questions.length}
            </p>
            <p className="text-muted-foreground">
              {answeredCount} dari {questions.length} terjawab
            </p>
          </div>
          <Progress
            value={(answeredCount / questions.length) * 100}
            aria-label="Progres kuis"
            className="mt-2"
          />
        </div>

        <fieldset key={current} className="space-y-2">
          <legend className="mb-3 font-semibold leading-snug">{question.question}</legend>
          {question.options.map((option, index) => (
            <label
              key={option}
              className="flex cursor-pointer items-start gap-3 rounded-xl border border-border p-3 text-sm transition-colors hover:bg-accent has-[:checked]:border-primary has-[:checked]:bg-primary/5"
            >
              <input
                type="radio"
                name="jawaban"
                checked={answers[current] === index}
                onChange={() =>
                  draft.setState((state) => ({ ...state, answers: state.answers.map((answer, position) => (position === state.current ? index : answer)) }))
                }
                className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
              />
              {option}
            </label>
          ))}
        </fieldset>

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={current === 0}
            onClick={() => setCurrent((value) => value - 1)}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border px-3 text-sm font-medium transition-colors enabled:hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Sebelumnya
          </button>
          <button
            type="button"
            disabled={current === questions.length - 1}
            onClick={() => setCurrent((value) => value + 1)}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border px-3 text-sm font-medium transition-colors enabled:hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50"
          >
            Berikutnya
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="border-t border-border pt-4">
          {failed && <SubmitError />}
          {draft.isPendingSubmit && <PendingSubmitNotice />}
          <button
            type="button"
            disabled={!allAnswered || isPending || draft.isPendingSubmit}
            onClick={protectedSubmit}
            className="min-h-11 w-full rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors enabled:hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isPending ? "Mengirim..." : "Kirim jawaban"}
          </button>
          {!allAnswered && (
            <p className="mt-2 text-center text-xs text-muted-foreground">
              Jawab semua soal untuk mengirim. Jawaban masih bisa diubah sebelum dikirim.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
