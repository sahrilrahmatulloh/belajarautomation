import AxeBuilder from "@axe-core/playwright";
import { Page } from "@playwright/test";

import { expect, test } from "../fixtures/auth";
import { notification } from "../fixtures/notify";
import { MOCK_TOTP_CODE, MockAccount, mockSupabase, signInWithMock, uniqueMockAccount } from "../fixtures/supabaseMock";

// Katalog Belajar akun sungguhan (PRD FR-16 G): status course disimpan di database lewat Server
// Action yang memeriksa sesi Admin dan aturan katalog, lalu tercatat di Log Aktivitas Admin.
// Perubahan di sini tidak terlihat publik (status konten course "Segera hadir"), agar test lain yang
// berjalan bersamaan tidak terpengaruh; alur yang terlihat di halaman Belajar ada di
// catalog-public-flow.spec.ts.

const ADMIN: MockAccount = uniqueMockAccount({ name: "Admin Katalog", roles: ["student", "admin"], factors: [{ id: "faktor-admin", status: "verified" }] });

async function openCatalog(page: Page) {
  await mockSupabase(page, { accounts: [ADMIN] });
  await signInWithMock(page, ADMIN, "/admin");
  await page.goto("/admin/katalog");
  await page.getByLabel("Kode 6 digit").fill(MOCK_TOTP_CODE);
  await page.getByRole("button", { name: "Verifikasi" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Katalog Belajar" })).toBeVisible();
}

async function editCourse(page: Page, title: string, change: { katalog?: string; konten?: string; akses?: string }, reason: string) {
  await page.getByRole("button", { name: `Ubah ${title}`, exact: true }).click();
  const dialog = page.getByRole("dialog");
  if (change.katalog) await dialog.getByLabel("Status katalog").selectOption({ label: change.katalog });
  if (change.konten) await dialog.getByLabel("Status konten").selectOption({ label: change.konten });
  if (change.akses) await dialog.getByLabel("Tingkat akses").selectOption({ label: change.akses });
  await dialog.getByLabel("Alasan").fill(reason);
  await dialog.getByRole("button", { name: "Simpan" }).click();
  return dialog;
}

const row = (page: Page, title: string) => page.getByRole("main").getByRole("row").or(page.getByRole("main").getByRole("listitem")).filter({ hasText: title }).first();

test.describe("Admin: Katalog Belajar akun sungguhan", () => {
  test("mengubah status konten tersimpan di database dan tercatat di log", async ({ page }, testInfo) => {
    // Course berbeda per project agar desktop dan mobile tidak saling menimpa.
    const course = testInfo.project.name.startsWith("mobile") ? "Katalon Studio (Web, API, Mobile)" : "BDD dengan Cucumber";
    await openCatalog(page);
    await expect(page.getByRole("heading", { name: "XP dari materi gratis" })).toBeVisible();
    await expect(row(page, course)).toContainText("Segera hadir");

    // Titik awal yang pasti: konten Draf (data katalog di server bertahan antar-run lokal).
    await editCourse(page, course, { konten: "Draf" }, "Siapkan status uji");
    await expect(notification(page, `Katalog ${course} diperbarui.`)).toBeVisible();
    await expect(row(page, course)).toContainText("Draf");

    const dialog = await editCourse(page, course, { konten: "Siap" }, "Materi sudah ditinjau");
    await expect(notification(page, `Katalog ${course} diperbarui.`)).toBeVisible();
    await expect(dialog).toBeHidden();
    await expect(row(page, course)).toContainText("Siap");

    // Tersimpan di database: tetap setelah halaman dimuat ulang.
    await page.reload();
    await expect(row(page, course)).toContainText("Siap");

    await page.goto("/admin/log?aksi=catalog_course_update");
    await page.getByRole("button", { name: `Lihat rincian Ubah katalog course: ${course}` }).first().click();
    const detail = page.getByRole("dialog");
    await expect(detail).toContainText("Admin Katalog");
    await expect(detail).toContainText("Materi sudah ditinjau");
    await expect(detail).toContainText("Segera hadir · Konten draf · Gratis");
    await expect(detail).toContainText("Segera hadir · Konten siap · Gratis");
    await page.keyboard.press("Escape");

    // Kembalikan seperti semula.
    await page.goto("/admin/katalog");
    await editCourse(page, course, { konten: "Draf" }, "Kembalikan status uji");
    await expect(notification(page, `Katalog ${course} diperbarui.`)).toBeVisible();
    await expect(row(page, course)).toContainText("Draf");
  });

  test("aturan katalog menolak perubahan yang tidak boleh", async ({ page }) => {
    await openCatalog(page);

    // Course fondasi wajib gratis.
    let dialog = await editCourse(page, "QA Fundamental", { akses: "Premium" }, "Uji course fondasi");
    await expect(dialog.getByRole("alert")).toHaveText("Course fondasi wajib gratis.");
    await dialog.getByRole("button", { name: "Batal" }).click();

    // Course tanpa daftar lesson belum bisa dijadikan Tersedia.
    dialog = await editCourse(page, "Test Management dengan Jira & TestRail", { katalog: "Tersedia" }, "Uji course tanpa lesson");
    await expect(dialog.getByRole("alert")).toHaveText("Course belum punya daftar lesson, jadi belum bisa dijadikan Tersedia.");
    await dialog.getByRole("button", { name: "Batal" }).click();

    // XP dari materi gratis tidak boleh turun di bawah batas rank Master. (Course gratis yang sudah
    // dipelajari ditolak database; diuji di tests/db/course-catalog.test.mjs.)
    dialog = await editCourse(page, "Python untuk Tester", { akses: "Premium" }, "Uji XP materi gratis");
    await expect(dialog.getByRole("alert")).toContainText("kurang dari batas rank Master");
    await dialog.getByRole("button", { name: "Batal" }).click();
    await expect(row(page, "Python untuk Tester")).toContainText("Gratis");
  });

  test("roadmap dan latihan bisa dinonaktifkan dengan alasan dan penjelasan efeknya", async ({ page }) => {
    // Mengubah status sungguhan ada di catalog-public-flow.spec.ts (berjalan setelah test lain).
    await openCatalog(page);
    const section = page.getByRole("region", { name: "Roadmap dan Latihan" });
    await expect(section).toContainText("Roadmap nonaktif tampil Segera hadir");
    await expect(row(page, "Kuis Git & GitHub")).toContainText("Aktif");

    await page.getByRole("button", { name: "Nonaktifkan Kuis Git & GitHub", exact: true }).click();
    let dialog = page.getByRole("dialog", { name: "Nonaktifkan Kuis Git & GitHub?" });
    await expect(dialog).toContainText("Latihan disembunyikan dari modul course-nya");
    await expect(dialog.getByRole("button", { name: "Nonaktifkan" })).toBeDisabled();
    await dialog.getByRole("button", { name: "Batal" }).click();

    await page.getByRole("button", { name: "Nonaktifkan Fundamental", exact: true }).click();
    dialog = page.getByRole("dialog", { name: "Nonaktifkan Fundamental?" });
    await expect(dialog).toContainText("Roadmap tampil Segera hadir dan halamannya tidak bisa dibuka.");
    await dialog.getByRole("button", { name: "Batal" }).click();
    await expect(row(page, "Kuis Git & GitHub")).toContainText("Aktif");
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test.describe(`aksesibilitas mode ${colorScheme === "light" ? "terang" : "gelap"}`, () => {
      test.use({ colorScheme });

      test("tanpa pelanggaran critical dan serious", async ({ page }) => {
        await openCatalog(page);
        const { violations } = await new AxeBuilder({ page }).analyze();
        expect(violations.filter((item) => ["critical", "serious"].includes(item.impact ?? "")).map((item) => item.id)).toEqual([]);
      });
    });
  }
});
