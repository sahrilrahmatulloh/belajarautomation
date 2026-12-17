import AxeBuilder from "@axe-core/playwright";
import { APIRequestContext, Browser, Page } from "@playwright/test";

import { expect, newTestContext, test } from "../fixtures/auth";
import { notification } from "../fixtures/notify";
import { MOCK_TOTP_CODE, MockAccount, mockSupabase, signInWithMock, SUPABASE_TEST_URL, uniqueMockAccount } from "../fixtures/supabaseMock";
import { MaintenancePageObject } from "../pages/AdminPages";
import { NotificationsPage } from "../pages/NotificationsPage";

// Mode Maintenance akun sungguhan (PRD FR-16 K): jadwal di database, pengumuman otomatis ke semua
// pengguna, dan selama Aktif server menutup seluruh situs dengan kode 503 kecuali untuk Admin.
//
// Status maintenance di server tiruan berlaku untuk seluruh situs, jadi spec ini berjalan di
// project "maintenance" setelah semua test lain, satu per satu (playwright.config.ts).

const ADMIN: MockAccount = uniqueMockAccount({ name: "Admin Maintenance", roles: ["student", "admin"], factors: [{ id: "faktor-admin", status: "verified" }] });

const banner = (page: Page) => page.getByRole("region", { name: "Pemberitahuan maintenance" });
const closedHeading = (page: Page) => page.getByRole("heading", { level: 1, name: "Situs sedang maintenance" });

async function resetMaintenance(request: APIRequestContext) {
  await request.post(`${SUPABASE_TEST_URL}/__test/maintenance-reset`);
}

// Memindahkan waktu mulai jadwal berjalan, pengganti menunggu tahap Persiapan selesai.
async function shiftStart(request: APIRequestContext, startInMs: number) {
  const response = await request.post(`${SUPABASE_TEST_URL}/__test/maintenance-shift`, { data: { startInMs } });
  expect(response.ok()).toBe(true);
}

async function openAdmin(page: Page, scope: string) {
  await mockSupabase(page, { accounts: [ADMIN], announcementScope: scope });
  await signInWithMock(page, ADMIN, "/admin");
  await page.goto("/admin/maintenance");
  await page.getByLabel("Kode 6 digit").fill(MOCK_TOTP_CODE);
  await page.getByRole("button", { name: "Verifikasi" }).click();
  const maintenance = new MaintenancePageObject(page);
  await expect(maintenance.heading).toBeVisible();
  return maintenance;
}

async function openLearner(browser: Browser, scope: string) {
  const page = await (await newTestContext(browser)).newPage();
  const learner = uniqueMockAccount({ name: "Pelajar Maintenance" });
  await mockSupabase(page, { accounts: [learner], announcementScope: scope });
  await signInWithMock(page, learner);
  return page;
}

test.describe("Mode Maintenance akun sungguhan", () => {
  test.beforeEach(async ({ request }) => resetMaintenance(request));
  test.afterAll(async ({ request }) => resetMaintenance(request));

  test("jadwal diumumkan ke pengguna, lalu dibatalkan sebelum Aktif", async ({ page, browser }) => {
    test.slow();
    const scope = crypto.randomUUID();
    const maintenance = await openAdmin(page, scope);
    // Tanpa tombol simulasi: tahap berjalan mengikuti waktu sungguhan.
    await expect(page.getByRole("button", { name: /^Simulasi/ })).toHaveCount(0);

    await maintenance.scheduleEarliest(10, "Perbaikan fitur blog.");
    await expect(notification(page, "Maintenance dijadwalkan. Pengumuman terkirim ke semua pengguna.")).toBeVisible();
    await expect(maintenance.current).toContainText("Tahap: Terjadwal");
    await expect(maintenance.current).toContainText("Perbaikan fitur blog.");
    // Admin hanya melihat banner, tanpa popup.
    await expect(banner(page)).toBeVisible();

    const learner = await openLearner(browser, scope);
    const popup = learner.getByRole("dialog");
    await expect(popup).toContainText("Maintenance terjadwal");
    await popup.getByRole("button", { name: "Mengerti" }).click();
    await expect(banner(learner)).toBeVisible();
    const inbox = new NotificationsPage(learner);
    await inbox.goto();
    await expect(inbox.item("Jadwal maintenance")).toBeVisible();

    // Jadwal yang sudah Persiapan masih bisa dibatalkan.
    await shiftStart(request(page), 3 * 60_000);
    await page.reload();
    await expect(maintenance.current).toContainText("Tahap: Persiapan");
    await page.getByRole("button", { name: "Batalkan Maintenance" }).click();
    await maintenance.confirmWithReason("Batalkan maintenance", "Perbaikan ditunda");
    await expect(notification(page, "Maintenance dibatalkan. Pengumuman pembatalan terkirim ke semua pengguna.")).toBeVisible();
    await expect(maintenance.current).toHaveCount(0);
    await expect(maintenance.history.first()).toContainText("Dibatalkan");

    await inbox.goto();
    await expect(inbox.item("Maintenance dibatalkan")).toBeVisible();
    await expect(banner(learner)).toHaveCount(0);

    await page.goto("/admin/log");
    await expect(page.getByRole("button", { name: /^Lihat rincian Batalkan maintenance/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Lihat rincian Jadwalkan maintenance/ })).toBeVisible();
  });

  test("sejak Persiapan, game MeowType baru tidak dapat dimulai", async ({ page, browser, request }) => {
    const scope = crypto.randomUUID();
    const maintenance = await openAdmin(page, scope);
    await maintenance.scheduleEarliest(10, "Pembaruan MeowType.");
    await expect(maintenance.current).toContainText("Tahap: Terjadwal");

    const learner = await openLearner(browser, scope);
    await learner.goto("/meowtype");
    await learner.getByRole("dialog").getByRole("button", { name: "Mengerti" }).click();
    // Sebelum Persiapan, game masih bisa dimulai.
    await learner.getByRole("main").getByRole("button", { name: "Mulai", exact: true }).click();
    await expect(learner.getByRole("textbox", { name: "Ketik kode di sini" })).toBeVisible();
    await learner.getByRole("button", { name: "Keluar" }).click();

    await shiftStart(request, 3 * 60_000);
    await learner.reload();
    await learner.getByRole("dialog").getByRole("button", { name: "Mengerti" }).click();
    await learner.getByRole("main").getByRole("button", { name: "Mulai", exact: true }).click();
    await expect(notification(learner, "MeowType tidak dapat dimulai karena maintenance akan segera berlangsung.")).toBeVisible();
    await expect(learner.getByRole("textbox", { name: "Ketik kode di sini" })).toHaveCount(0);
  });

  test("selama Aktif server menjawab 503 untuk selain Admin, lalu Admin mengakhirinya", async ({ page, browser, request }) => {
    test.slow();
    const scope = crypto.randomUUID();
    const maintenance = await openAdmin(page, scope);
    const learner = await openLearner(browser, scope);
    const guest = await (await newTestContext(browser)).newPage();

    await maintenance.scheduleEarliest(5, "Migrasi database.");
    await expect(maintenance.current).toContainText("Tahap: Terjadwal");
    await shiftStart(request, -1000);

    // Tamu dan pelajar: semua halaman ditutup server dengan 503 dan perkiraan waktu kembali.
    for (const [who, path] of [[guest, "/"], [guest, "/blog"], [learner, "/learn"]] as const) {
      const response = await who.goto(path);
      expect(response?.status(), path).toBe(503);
      expect(Number(response?.headers()["retry-after"])).toBeGreaterThanOrEqual(60);
      await expect(closedHeading(who)).toBeVisible();
      await expect(who.getByRole("main")).toContainText("Migrasi database.");
    }

    // Halaman login tetap terbuka, tetapi pengguna selain Admin ditolak.
    const login = await guest.goto("/login");
    expect(login?.status()).toBe(200);
    const other = uniqueMockAccount({ name: "Pelajar Lain" });
    await mockSupabase(guest, { accounts: [other] });
    await guest.getByLabel("Email").fill(other.email);
    await guest.getByRole("textbox", { name: "Password" }).fill(other.password);
    await guest.getByRole("button", { name: "Masuk", exact: true }).click();
    await expect(guest.getByRole("alert").filter({ hasText: "sedang dalam maintenance" })).toBeVisible();
    await expect(guest).toHaveURL(/\/login/);

    // Admin tetap bisa membuka situs untuk memeriksa perbaikan.
    const adminHome = await page.goto("/learn");
    expect(adminHome?.status()).toBe(200);
    await maintenance.goto();
    await expect(maintenance.current).toContainText("Tahap: Aktif");
    await expect(page.getByRole("button", { name: "Ubah Jadwal" })).toHaveCount(0);
    await page.getByRole("button", { name: "Akhiri Maintenance" }).click();
    await maintenance.confirmWithReason("Akhiri maintenance", "Migrasi selesai diperiksa");
    await expect(notification(page, "Maintenance diakhiri. Situs kembali terbuka untuk semua pengguna.")).toBeVisible();
    await expect(maintenance.history.first()).toContainText("Selesai");

    const reopened = await learner.goto("/learn");
    expect(reopened?.status()).toBe(200);
    await expect(closedHeading(learner)).toHaveCount(0);
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`halaman Admin dan halaman maintenance tanpa pelanggaran critical dan serious (mode ${colorScheme === "light" ? "terang" : "gelap"})`, async ({ page, browser, request }) => {
      test.slow();
      await page.emulateMedia({ colorScheme });
      const maintenance = await openAdmin(page, crypto.randomUUID());
      const serious = async (target: Page) => {
        const { violations } = await new AxeBuilder({ page: target }).analyze();
        return violations.filter((item) => ["critical", "serious"].includes(item.impact ?? "")).map((item) => item.id);
      };
      await maintenance.scheduleEarliest(5, "Pemeriksaan aksesibilitas.");
      await expect(maintenance.current).toBeVisible();
      expect(await serious(page)).toEqual([]);

      await shiftStart(request, -1000);
      const guest = await (await newTestContext(browser)).newPage();
      await guest.emulateMedia({ colorScheme });
      await guest.goto("/");
      await expect(closedHeading(guest)).toBeVisible();
      expect(await serious(guest)).toEqual([]);
    });
  }
});

// Permintaan API dari konteks halaman Admin (sama dengan fixture request).
function request(page: Page) {
  return page.context().request;
}
