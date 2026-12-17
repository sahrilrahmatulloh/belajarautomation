import AxeBuilder from "@axe-core/playwright";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { expect, test } from "../fixtures/auth";
import { DATABASE_LESSON, LESSON_CONTENT, UNWRITTEN_LESSON } from "../fixtures/testData";
import { CourseDetailPage } from "../pages/CourseDetailPage";
import { DashboardPage } from "../pages/DashboardPage";
import { LessonPage } from "../pages/LessonPage";

const { courseSlug, courseTitle, lessonSlug, lessonTitle, nextLessonSlug, moduleTitle, totalLessons } = LESSON_CONTENT;

test.describe("Lesson yang sudah punya isi", () => {
  test.use({ role: "user" });

  let lesson: LessonPage;

  test.beforeEach(async ({ page }) => {
    lesson = new LessonPage(page, courseSlug, lessonSlug);
    await lesson.goto();
    await expect(lesson.title).toHaveText(lessonTitle);
  });

  test("menampilkan isi dengan komponen artikel, sumber, dan penulis", async ({ page }) => {
    const main = page.getByRole("main");

    await expect(lesson.writingNotice).toBeHidden();
    await expect(main.getByRole("heading", { level: 2, name: "Apa itu client dan server?" })).toBeVisible();
    await expect(main.getByRole("group", { name: "Kode ts" })).toBeVisible();
    await expect(main.getByRole("button", { name: "Salin" })).toBeVisible();
    await expect(main.getByText("Tips", { exact: true })).toBeVisible();
    await expect(main.getByText("Peringatan", { exact: true })).toBeVisible();
    await expect(main.getByRole("table")).toBeVisible();
    await expect(main.getByRole("img", { name: "Sampul course Dasar Web dan API" })).toBeVisible();
    await expect(main.getByRole("region", { name: "Sumber" }).getByRole("link")).toHaveCount(1);
    await expect(main.getByText("Oleh Tim BelajarAutomation")).toBeVisible();
    await expect(main.getByText("Draf", { exact: true })).toBeVisible();
  });

  test("lesson yang belum menuntaskan modul tidak menjanjikan XP, dan tercatat setelah digulir sampai akhir", async ({ page }) => {
    await expect(page.getByRole("button", { name: /^Tandai selesai/ })).toHaveCount(0);
    await expect(lesson.completeHint).toBeVisible();
    // XP materi diberikan per modul (PRD FR-05 v2.47).
    await expect(lesson.nextLink).toContainText("Berikutnya");
    await expect(lesson.nextLink).not.toContainText("XP");

    await lesson.scrollToEnd();

    await expect(lesson.completeHint).toBeHidden();
  });

  test("klik Berikutnya menandai selesai dan bertahan setelah dimuat ulang", async ({ page }) => {
    await lesson.completeAndNext();
    await expect(page).toHaveURL(`/learn/${courseSlug}/${nextLessonSlug}`);
    await expect(page.getByText("Lesson selesai.", { exact: true }).first()).toBeVisible();

    await lesson.goto();
    await expect(lesson.completedStatus).toContainText("Lesson selesai.");
    await expect(lesson.nextLink).not.toContainText("XP");
    await expect(lesson.completeHint).toBeHidden();

    const course = new CourseDetailPage(page, courseSlug);
    await course.goto();
    await expect(course.progressText).toHaveText(`1 / ${totalLessons} materi`);
    await expect(course.completedMark(lessonTitle)).toBeAttached();
  });

  test("XP +10 baru diberikan saat seluruh lesson modul selesai, hanya sekali, dan tampil di dashboard", async ({ page }) => {
    const dashboard = new DashboardPage(page);
    await dashboard.goto();
    const xp = dashboard.statValue("Total XP");
    await expect(xp).not.toBeEmpty();
    const before = (await xp.innerText()).trim();
    const expected = (Number(before.replace(/\D/g, "")) + 10).toLocaleString("id-ID");

    // Modul "Cara Kerja Web": client-server, apa-itu-http, http-method, status-code.
    await lesson.goto();
    await lesson.completeAndNext();
    await expect(page).toHaveURL(`/learn/${courseSlug}/${nextLessonSlug}`);
    await dashboard.goto();
    await expect(xp).toHaveText(before);

    for (const slug of [nextLessonSlug, "http-method"]) {
      const current = new LessonPage(page, courseSlug, slug);
      await current.goto();
      await current.completeAndNext();
    }
    const lastInModule = new LessonPage(page, courseSlug, "status-code");
    await lastInModule.goto();
    await expect(lastInModule.nextLink).toContainText("Berikutnya (+10 XP, modul selesai)");
    await lastInModule.completeAndNext();
    await expect(page.getByText(`Modul ${moduleTitle} selesai, +10 XP.`)).toBeVisible();

    await dashboard.goto();
    await expect(xp).toHaveText(expected);
    await expect(dashboard.continueLearning).toContainText(courseTitle);

    // Klik Berikutnya lagi pada lesson yang sudah selesai tidak menambah XP.
    await lastInModule.goto();
    await expect(lastInModule.completedStatus).toBeVisible();
    await expect(lastInModule.nextLink).not.toContainText("XP");
    await lastInModule.nextLink.click();
    await dashboard.goto();
    await expect(xp).toHaveText(expected);
  });

  test("lesson selesai ikut terhitung di statistik dashboard", async ({ page }) => {
    // Ringkasan profil tidak lagi memuat kartu statistik (PRD FR-13 v2.46).
    const dashboard = new DashboardPage(page);
    await dashboard.goto();
    const lessons = dashboard.statValue("Materi Selesai");
    await expect(lessons).toBeVisible();
    const before = Number((await lessons.innerText()).replace(/\D/g, ""));

    await lesson.goto();
    await lesson.completeAndNext();
    await expect(page).toHaveURL(`/learn/${courseSlug}/${nextLessonSlug}`);
    await dashboard.goto();

    await expect(lessons).toContainText(String(before + 1));
    await expect(dashboard.continueLearning).toContainText(courseTitle);
  });

  test("lesson yang belum ditulis tidak memberi XP", async ({ page }) => {
    await new LessonPage(page, UNWRITTEN_LESSON.courseSlug, UNWRITTEN_LESSON.lessonSlug).goto();

    await expect(lesson.writingNotice).toBeVisible();
    await expect(lesson.completeHint).toBeHidden();
    await expect(lesson.nextLink).not.toContainText("XP");
  });

  test("lesson terbuka dari daftar modul", async ({ page }) => {
    const course = new CourseDetailPage(page, courseSlug);
    await course.goto();
    await expect(course.moduleLessons(moduleTitle).first()).toBeVisible();

    await course.moduleLessons(moduleTitle).first().click();

    await expect(page).toHaveURL(`/learn/${courseSlug}/${lessonSlug}`);
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test.describe(`aksesibilitas mode ${colorScheme === "light" ? "terang" : "gelap"}`, () => {
      test.use({ colorScheme });

      test("tanpa pelanggaran critical dan serious", async ({ page }) => {
        await lesson.scrollToEnd();

        const { violations } = await new AxeBuilder({ page }).analyze();

        expect(violations.filter((item) => ["critical", "serious"].includes(item.impact ?? "")).map((item) => item.id)).toEqual([]);
      });
    });
  }
});

// Isi lesson dibaca dari database (tabel lesson_contents, PRD 6.3); file repo hanya cadangan
// selama masa peralihan.
test.describe("Lesson dari database", () => {
  test.use({ role: "user" });

  test("isi, penulis, dan sumber dari database tampil walau lesson tidak punya file", async ({ page }) => {
    const lesson = new LessonPage(page, DATABASE_LESSON.courseSlug, DATABASE_LESSON.lessonSlug);
    await lesson.goto();
    const main = page.getByRole("main");

    await expect(lesson.writingNotice).toBeHidden();
    await expect(main.getByRole("heading", { level: 2, name: DATABASE_LESSON.heading })).toBeVisible();
    await expect(main.getByText("Lesson ini dibaca dari tabel lesson_contents")).toBeVisible();
    await expect(main.getByText(`Oleh ${DATABASE_LESSON.author}`)).toBeVisible();
    await expect(main.getByRole("region", { name: "Sumber" }).getByRole("link", { name: /Dokumentasi Playwright/ })).toBeVisible();
  });
});

test.describe("Lesson bagi tamu", () => {
  test("tamu diarahkan ke halaman login", async ({ page }) => {
    await new LessonPage(page, courseSlug, lessonSlug).goto();

    await expect(page).toHaveURL("/login");
  });
});

test.describe("npm run check:lessons", () => {
  const VALID = "---\nstatus: draft\n---\n\nIsi lesson.\n";
  let dir: string;

  const write = (course: string, lesson: string, content: string) => {
    mkdirSync(path.join(dir, course), { recursive: true });
    writeFileSync(path.join(dir, course, `${lesson}.mdx`), content);
  };
  const run = () => spawnSync(process.execPath, ["scripts/check-lessons.mjs", dir], { encoding: "utf8" });

  test.beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "lesson-"));
  });

  test.afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test("lesson valid lulus", () => {
    write(courseSlug, lessonSlug, VALID);

    expect(run().status).toBe(0);
  });

  for (const { name, course, lesson, content, message } of [
    { name: "course tidak dikenal", course: "tidak-ada", lesson: lessonSlug, content: VALID, message: "course tidak ada" },
    { name: "lesson tidak dikenal", course: courseSlug, lesson: "tidak-ada", content: VALID, message: 'lesson "tidak-ada" tidak ada' },
    { name: "status tidak valid", course: courseSlug, lesson: lessonSlug, content: "---\nstatus: siap\n---\n\nIsi.\n", message: '"status" harus' },
    { name: "isi kosong", course: courseSlug, lesson: lessonSlug, content: "---\nstatus: draft\n---\n", message: "isi lesson kosong" },
    { name: "sumber tidak valid", course: courseSlug, lesson: lessonSlug, content: "---\nstatus: draft\nsources:\n  - title: x\n    url: bukan-link\n---\n\nIsi.\n", message: '"sources"' },
    {
      name: "lebih dari 3 video",
      course: courseSlug,
      lesson: lessonSlug,
      content: `---\nstatus: draft\n---\n\n${'<VideoYouTube id="abcdefghij1" judul="x" channel="y" durasi="1:00" />\n\n'.repeat(4)}`,
      message: "maksimal 3 video per lesson",
    },
  ]) {
    test(`menolak ${name}`, () => {
      write(course, lesson, content);

      const result = run();

      expect(result.status).toBe(1);
      expect(result.stderr).toContain(message);
    });
  }
});
