"use client";

import { useState, useTransition } from "react";

import { revealTestCase, submitTestCaseCheck } from "@/app/learn/[slug]/latihan/[id]/actions";
import PendingSubmitNotice from "@/components/maintenance/PendingSubmitNotice";
import { useProtectedSubmit } from "@/components/maintenance/useProtectedSubmit";
import { useRecordChallengeAttempt } from "@/lib/challengeAttempts";
import { useChallengeDraft } from "@/lib/challengeDrafts";
import { useChallengeTimer } from "@/lib/challengeTimer";
import { ChallengeScore, PublicChallengeDetail, TestCaseReveal } from "@/types/ChallengeDetail";

import ChallengeTimer from "./ChallengeTimer";
import ResultSummary from "./ResultSummary";
import SubmitError from "./SubmitError";

type TestCaseData = Extract<PublicChallengeDetail, { type: "test-case" }>;

const MAX_ANSWER_LENGTH = 5000;
const FORMAT_EXAMPLE = `Judul: ...
Prasyarat: ...
Langkah:
1. ...
2. ...
Hasil yang diharapkan: ...`;

const primaryButton =
  "min-h-11 w-full rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors enabled:hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50";

export default function TestCaseWorkspace({ slug, data, backHref }: { slug: string; data: TestCaseData; backHref: string }) {
  const recordAttempt = useRecordChallengeAttempt();
  const draft = useChallengeDraft(slug, "", () => "jawaban test case tertulis");
  const answer = draft.state;
  const setAnswer = draft.setState;
  const [reveal, setReveal] = useState<TestCaseReveal | null>(null);
  const [checked, setChecked] = useState<string[]>([]);
  const [outcome, setOutcome] = useState<{ result: ChallengeScore; xp: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [isPending, startTransition] = useTransition();

  const run = (task: () => Promise<boolean>) => {
    setFailed(false);
    startTransition(async () => {
      try {
        if (!(await task())) setFailed(true);
      } catch {
        setFailed(true);
      }
    });
  };

  // Waktu hanya untuk menulis jawaban. Saat habis, jawaban yang tertulis langsung dikirim dan
  // penilaian mandiri dengan checklist dikerjakan tanpa batas waktu.
  const timer = useChallengeTimer({
    slug,
    type: "test-case",
    running: !reveal,
    onExpire: () => {
      if (!isPending) submitAnswer(true);
    },
  });

  const submitAnswer = (timedOut = false) =>
    run(async () => {
      const revealed = await revealTestCase(slug, answer, timedOut);
      setReveal(revealed);
      if (revealed) timer.stop();
      return Boolean(revealed);
    });

  const submitCheck = () =>
    run(async () => {
      const result = await submitTestCaseCheck(slug, checked);
      if (!result) return false;
      setOutcome({ result, xp: recordAttempt(slug, "test-case", result) });
      draft.clear();
      return true;
    });

  const protectedSubmitAnswer = useProtectedSubmit(draft, () => submitAnswer());

  const retry = () => {
    draft.clear();
    setReveal(null);
    setChecked([]);
    setOutcome(null);
    timer.restart();
  };

  return (
    <div className="space-y-4">
      {!reveal && <ChallengeTimer remaining={timer.remaining} limitMinutes={timer.limitMinutes} isPaused={timer.isPaused} />}
      {outcome && reveal && (
        <ResultSummary
          backHref={backHref}
          givesXp={false}
          result={outcome.result}
          xp={outcome.xp}
          detail={`${checked.length} dari ${reveal.checklist.length} poin kamu centang. Lulus jika semua poin wajib tercentang.`}
          onRetry={retry}
        />
      )}

      <section aria-label="Kebutuhan fitur" className="rounded-2xl border border-border bg-card p-4 sm:p-5">
        <h2 className="font-semibold">Kebutuhan fitur</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-muted-foreground">
          {data.requirement.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </section>

      {reveal ? (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            <section aria-label="Jawaban kamu" className="min-w-0 rounded-2xl border border-border bg-card p-4 sm:p-5">
              <h2 className="font-semibold">Jawaban kamu</h2>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6">
                {answer.trim() ? answer : <span className="text-muted-foreground">Tidak ada jawaban sampai waktu habis.</span>}
              </p>
            </section>
            <section aria-label="Contoh jawaban" className="min-w-0 rounded-2xl border border-border bg-card p-4 sm:p-5">
              <h2 className="font-semibold">Contoh jawaban</h2>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6">{reveal.sampleAnswer}</p>
            </section>
          </div>

          <section aria-label="Checklist penilaian" className="space-y-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
            <div>
              <h2 className="font-semibold">Checklist penilaian mandiri</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Ini penilaian mandiri: bandingkan jawabanmu dengan contoh, lalu centang poin yang
                benar-benar terpenuhi. Sistem tidak memeriksa isi jawabanmu.
              </p>
            </div>

            <div className="space-y-2">
              {reveal.checklist.map((item) => (
                <label key={item.id} className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border p-3 text-sm">
                  <input
                    type="checkbox"
                    disabled={Boolean(outcome)}
                    checked={checked.includes(item.id)}
                    onChange={() =>
                      setChecked((current) =>
                        current.includes(item.id) ? current.filter((id) => id !== item.id) : [...current, item.id]
                      )
                    }
                    className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
                  />
                  <span className="min-w-0 flex-1">
                    {item.label}{" "}
                    <span className="text-xs font-medium text-muted-foreground">
                      ({item.required ? "wajib" : "opsional"})
                    </span>
                  </span>
                </label>
              ))}
            </div>

            {!outcome && (
              <>
                {failed && <SubmitError />}
                <button type="button" disabled={isPending} onClick={submitCheck} className={primaryButton}>
                  {isPending ? "Mengirim..." : "Selesai menilai"}
                </button>
              </>
            )}
          </section>
        </>
      ) : (
        <section aria-label="Jawaban test case" className="space-y-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
          <div>
            <label htmlFor="test-case-answer" className="font-semibold">
              Tulis test case kamu
            </label>
            <p className="mt-1 text-xs text-muted-foreground">Contoh format:</p>
            <pre tabIndex={0} className="mt-1 overflow-x-auto rounded-xl bg-muted/60 p-3 text-xs leading-5 text-muted-foreground">
              {FORMAT_EXAMPLE}
            </pre>
          </div>

          <textarea
            id="test-case-answer"
            rows={10}
            maxLength={MAX_ANSWER_LENGTH}
            value={answer}
            onChange={(event) => setAnswer(event.target.value)}
            className="w-full rounded-xl border border-input bg-background p-3 text-sm leading-6 outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 dark:bg-input/30"
          />

          {failed && <SubmitError />}
          {draft.isPendingSubmit && <PendingSubmitNotice />}
          <button type="button" disabled={!answer.trim() || isPending || draft.isPendingSubmit} onClick={protectedSubmitAnswer} className={primaryButton}>
            {isPending ? "Mengirim..." : "Kirim jawaban"}
          </button>
        </section>
      )}
    </div>
  );
}
