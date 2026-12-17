import { Page } from "@playwright/test";

import { expect, newTestContext, test } from "../fixtures/auth";
import { notification } from "../fixtures/notify";
import { MOCK_TOTP_CODE, MockAccount, mockSupabase, signInWithMock, uniqueMockAccount } from "../fixtures/supabaseMock";
import { CourseDetailPage } from "../pages/CourseDetailPage";

// Perubahan Katalog Belajar oleh Admin langsung berlaku di halaman publik (PRD FR-16 G): course
// "Segera hadir" yang dibuka Admin tampil dengan daftar modulnya, lalu ditutup kembali. Roadmap yang
// dinonaktifkan tampil "Segera hadir" dan tidak bisa dibuka; latihan yang dinonaktifkan hilang dari
// Playground dan halamannya tidak bisa dibuka.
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

const ROADMAP = { id: "api-test-engineer", title: "API Test Engineer" };
// Side quest di modul Praktik course Test Design (PRD FR-04 A v2.70).
const CHALLENGE = { slug: "test-case-pencarian-produk", title: "Test Case Pencarian Produk", courseSlug: "test-design" };
const CHALLENGE_PATH = `/learn/${CHALLENGE.courseSlug}/latihan/${CHALLENGE.slug}`;
// Baris side quest di halaman course; modul yang tertutup tetap memuat barisnya.
const sideQuestRow = (page: Page) => page.getByRole("main").locator(`a[href="${CHALLENGE_PATH}"]`);

// Mengubah status roadmap atau latihan dari Katalog Belajar; diabaikan bila statusnya sudah sesuai.
async function setItem(page: Page, title: string, active: boolean, reason: string) {
  await page.goto("/admin/katalog");
  const action = page.getByRole("button", { name: `${active ? "Aktifkan" : "Nonaktifkan"} ${title}`, exact: true });
  const opposite = page.getByRole("button", { name: `${active ? "Nonaktifkan" : "Aktifkan"} ${title}`, exact: true });
  await expect(action.or(opposite)).toBeVisible();
  if (!(await action.isVisible())) return;
  await action.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Alasan").fill(reason);
  await dialog.getByRole("button", { name: active ? "Aktifkan" : "Nonaktifkan" }).click();
  await expect(notification(page, `${title} ${active ? "diaktifkan" : "dinonaktifkan"}.`).last()).toBeVisible();
}

async function openVerifiedCatalog(page: Page) {
  await mockSupabase(page, { accounts: [ADMIN] });
  await signInWithMock(page, ADMIN, "/admin");
  await page.goto("/admin/katalog");
  await page.getByLabel("Kode 6 digit").fill(MOCK_TOTP_CODE);
  await page.getByRole("button", { name: "Verifikasi" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Katalog Belajar" })).toBeVisible();
}

test.describe("Katalog Belajar: perubahan Admin berlaku di halaman publik", () => {
  test("roadmap dan latihan yang dinonaktifkan tidak bisa dibuka, lalu diaktifkan kembali", async ({ page, browser }) => {
    test.slow();
    await openVerifiedCatalog(page);
    // Titik awal yang pasti (data katalog di server bertahan antar-run lokal).
    await setItem(page, ROADMAP.title, true, "Siapkan status uji");
    await setItem(page, CHALLENGE.title, true, "Siapkan status uji");

    // Halaman course dan Roadmap dilihat akun pelajar di tab terpisah.
    const guest = await (await newTestContext(browser)).newPage();
    await mockSupabase(guest, { accounts: [LEARNER] });
    await signInWithMock(guest, LEARNER, "/");
    await guest.goto(`/learn/${CHALLENGE.courseSlug}`);
    await expect(sideQuestRow(guest)).toHaveCount(1);
    await expect(sideQuestRow(guest)).toContainText("Side quest");

    await setItem(page, ROADMAP.title, false, "Jalur API sedang disusun ulang");
    await setItem(page, CHALLENGE.title, false, "Soal sedang diperbaiki");
    const row = page.getByRole("main").getByRole("row").or(page.getByRole("main").getByRole("listitem")).filter({ hasText: CHALLENGE.title }).first();
    await expect(row).toContainText("Nonaktif");

    // Roadmap tampil Segera hadir dan halamannya tidak bisa dibuka.
    await guest.goto("/roadmap");
    await expect(guest.getByRole("article").filter({ hasText: ROADMAP.title })).toContainText("Segera hadir");
    expect((await guest.goto(`/roadmap/${ROADMAP.id}`))?.status()).toBe(404);

    // Latihan hilang dari modul course-nya dan halamannya tidak bisa dibuka.
    await guest.goto(`/learn/${CHALLENGE.courseSlug}`);
    await expect(guest.getByRole("main").getByRole("heading", { name: "Praktik", exact: true })).toBeVisible();
    await expect(sideQuestRow(guest)).toHaveCount(0);
    expect((await guest.goto(CHALLENGE_PATH))?.status()).toBe(404);

    // Tercatat di Log Aktivitas Admin.
    await page.goto("/admin/log?aksi=catalog_item_update");
    await page.getByRole("button", { name: `Lihat rincian Ubah status roadmap atau latihan: ${CHALLENGE.title}` }).first().click();
    const detail = page.getByRole("dialog");
    await expect(detail).toContainText("Soal sedang diperbaiki");
    await expect(detail).toContainText("Aktif");
    await expect(detail).toContainText("Nonaktif");
    await page.keyboard.press("Escape");

    await setItem(page, ROADMAP.title, true, "Kembalikan status uji");
    await setItem(page, CHALLENGE.title, true, "Kembalikan status uji");
    expect((await guest.goto(`/roadmap/${ROADMAP.id}`))?.status()).toBe(200);
    expect((await guest.goto(CHALLENGE_PATH))?.status()).toBe(200);
  });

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
