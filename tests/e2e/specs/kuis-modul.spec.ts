import { Page } from "@playwright/test";

import { expect, test } from "../fixtures/auth";
import { moduleOf, unlockModuleQuiz } from "../fixtures/moduleQuiz";
import { CHALLENGE_KEYS } from "../fixtures/testData";
import { ChallengePage, latihanPath } from "../pages/ChallengePage";
import { LessonPage } from "../pages/LessonPage";

// Latihan di dalam modul course (PRD FR-04 A dan FR-05 v2.70), akun demo:
// - halaman course menampilkan lesson, side quest berlabel "Side quest", dan Kuis Modul beserta statusnya;
// - Kuis Modul terbuka setelah seluruh lesson modul selesai;
// - "Berikutnya" pada lesson terakhir modul menuju Kuis Modul;
// - side quest ditawarkan di akhir lesson terkait dan boleh dilewati.

test.use({ role: "user" });

const { quiz, bugHunt } = CHALLENGE_KEYS;
const quizModule = moduleOf(quiz.slug);
const sideQuestModule = moduleOf(bugHunt.slug);
const SIDE_QUEST_TITLE = "Bug Hunt Form Login";

const main = (page: Page) => page.getByRole("main");
const moduleSection = (page: Page, title: string) => main(page).locator("details").filter({ has: page.getByRole("heading", { name: title, exact: true }) });

test.describe("Isi modul di halaman course", () => {
  test("Kuis Modul tampil terkunci di akhir modul sampai semua lesson selesai", async ({ page }) => {
    await page.goto(`/learn/${quiz.courseSlug}`);
    const section = moduleSection(page, quizModule.title);
    await section.locator("summary").click();

    await expect(section.locator("summary")).toContainText("Kuis Modul");
    // Terkunci: bukan tautan, dengan keterangan PRD.
    await expect(section.getByText(`Kuis Modul: ${quiz.title}`)).toBeVisible();
    await expect(section.getByRole("link", { name: new RegExp(`Kuis Modul: ${quiz.title}`) })).toHaveCount(0);
    await expect(section).toContainText("Selesaikan semua lesson di modul ini untuk membuka kuis.");
    await expect(section.getByRole("img", { name: "Terkunci" })).toBeVisible();
  });

  test("Kuis Modul terbuka setelah semua lesson modul selesai", async ({ page }) => {
    await unlockModuleQuiz(page, quiz.slug);
    await page.goto(`/learn/${quiz.courseSlug}`);
    const section = moduleSection(page, quizModule.title);
    // Modul ini belum tentu modul yang sedang berjalan, jadi bisa tertutup.
    const row = section.getByRole("link", { name: new RegExp(`Kuis Modul: ${quiz.title}`), includeHidden: true });
    await expect(row).toHaveAttribute("href", latihanPath(quiz.slug));
    await expect(row).toContainText("lulus minimal 70%");
  });

  test("side quest tampil setelah lesson terkait dengan label Side quest, dan modul tanpa Kuis Modul selesai dari lesson", async ({ page }) => {
    await page.goto(`/learn/${sideQuestModule.courseSlug}`);
    // Riwayat demo menuntaskan seluruh lesson Bug Reporting, yang belum punya Kuis Modul (masa peralihan).
    await expect(main(page)).toContainText("3 / 3 modul selesai");

    // Course tuntas membuka modul pertama, tempat side quest ini berada.
    const section = moduleSection(page, sideQuestModule.title);
    await expect(section).toHaveJSProperty("open", true);
    await expect(section.locator("summary")).toContainText("Modul selesai");
    const quest = section.getByRole("link", { name: new RegExp(SIDE_QUEST_TITLE) });
    await expect(quest).toContainText("Side quest");
    await expect(quest).toHaveAttribute("href", latihanPath(bugHunt.slug));
    // Ditempatkan tepat setelah lesson "Langkah Reproduksi yang Jelas".
    const items = section.locator("a");
    const titles = await items.allTextContents();
    const lessonIndex = titles.findIndex((text) => text.includes("Langkah Reproduksi yang Jelas"));
    expect(titles[lessonIndex + 1]).toContain(SIDE_QUEST_TITLE);
  });
});

test.describe("Navigasi lesson", () => {
  test("Berikutnya pada lesson terakhir modul menuju Kuis Modul yang sudah terbuka", async ({ page }) => {
    await unlockModuleQuiz(page, quiz.slug);
    const last = new LessonPage(page, quiz.courseSlug, quizModule.lessons.at(-1)!);
    await last.goto();

    await expect(last.nextLink).toBeHidden();
    await expect(last.quizButton).toContainText(`Kuis Modul: ${quiz.title}`);
    await last.quizButton.click();

    await expect(page).toHaveURL(latihanPath(quiz.slug));
    await expect(new ChallengePage(page, quiz.slug).quiz).toBeVisible();
  });

  test("side quest ditawarkan di akhir lesson terkait dan bisa dilewati", async ({ page }) => {
    const lesson = new LessonPage(page, sideQuestModule.courseSlug, "langkah-reproduksi-yang-jelas");
    await lesson.goto();

    const offer = lesson.sideQuest(SIDE_QUEST_TITLE);
    await expect(offer).toContainText("Side quest");
    await expect(offer.getByRole("link", { name: "Coba side quest" })).toHaveAttribute("href", latihanPath(bugHunt.slug));

    await offer.getByRole("button", { name: "Lewati" }).click();
    await expect(offer).toBeHidden();
    // Melewati side quest tidak menghalangi navigasi ke lesson berikutnya.
    await expect(lesson.nextLink).toBeVisible();
  });

  test("lesson tanpa side quest tidak menampilkan tawaran", async ({ page }) => {
    const lesson = new LessonPage(page, sideQuestModule.courseSlug, "apa-itu-bug");
    await lesson.goto();
    await expect(lesson.nextLink).toBeVisible();
    await expect(page.getByRole("region", { name: /^Side quest / })).toHaveCount(0);
  });
});

test.describe("Kuis Modul lulus", () => {
  test("menandai modul selesai di halaman course", async ({ page }) => {
    // Kuis Dasar Web & API ada di modul terakhir course-nya, jadi tidak ada tawaran modul berikutnya.
    await unlockModuleQuiz(page, quiz.slug);
    const challenge = new ChallengePage(page, quiz.slug);
    await challenge.goto();
    await challenge.answerQuiz(quiz.answers);
    await challenge.submitAnswerButton.click();
    await expect(challenge.result).toContainText(`Modul ${quizModule.title} selesai.`);
    await expect(challenge.result.getByRole("link", { name: /^Lanjut ke modul/ })).toBeHidden();

    await page.getByRole("link", { name: "Kembali ke course" }).click();
    const section = moduleSection(page, quizModule.title);
    await expect(section.locator("summary")).toContainText("Modul selesai");
  });
});
