import { Browser } from "@playwright/test";

import { expect, test } from "../fixtures/auth";
import { createChallengeDraftStore, MockAccount, MockChallengeDraftStore, mockSupabase, signInWithMock, uniqueMockAccount } from "../fixtures/supabaseMock";
import { CHALLENGE_KEYS } from "../fixtures/testData";
import { seedModuleLessons } from "../fixtures/moduleQuiz";
import { ChallengePage } from "../pages/ChallengePage";

// Akun sungguhan menyimpan jawaban latihan yang belum dikirim dan waktu mulainya di database
// (PRD 7.5, FR-04), jadi pengerjaan bisa dilanjutkan di perangkat lain dengan sisa waktu yang sama.
// Dua halaman yang memakai store yang sama meniru dua perangkat.

const { quiz } = CHALLENGE_KEYS;

async function openDevice(browser: Browser, baseURL: string | undefined, account: MockAccount, store: MockChallengeDraftStore) {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await mockSupabase(page, { accounts: [account], challengeDraftStore: store });
  await signInWithMock(page, account);
  return page;
}

test.describe("Draf latihan akun sungguhan tersinkron antarperangkat", () => {
  test("jawaban dan sisa waktu dilanjutkan di perangkat lain, lalu terhapus setelah dikirim", async ({ page, browser, baseURL, request }) => {
    const account = uniqueMockAccount();
    await seedModuleLessons(request, account.id, quiz.slug);
    const store = createChallengeDraftStore();
    await mockSupabase(page, { accounts: [account], challengeDraftStore: store });
    await signInWithMock(page, account);

    const first = new ChallengePage(page, quiz.slug);
    await first.goto();
    await expect(first.timer).toBeVisible();
    await first.options.nth(quiz.answers[0]).check();

    const saved = () => store.get(account.id)?.get(quiz.slug);
    await expect.poll(() => saved()?.state ?? null).not.toBeNull();
    expect(saved()?.started_at).toBeTruthy();

    // Pengerjaan dimulai 5 menit lalu di perangkat pertama.
    const row = saved()!;
    row.started_at = new Date(Date.now() - 5 * 60_000).toISOString();

    const otherPage = await openDevice(browser, baseURL, account, store);
    const second = new ChallengePage(otherPage, quiz.slug);
    await second.goto();
    await expect(second.timer).toContainText(/Sisa waktu (10:00|09:5\d)/);
    await expect(second.options.nth(quiz.answers[0])).toBeChecked();

    await second.answerQuiz(quiz.answers);
    await second.submitAnswerButton.click();
    await expect(second.result.getByRole("heading", { name: "Lulus" })).toBeVisible();
    await expect.poll(() => saved()).toBeUndefined();
    await otherPage.context().close();
  });

  test("draf di browser ini dipindahkan ke akun saat masuk", async ({ page, request }) => {
    const account = uniqueMockAccount();
    await seedModuleLessons(request, account.id, quiz.slug);
    const store = createChallengeDraftStore();
    const startedAt = Date.now() - 2 * 60_000;
    await page.addInitScript(
      ({ email, slug, startedAt }) => {
        window.localStorage.setItem("belajarautomation-challenge-timers", JSON.stringify({ [email]: { [slug]: startedAt } }));
      },
      { email: account.email, slug: quiz.slug, startedAt }
    );
    await mockSupabase(page, { accounts: [account], challengeDraftStore: store });
    await signInWithMock(page, account);

    await expect.poll(() => store.get(account.id)?.get(quiz.slug)?.started_at).toBe(new Date(startedAt).toISOString());
    await expect.poll(async () => JSON.parse((await page.evaluate(() => window.localStorage.getItem("belajarautomation-challenge-timers"))) ?? "{}")).toEqual({});
  });
});
