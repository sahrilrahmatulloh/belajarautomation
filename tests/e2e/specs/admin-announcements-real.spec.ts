import AxeBuilder from "@axe-core/playwright";
import { Page } from "@playwright/test";

import { waitForEntranceAnimations } from "../fixtures/animations";
import { expect, newTestContext, test } from "../fixtures/auth";
import { notification } from "../fixtures/notify";
import { MOCK_TOTP_CODE, MockAccount, MockPublicUser, mockSupabase, signInWithMock, uniqueMockAccount } from "../fixtures/supabaseMock";
import { AnnouncementsPageObject } from "../pages/AdminPages";
import { NotificationsPage } from "../pages/NotificationsPage";

// Pengumuman akun sungguhan (PRD FR-16 H): Admin membuat draf, mengirim, menjadwalkan, dan
// membatalkan jadwal; pengumuman terkirim sampai ke pengguna sesuai target dan tercatat di log.

const SARI: MockPublicUser = { id: "00000000-0000-4000-8000-0000000000d1", username: "sari_qa", name: "Sari Wulandari" };
const BUDI: MockPublicUser = { id: "00000000-0000-4000-8000-0000000000d2", username: "budi_test", name: "Budi Santoso" };

const newAdmin = () => uniqueMockAccount({ name: "Admin Pengumuman", roles: ["student", "admin"], factors: [{ id: "faktor-admin", status: "verified" }] });

async function openAnnouncements(page: Page, admin: MockAccount, scope?: string) {
  await mockSupabase(page, { accounts: [admin], others: [SARI, BUDI], announcementScope: scope });
  await signInWithMock(page, admin, "/admin");
  await page.goto("/admin/pengumuman");
  await page.getByLabel("Kode 6 digit").fill(MOCK_TOTP_CODE);
  await page.getByRole("button", { name: "Verifikasi" }).click();
  const announcements = new AnnouncementsPageObject(page);
  await expect(announcements.heading).toBeVisible();
  await expect(page.getByText("Belum ada pengumuman.").or(announcements.history.first())).toBeVisible();
  return announcements;
}

async function sendNow(announcements: AnnouncementsPageObject) {
  await announcements.sendNow.click();
  await announcements.dialog.getByRole("button", { name: "Kirim", exact: true }).click();
  await expect(notification(announcements.page, "Pengumuman terkirim.").last()).toBeVisible();
}

// Nilai input datetime-local (dibaca sebagai WIB) untuk besok pada jam yang sama.
const tomorrowWib = () => new Date(Date.now() + 24 * 3600_000 + 7 * 3600_000).toISOString().slice(0, 16);

test.describe("Admin: Pengumuman akun sungguhan", () => {
  test("pratinjau, perkiraan penerima, dan validasi sebelum dikirim", async ({ page }) => {
    const announcements = await openAnnouncements(page, newAdmin());
    await expect(page.getByText("Belum ada pengumuman.")).toBeVisible();
    // Tanpa tombol simulasi: jadwal terkirim otomatis saat waktunya tiba.
    await expect(announcements.process).toHaveCount(0);

    await expect(page.getByText("Sekitar 3 akun aktif sesuai target.")).toBeVisible();
    await announcements.targetRole("Admin");
    await expect(page.getByText("Sekitar 1 akun aktif sesuai target.")).toBeVisible();
    await announcements.target.selectOption({ label: "Semua pengguna" });

    await announcements.fill("Maintenance malam ini", "Situs tidak tersedia pukul 22.00.");
    await announcements.group.selectOption({ label: "Akun dan sistem" });
    await expect(announcements.preview).toContainText("Maintenance malam ini");
    await expect(announcements.preview).toContainText("Situs tidak tersedia pukul 22.00.");
    await expect(announcements.preview).toContainText("Akun dan sistem · Semua pengguna · Dibuka di modal");

    await announcements.href.fill("https://contoh.com");
    await announcements.sendNow.click();
    await expect(page.getByRole("alert").filter({ hasText: "harus halaman internal" })).toBeVisible();
    await expect(announcements.dialog).toHaveCount(0);

    await announcements.href.fill("");
    await announcements.body.fill("");
    await announcements.sendNow.click();
    await expect(page.getByRole("alert").filter({ hasText: "Isi pengumuman wajib diisi." })).toBeVisible();
    await expect(page.getByText("Belum ada pengumuman.")).toBeVisible();
  });

  test("pengumuman terkirim sampai ke pengguna sesuai target dan tercatat di log", async ({ page, browser }) => {
    test.slow();
    const scope = crypto.randomUUID();
    const admin = newAdmin();
    const announcements = await openAnnouncements(page, admin, scope);

    const title = "Kebijakan privasi diperbarui";
    await announcements.fill(title, "Kami memperbarui kebijakan privasi. Baca ringkasannya di sini.");
    await announcements.group.selectOption({ label: "Akun dan sistem" });
    await sendNow(announcements);
    await expect(announcements.row(title)).toContainText("Terkirim");
    await expect(announcements.row(title)).toContainText("Admin Pengumuman");

    // Pengumuman khusus Creator tidak sampai ke pelajar.
    await announcements.fill("Panduan Creator baru", "Panduan menulis artikel diperbarui.");
    await announcements.href.fill("/creator");
    await announcements.targetRole("Creator");
    await sendNow(announcements);

    const learnerPage = await (await newTestContext(browser)).newPage();
    const learner = uniqueMockAccount({ name: "Pelajar Pengumuman" });
    await mockSupabase(learnerPage, { accounts: [learner], announcementScope: scope });
    await signInWithMock(learnerPage, learner);
    const inbox = new NotificationsPage(learnerPage);
    await inbox.goto();
    await expect(inbox.item(title)).toBeVisible();
    await expect(inbox.item("Panduan Creator baru")).toHaveCount(0);

    // Tanpa tautan tujuan, pengumuman dibuka di modal berisi teks lengkap.
    await inbox.item(title).click();
    await expect(inbox.announcement.getByRole("heading", { name: title })).toBeVisible();
    await expect(inbox.announcement).toContainText("Baca ringkasannya di sini.");
    await expect(learnerPage).toHaveURL("/notifications");
    await inbox.announcement.getByRole("button", { name: "Mengerti" }).click();
    await expect(inbox.announcement).toBeHidden();

    await page.goto("/admin/log");
    const details = page.getByRole("button", { name: `Lihat rincian Kirim pengumuman: ${title}` });
    await expect(page.getByRole("button", { name: "Lihat rincian Kirim pengumuman: Panduan Creator baru" })).toBeVisible();
    await details.click();
    await expect(page.getByRole("dialog")).toContainText("Semua pengguna");
  });

  test("draf diubah lalu dikirim, dan jadwal dibatalkan sebelum terkirim", async ({ page }) => {
    const announcements = await openAnnouncements(page, newAdmin());

    await announcements.fill("Draf Webinar", "");
    await announcements.saveDraft.click();
    await expect(notification(page, "Draf tersimpan.")).toBeVisible();
    await expect(announcements.row("Draf Webinar")).toContainText("Draf");

    await announcements.row("Draf Webinar").getByRole("button", { name: "Ubah Draf Webinar" }).click();
    await expect(page.getByRole("heading", { name: "Ubah Draf" })).toBeVisible();
    await expect(announcements.title).toHaveValue("Draf Webinar");
    await announcements.body.fill("Webinar Playwright Sabtu ini.");
    await announcements.href.fill("/learn");
    await sendNow(announcements);
    await expect(announcements.row("Draf Webinar")).toContainText("Terkirim");
    await expect(announcements.row("Draf Webinar").getByRole("button", { name: "Ubah Draf Webinar" })).toHaveCount(0);

    await announcements.fill("Jadwal Rilis Course", "Course baru rilis besok.");
    await announcements.schedule.check();
    await page.getByRole("button", { name: "Jadwalkan Pengumuman" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Waktu kirim wajib diisi." })).toBeVisible();
    await page.getByLabel("Waktu kirim (WIB)").fill(tomorrowWib());
    await page.getByRole("button", { name: "Jadwalkan Pengumuman" }).click();
    await expect(notification(page, "Pengumuman dijadwalkan.")).toBeVisible();
    await expect(announcements.row("Jadwal Rilis Course")).toContainText("Terjadwal");

    await announcements.row("Jadwal Rilis Course").getByRole("button", { name: "Batalkan Jadwal Rilis Course" }).click();
    await announcements.dialog.getByRole("button", { name: "Batalkan pengumuman" }).click();
    await expect(notification(page, "Pengumuman dibatalkan.")).toBeVisible();
    await expect(announcements.row("Jadwal Rilis Course")).toContainText("Dibatalkan");

    await page.getByRole("combobox", { name: "Filter status" }).selectOption({ label: "Dibatalkan" });
    await expect(announcements.history).toHaveCount(1);
    await expect(announcements.row("Jadwal Rilis Course")).toBeVisible();
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test.describe(`aksesibilitas mode ${colorScheme === "light" ? "terang" : "gelap"}`, () => {
      test.use({ colorScheme });

      test("halaman dan dialog kirim tanpa pelanggaran critical dan serious", async ({ page }) => {
        const announcements = await openAnnouncements(page, newAdmin());
        const serious = async () => {
          const { violations } = await new AxeBuilder({ page }).analyze();
          return violations.filter((item) => ["critical", "serious"].includes(item.impact ?? "")).map((item) => item.id);
        };
        expect(await serious()).toEqual([]);

        await announcements.fill("Uji aksesibilitas", "Isi pengumuman.");
        await announcements.sendNow.click();
        await expect(announcements.dialog).toBeVisible();
        await waitForEntranceAnimations(page);
        expect(await serious()).toEqual([]);
      });
    });
  }
});
