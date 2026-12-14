import { Page } from "@playwright/test";

import { expect, newTestContext, test } from "../fixtures/auth";
import { notification } from "../fixtures/notify";
import { MOCK_TOTP_CODE, MockAccount, mockSupabase, signInWithMock, uniqueMockAccount } from "../fixtures/supabaseMock";
import { CourseDetailPage } from "../pages/CourseDetailPage";

// Perubahan Katalog Belajar oleh Admin langsung berlaku di halaman publik (PRD FR-16 G): course
// "Segera hadir" yang dibuka Admin tampil dengan daftar modulnya, lalu ditutup kembali.
//
// Spec ini berjalan di project "alur-konten" setelah semua test lain (playwright.config.ts), karena
// course yang dibuka ikut mengubah katalog, roadmap, dan notifikasi "Course baru tersedia" yang
// diperiksa spec lain.

const ADMIN: MockAccount = uniqueMockAccount({ name: "Admin Katalog", roles: ["student", "admin"], factors: [{ id: "faktor-admin", status: "verified" }] });
const LEARNER: MockAccount = uniqueMockAccount({ name: "Pelajar Katalog" });
const COURSE = { slug: "robot-framework", title: "Robot Framework" };

async function setAvailability(page: Page, label: "Tersedia" | "Segera hadir", reason: string) {
  await page.goto("/admin/katalog");
  await page.getByRole("button", { name: `Ubah ${COURSE.title}`, exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Status katalog").selectOption({ label });
  await dialog.getByLabel("Alasan").fill(reason);
  await dialog.getByRole("button", { name: "Simpan" }).click();
  await expect(notification(page, `Katalog ${COURSE.title} diperbarui.`)).toBeVisible();
}

test.describe("Katalog Belajar: perubahan Admin berlaku di halaman publik", () => {
  test("course Segera hadir dibuka lalu ditutup kembali", async ({ page, browser }) => {
    test.slow();
    await mockSupabase(page, { accounts: [ADMIN] });
    await signInWithMock(page, ADMIN, "/admin");
    await page.goto("/admin/katalog");
    await page.getByLabel("Kode 6 digit").fill(MOCK_TOTP_CODE);
    await page.getByRole("button", { name: "Verifikasi" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Katalog Belajar" })).toBeVisible();
    // Titik awal yang pasti (data katalog di server bertahan antar-run lokal).
    await setAvailability(page, "Segera hadir", "Siapkan status uji");

    // Halaman Belajar dilihat akun pelajar di tab terpisah (Admin berada di mode peran).
    const guest = await (await newTestContext(browser)).newPage();
    await mockSupabase(guest, { accounts: [LEARNER] });
    await signInWithMock(guest, LEARNER, "/");
    const detail = new CourseDetailPage(guest, COURSE.slug);
    await detail.goto();
    await expect(detail.preparingNotice).toBeVisible();

    await setAvailability(page, "Tersedia", "Materi Robot Framework dibuka");

    await detail.goto();
    await expect(detail.title).toHaveText(COURSE.title);
    await expect(detail.preparingNotice).toBeHidden();
    await expect(detail.lessonLinks.first()).toBeAttached();

    // Kartu katalog tidak lagi berlabel Segera hadir.
    await guest.goto(`/learn?q=${encodeURIComponent(COURSE.title)}`);
    const card = guest.getByRole("link", { name: new RegExp(COURSE.title) }).first();
    await expect(card).toBeVisible();
    await expect(card).not.toContainText("Segera hadir");
    await expect(card).toContainText("Gratis");

    await setAvailability(page, "Segera hadir", "Kembalikan status uji");

    await detail.goto();
    await expect(detail.preparingNotice).toBeVisible();
  });
});
