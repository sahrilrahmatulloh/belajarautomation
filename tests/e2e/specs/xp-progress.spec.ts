import AxeBuilder from "@axe-core/playwright";
import { Page } from "@playwright/test";

import { waitForEntranceAnimations } from "../fixtures/animations";
import { expect, test } from "../fixtures/auth";
import { MockAccount, SUPABASE_TEST_URL, mockSupabase, signInWithMock, uniqueMockAccount } from "../fixtures/supabaseMock";
import { CHALLENGE_KEYS, DASAR_WEB_API, LESSON_CONTENT, QA_FUNDAMENTAL } from "../fixtures/testData";
import { seedModuleLessons } from "../fixtures/moduleQuiz";
import { ChallengePage, latihanPath } from "../pages/ChallengePage";
import { DashboardPage } from "../pages/DashboardPage";
import { LessonPage } from "../pages/LessonPage";
import { NotificationsPage } from "../pages/NotificationsPage";
import { ProfilePage } from "../pages/ProfilePage";

// Perhitungan XP, materi selesai, challenge selesai, dan rank untuk akun Supabase (PRD FR-05).
// XP dicatat server Next.js ke Supabase tiruan (tests/e2e/mock-supabase-server.mjs); setiap test
// memakai akun dengan id unik agar progresnya tidak bercampur.

const { courseSlug, lessonSlug } = LESSON_CONTENT;
const { quiz, testCase } = CHALLENGE_KEYS;

function statValue(dashboard: DashboardPage, label: string) {
  return dashboard.stats.getByRole("heading", { level: 3, name: label }).locator("xpath=following-sibling::p");
}

// Membuka lesson dan menunggu progres akun termuat, agar perubahan XP sesudahnya terbaca.
async function openLesson(page: Page, course: string = courseSlug, slug: string = lessonSlug) {
  const lesson = new LessonPage(page, course, slug);
  const progressLoaded = page.waitForResponse((response) => response.url().endsWith("/rest/v1/rpc/get_my_progress"));
  await lesson.goto();
  await progressLoaded;
  return lesson;
}

// Klik Berikutnya dan tunggu Server Action pencatat lesson selesai, agar pindah halaman
// sesudahnya tidak memotong penyimpanan.
async function completeAndNext(page: Page, lesson: LessonPage) {
  const saved = page.waitForResponse((response) => response.request().method() === "POST" && Boolean(response.request().headers()["next-action"]));
  await lesson.completeAndNext();
  await saved;
}

// Menyelesaikan sisa lesson modul pertama Dasar Web & API setelah lesson pertamanya; lesson
// terakhir modul menampilkan XP modul di tombol Berikutnya.
async function completeModuleOne(page: Page) {
  for (const slug of [LESSON_CONTENT.nextLessonSlug, "http-method"]) {
    const lesson = await openLesson(page, courseSlug, slug);
    await completeAndNext(page, lesson);
  }
  const last = await openLesson(page, courseSlug, "status-code");
  await expect(last.nextLink).toContainText("Berikutnya (+10 XP, modul selesai)");
  await completeAndNext(page, last);
  return last;
}

async function signIn(page: Page, account: MockAccount) {
  await mockSupabase(page, { accounts: [account] });
  await signInWithMock(page, account);
}

// Mengerjakan Kuis Modul sampai lulus. navigate false: halaman kuis sudah terbuka.
async function passQuiz(page: Page, slug: string = quiz.slug, answers: readonly number[] = quiz.answers, navigate = true) {
  const challenge = new ChallengePage(page, slug);
  if (navigate) await challenge.goto();
  await challenge.answerQuiz(answers);
  await challenge.submitAnswerButton.click();
  await expect(challenge.result.getByRole("heading", { name: "Lulus" })).toBeVisible();
  return challenge;
}

test.describe("XP akun Supabase", () => {
  test("lesson selesai menambah materi selesai tanpa XP; modul selesai memberi +10 XP sekali", async ({ page }) => {
    await signIn(page, uniqueMockAccount());
    const dashboard = new DashboardPage(page);
    await expect(statValue(dashboard, "Total XP")).toHaveText("0");
    await expect(statValue(dashboard, "Materi Selesai")).toHaveText("0");

    const lesson = await openLesson(page);
    await expect(lesson.completeHint).toBeVisible();
    await expect(lesson.nextLink).not.toContainText("XP");
    await completeAndNext(page, lesson);
    await expect(page).toHaveURL(`/learn/${courseSlug}/${LESSON_CONTENT.nextLessonSlug}`);
    await expect(page.getByText("Lesson selesai.", { exact: true }).first()).toBeVisible();

    await dashboard.goto();
    await expect(statValue(dashboard, "Total XP")).toHaveText("0");
    await expect(statValue(dashboard, "Materi Selesai")).toHaveText("1");

    // Lesson terakhir modul "Cara Kerja Web" memberi XP modul (PRD FR-05 v2.47).
    const lastInModule = await completeModuleOne(page);
    await expect(page.getByText(`Modul ${LESSON_CONTENT.moduleTitle} selesai, +10 XP.`)).toBeVisible();

    await dashboard.goto();
    await expect(statValue(dashboard, "Total XP")).toHaveText("10");
    await expect(statValue(dashboard, "Materi Selesai")).toHaveText("4");

    // Lesson yang sudah selesai tidak memberi XP lagi.
    await lastInModule.goto();
    await expect(lastInModule.completedStatus).toBeVisible();
    await expect(lastInModule.nextLink).not.toContainText("XP");
  });

  test("Kuis Modul terkunci sampai lesson modul selesai, lalu lulus memberi +30 XP dan menuntaskan modul (+10 XP) sekali", async ({ page, request }) => {
    const account = uniqueMockAccount();
    await signIn(page, account);

    const locked = new ChallengePage(page, quiz.slug);
    await locked.goto();
    await expect(locked.lockedQuiz).toBeVisible();

    await seedModuleLessons(request, account.id, quiz.slug);
    const challenge = await passQuiz(page);
    await expect(challenge.result).toContainText("+40 XP");
    await expect(challenge.result).toContainText("selesai.");

    await challenge.goto();
    await challenge.answerQuiz(quiz.answers);
    await challenge.submitAnswerButton.click();
    await expect(challenge.result).toContainText("Tidak ada XP tambahan");

    const dashboard = new DashboardPage(page);
    await dashboard.goto();
    await expect(statValue(dashboard, "Total XP")).toHaveText("40");
    await expect(statValue(dashboard, "Challenge Selesai")).toHaveText("1");

    // Halaman course: Kuis Modul lulus dan modulnya selesai.
    await page.goto(`/learn/${quiz.courseSlug}`);
    // Modul yang selesai tertutup; yang terbuka adalah modul berikutnya yang belum selesai.
    await expect(page.getByRole("main").getByRole("link", { name: new RegExp(`Kuis Modul: ${quiz.title}`), includeHidden: true })).toContainText("Lulus");
    await expect(page.getByRole("main").getByText("Modul selesai", { exact: true })).toHaveCount(1);
  });

  test("Test Case lulus tidak memberi XP tetapi tercatat sebagai challenge selesai", async ({ page }) => {
    await signIn(page, uniqueMockAccount());
    const challenge = new ChallengePage(page, testCase.slug);
    await challenge.goto();
    await challenge.answerInput.fill("Judul: Login berhasil\nLangkah: isi email dan password");
    await challenge.submitAnswerButton.click();
    for (const label of testCase.required) await challenge.checklistItem(label).check();
    await challenge.finishCheckButton.click();

    await expect(challenge.result.getByRole("heading", { name: "Lulus" })).toBeVisible();
    await expect(challenge.result).toContainText("Test Case dinilai sendiri, jadi tidak memberi XP.");

    const dashboard = new DashboardPage(page);
    await dashboard.goto();
    await expect(statValue(dashboard, "Total XP")).toHaveText("0");
    await expect(statValue(dashboard, "Challenge Selesai")).toHaveText("1");
  });

  test("naik rank menampilkan perayaan dan menambah notifikasi", async ({ page, request }) => {
    const account = uniqueMockAccount();
    // 290 XP: lulus Kuis Modul (+30, dan +10 modul selesai) mencapai Apprentice (300 XP).
    await request.post(`${SUPABASE_TEST_URL}/__test/seed`, { data: { user: account.id, totalXp: 290 } });
    await seedModuleLessons(request, account.id, quiz.slug);
    await signIn(page, account);

    // Popup perayaan langsung menutupi hasil kuis, jadi yang ditunggu adalah popup-nya.
    const challenge = new ChallengePage(page, quiz.slug);
    await challenge.goto();
    await challenge.answerQuiz(quiz.answers);
    await challenge.submitAnswerButton.click();

    const celebration = page.getByRole("dialog", { name: /^Selamat!/ });
    await expect(celebration).toBeVisible();
    await expect(celebration).toContainText("Apprentice");

    await waitForEntranceAnimations(page);
    const { violations } = await new AxeBuilder({ page }).include("[role=dialog]").analyze();
    expect(violations.filter((item) => ["critical", "serious"].includes(item.impact ?? "")).map((item) => item.id)).toEqual([]);

    await celebration.getByRole("button", { name: "Lanjut belajar" }).click();
    await expect(celebration).toBeHidden();

    const notifications = new NotificationsPage(page);
    await notifications.goto();
    await expect(notifications.item("Naik rank ke Apprentice")).toBeVisible();
  });

  test("QA Fundamental: 4 modul memberi 40 XP, lalu lesson terakhir menuju Kuis Modul yang menuntaskan modul 5 dan course", async ({ page }) => {
    test.slow();
    await signIn(page, uniqueMockAccount());

    const lessons = QA_FUNDAMENTAL.lessons;
    for (const slug of lessons.slice(0, -1)) {
      const lesson = await openLesson(page, QA_FUNDAMENTAL.courseSlug, slug);
      await expect(lesson.writingNotice).toBeHidden();
      await completeAndNext(page, lesson);
    }

    // Lesson terakhir modul 5 punya Kuis Modul: "Berikutnya" menuju kuis, belum memberi XP modul
    // (PRD FR-04 A dan FR-05 v2.70).
    const last = await openLesson(page, QA_FUNDAMENTAL.courseSlug, lessons.at(-1)!);
    await expect(last.nextLink).toBeHidden();
    await expect(last.finishButton).toBeHidden();
    await expect(last.quizButton).toContainText("Kuis Modul: Kuis QA Fundamental");
    await expect(last.quizButton).not.toContainText("XP");
    await last.scrollToEnd();
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.filter((item) => ["critical", "serious"].includes(item.impact ?? "")).map((item) => item.id)).toEqual([]);
    await last.quizButton.click();
    await expect(page).toHaveURL(latihanPath(quiz.alreadyPassed.slug));

    // Kuis Modul lulus: +30 kuis, +10 modul 5, dan +50 bonus course.
    const challenge = await passQuiz(page, quiz.alreadyPassed.slug, quiz.alreadyPassed.answers, false);
    await expect(challenge.result).toContainText("+90 XP");
    await expect(challenge.result).toContainText("Course QA Fundamental tuntas!");
    await expect(page.getByText("Course QA Fundamental tuntas!", { exact: true })).toBeVisible();

    const dashboard = new DashboardPage(page);
    await dashboard.goto();
    await expect(statValue(dashboard, "Total XP")).toHaveText("130");
    await expect(statValue(dashboard, "Materi Selesai")).toHaveText("16");
    await expect(statValue(dashboard, "Challenge Selesai")).toHaveText("1");
  });

  test("Ringkasan profil memakai riwayat XP dari database: Aktivitas Terbaru dan Progres XP", async ({ page }) => {
    await signIn(page, uniqueMockAccount());
    const lesson = await openLesson(page);
    await completeAndNext(page, lesson);

    const profile = new ProfilePage(page);
    await profile.goto();

    // Lesson selesai tampil di riwayat tanpa XP (PRD FR-05 v2.47).
    await expect(profile.recentActivity.getByRole("listitem")).toHaveCount(1);
    await expect(profile.recentActivity).toContainText(LESSON_CONTENT.lessonTitle);
    await expect(profile.recentActivity).toContainText(LESSON_CONTENT.courseTitle);
    await expect(profile.recentActivity).not.toContainText("XP");

    await completeModuleOne(page);
    await profile.goto();

    // Modul selesai tampil paling atas dengan XP-nya.
    await expect(profile.recentActivity.getByRole("listitem")).toHaveCount(3);
    await expect(profile.recentActivity.getByRole("listitem").first()).toContainText(LESSON_CONTENT.moduleTitle);
    await expect(profile.recentActivity.getByRole("listitem").first()).toContainText("+10 XP");
    await expect(profile.xpProgress).toContainText(/naik dari 0 menjadi 10 dalam 30 hari terakhir/);
  });

  test("XP MeowType menambah total XP dan tampil di riwayat, tanpa menambah materi atau challenge selesai", async ({ page, request }) => {
    const account = uniqueMockAccount();
    await signIn(page, account);
    // Sesi MeowType dicatat fungsi database finish_typing_session dengan sumber meowtype (PRD FR-04 B).
    await request.post(`${SUPABASE_TEST_URL}/__test/xp-transaction`, { data: { user: account.id, type: "meowtype", source: "sesi/uji", xp: 8 } });

    const dashboard = new DashboardPage(page);
    await dashboard.goto();
    await expect(statValue(dashboard, "Total XP")).toHaveText("8");
    await expect(statValue(dashboard, "Materi Selesai")).toHaveText("0");
    await expect(statValue(dashboard, "Challenge Selesai")).toHaveText("0");

    const profile = new ProfilePage(page);
    await profile.goto();
    const row = profile.recentActivity.getByRole("listitem");
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("Game MeowType");
    await expect(row).toContainText("MeowType");
    await expect(row).toContainText("+8 XP");
    await expect(profile.xpProgress).toContainText(/naik dari 0 menjadi 8 dalam 30 hari terakhir/);
  });

  test("Dasar Web & API: 2 modul memberi 20 XP, lalu Kuis Modul menuntaskan modul 3 dan course", async ({ page }) => {
    test.slow();
    await signIn(page, uniqueMockAccount());

    const lessons = DASAR_WEB_API.lessons;
    for (const slug of lessons.slice(0, -1)) {
      const lesson = await openLesson(page, DASAR_WEB_API.courseSlug, slug);
      await expect(lesson.writingNotice).toBeHidden();
      await completeAndNext(page, lesson);
    }
    const last = await openLesson(page, DASAR_WEB_API.courseSlug, lessons.at(-1)!);
    await last.completeAndOpenQuiz();
    await expect(page).toHaveURL(latihanPath(quiz.slug));

    const challenge = await passQuiz(page, quiz.slug, quiz.answers, false);
    await expect(challenge.result).toContainText("+90 XP");
    await expect(challenge.result).toContainText("Course Dasar Web & API untuk QA tuntas!");
    // Modul terakhir: tidak ada tawaran modul berikutnya.
    await expect(challenge.result.getByRole("link", { name: /^Lanjut ke modul/ })).toBeHidden();

    const dashboard = new DashboardPage(page);
    await dashboard.goto();
    await expect(statValue(dashboard, "Total XP")).toHaveText("110");
    await expect(statValue(dashboard, "Materi Selesai")).toHaveText("8");
  });
});
