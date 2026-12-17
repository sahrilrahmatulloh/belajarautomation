import AxeBuilder from "@axe-core/playwright";
import { Page } from "@playwright/test";

import { waitForEntranceAnimations } from "../fixtures/animations";
import { expect, test } from "../fixtures/auth";
import { notification } from "../fixtures/notify";
import { MOCK_TOTP_CODE, MockAccount, MockModerationFlag, MockPublicUser, mockSupabase, signInWithMock, uniqueMockAccount } from "../fixtures/supabaseMock";
import { LeaderboardPage } from "../pages/LeaderboardPage";
import { NotificationsPage } from "../pages/NotificationsPage";

// Moderasi akun sungguhan (PRD FR-16 D): penandaan otomatis dari database (lonjakan XP harian,
// lesson selesai terlalu cepat, dan hasil MeowType di atas batas WPM), lalu Admin mengabaikan, mengoreksi XP, atau menyembunyikan akun
// dari leaderboard. Semua tindakan tercatat di riwayat moderasi dan Log Aktivitas Admin.

const SARI: MockPublicUser = { id: "00000000-0000-4000-8000-0000000000e1", username: "sari_qa", name: "Sari Wulandari", totalXp: 650 };
const BUDI: MockPublicUser = { id: "00000000-0000-4000-8000-0000000000e2", username: "budi_test", name: "Budi Santoso", totalXp: 120 };

const FLAGS: MockModerationFlag[] = [
  { id: 1, userId: SARI.id, reason: "lonjakan-xp", flagDay: "2026-12-10", detail: { xp: 650 } },
  { id: 2, userId: BUDI.id, reason: "lesson-terlalu-cepat", flagDay: "2026-12-11", detail: { lessons: 6, avg_seconds: 12 } },
];

const newAdmin = (): MockAccount => uniqueMockAccount({ name: "Admin Moderasi", roles: ["student", "admin"], factors: [{ id: "faktor-admin", status: "verified" }] });

async function openModeration(page: Page, admin = newAdmin(), moderationFlags = FLAGS) {
  await mockSupabase(page, { accounts: [admin], others: [SARI, BUDI], moderationFlags });
  await signInWithMock(page, admin, "/admin");
  await page.goto("/admin/moderasi");
  await page.getByLabel("Kode 6 digit").fill(MOCK_TOTP_CODE);
  await page.getByRole("button", { name: "Verifikasi" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Moderasi" })).toBeVisible();
  await expect(page.getByText("Memuat moderasi...")).toHaveCount(0);
}

const main = (page: Page) => page.getByRole("main");

async function hideSari(page: Page) {
  await page.getByRole("button", { name: `Sembunyikan dari leaderboard: ${SARI.name}` }).click();
  const dialog = page.getByRole("dialog", { name: "Sembunyikan dari leaderboard?" });
  await dialog.getByLabel("Alasan").fill("XP tidak wajar dari kuis berulang");
  await dialog.getByRole("button", { name: "Sembunyikan" }).click();
  await expect(notification(page, "Akun disembunyikan dari leaderboard.").last()).toBeVisible();
}

// Admin melihat leaderboard dari Mode Belajar.
async function openGlobalLeaderboard(page: Page) {
  const leaderboard = new LeaderboardPage(page);
  await leaderboard.goto();
  const switchMode = page.getByRole("button", { name: "Beralih ke Mode Belajar" });
  await expect(switchMode.or(leaderboard.globalTab)).toBeVisible();
  if (await switchMode.isVisible()) await switchMode.click();
  await leaderboard.globalTab.click();
  return leaderboard;
}

test.describe("Admin: Moderasi akun sungguhan", () => {
  test("tanpa penandaan menampilkan keterangan dan ambang yang berlaku", async ({ page }) => {
    await openModeration(page, newAdmin(), []);
    await expect(main(page)).toContainText("Belum ada akun yang ditandai.");
    await expect(page.getByRole("note")).toContainText("lebih dari 500 XP dalam satu hari (WIB)");
    await expect(page.getByRole("note")).toContainText("5 lesson berturut-turut selesai dengan jarak kurang dari 30 detik");
    await expect(main(page)).not.toContainText("Simulasi");
  });

  test("penandaan tampil dengan alasan dan detail, lalu dapat difilter", async ({ page }) => {
    await openModeration(page);
    await expect(main(page)).toContainText("Mendapat 650 XP dalam sehari (batas 500 XP).");
    await expect(main(page)).toContainText("6 lesson berturut-turut selesai rata-rata 12 detik sekali (batas 30 detik).");
    await expect(page.getByRole("link", { name: SARI.name }).first()).toHaveAttribute("href", `/admin/pengguna/${SARI.id}`);

    await page.getByLabel("Filter alasan").selectOption("lesson-terlalu-cepat");
    await expect(page.getByRole("button", { name: `Abaikan ${BUDI.name}` })).toBeVisible();
    await expect(page.getByRole("button", { name: `Abaikan ${SARI.name}` })).toHaveCount(0);

    await page.getByLabel("Filter alasan").selectOption("");
    await page.getByLabel("Filter status").selectOption("diabaikan");
    await expect(main(page)).toContainText("Tidak ada akun yang cocok.");
  });

  test("hasil MeowType di atas batas WPM tampil sebagai penandaan tersendiri", async ({ page }) => {
    const meowtype: MockModerationFlag = { id: 3, userId: BUDI.id, reason: "meowtype-tidak-wajar", flagDay: "2026-12-12", detail: { wpm: 214, max_wpm: 180 } };
    await openModeration(page, newAdmin(), [...FLAGS, meowtype]);
    await expect(main(page)).toContainText("Hasil MeowType 214 WPM (batas 180 WPM), tanpa XP.");

    await page.getByLabel("Filter alasan").selectOption({ label: "Hasil MeowType tidak wajar" });
    await expect(page.getByRole("button", { name: `Abaikan ${BUDI.name}` })).toHaveCount(1);
    await expect(page.getByRole("button", { name: `Abaikan ${SARI.name}` })).toHaveCount(0);
    await expect(main(page)).not.toContainText("6 lesson berturut-turut");
  });

  test("mengabaikan penandaan menutupnya dan tercatat di log", async ({ page }) => {
    await openModeration(page);
    await page.getByRole("button", { name: `Abaikan ${BUDI.name}` }).click();
    const dialog = page.getByRole("dialog", { name: "Abaikan penandaan ini?" });
    await dialog.getByRole("button", { name: "Abaikan" }).click();
    await expect(notification(page, "Penandaan diabaikan.").last()).toBeVisible();
    await expect(page.getByRole("button", { name: `Abaikan ${BUDI.name}` })).toHaveCount(0);

    await page.getByLabel("Filter status").selectOption("diabaikan");
    await expect(page.getByRole("button", { name: `Koreksi XP ${BUDI.name}` })).toBeVisible();
    await expect(page.getByRole("button", { name: `Koreksi XP ${SARI.name}` })).toHaveCount(0);

    await page.goto("/admin/log");
    await page.getByRole("button", { name: `Lihat rincian Abaikan penandaan: ${BUDI.name}` }).click();
    await expect(page.getByRole("dialog")).toContainText("Lesson terlalu cepat");
  });

  test("koreksi XP mencatat transaksi koreksi dan menandai penandaan ditangani", async ({ page }) => {
    await openModeration(page);
    await page.getByRole("button", { name: `Koreksi XP ${SARI.name}` }).click();
    const dialog = page.getByRole("dialog", { name: `Koreksi XP ${SARI.name}` });
    await expect(dialog).toContainText("Total sekarang 650 XP.");

    // Alasan wajib dan jumlah harus angka selain 0.
    await expect(dialog.getByRole("button", { name: "Simpan koreksi" })).toBeDisabled();
    await dialog.getByLabel("Alasan").fill("Kelebihan XP dari bug kuis");
    await dialog.getByLabel("Jumlah XP").fill("0");
    await dialog.getByRole("button", { name: "Simpan koreksi" }).click();
    await expect(dialog.getByRole("alert")).toContainText("Jumlah XP harus berupa angka selain 0");

    await dialog.getByLabel("Jumlah XP").fill("-150");
    await dialog.getByRole("button", { name: "Simpan koreksi" }).click();
    await expect(notification(page, "XP dikoreksi. Total sekarang 500 XP.").last()).toBeVisible();
    await expect(page.getByRole("button", { name: `Abaikan ${SARI.name}` })).toHaveCount(0);

    await page.getByRole("link", { name: SARI.name }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: SARI.name })).toBeVisible();
    const history = page.getByRole("region", { name: "Riwayat moderasi" });
    await expect(history).toContainText("Kelebihan XP dari bug kuis");
    await expect(history).toContainText("-150");
  });

  test("menyembunyikan akun mengeluarkannya dari leaderboard sampai ditampilkan kembali", async ({ page }) => {
    test.slow();
    await openModeration(page);
    await hideSari(page);
    await expect(main(page)).toContainText("Ditangani · Disembunyikan");

    const leaderboard = await openGlobalLeaderboard(page);
    await expect(leaderboard.topList.filter({ hasText: BUDI.name })).toBeVisible();
    await expect(leaderboard.topList.filter({ hasText: SARI.name })).toHaveCount(0);

    await page.goto(`/admin/pengguna/${SARI.id}`);
    const history = page.getByRole("region", { name: "Riwayat moderasi" });
    await expect(history).toContainText("Akun ini disembunyikan dari leaderboard.");
    await expect(history).toContainText("XP tidak wajar dari kuis berulang");

    await page.goto("/admin/moderasi");
    await page.getByRole("button", { name: `Tampilkan kembali ${SARI.name}` }).click();
    const dialog = page.getByRole("dialog", { name: "Tampilkan kembali di leaderboard?" });
    await dialog.getByLabel("Alasan").fill("Sudah dikonfirmasi wajar");
    await dialog.getByRole("button", { name: "Tampilkan kembali" }).click();
    await expect(notification(page, "Akun tampil kembali di leaderboard.").last()).toBeVisible();

    await openGlobalLeaderboard(page);
    await expect(leaderboard.topList.filter({ hasText: SARI.name })).toBeVisible();

    await page.goto("/admin/log");
    await expect(page.getByRole("button", { name: `Lihat rincian Sembunyikan dari leaderboard: ${SARI.name}` })).toBeVisible();
    await expect(page.getByRole("button", { name: `Lihat rincian Tampilkan kembali di leaderboard: ${SARI.name}` })).toBeVisible();
  });

  test("Dashboard dan notifikasi Admin menampilkan akun yang ditandai sampai ditindaklanjuti", async ({ page }) => {
    await openModeration(page);

    await page.goto("/admin");
    const card = page.getByRole("link", { name: /Ditandai Moderasi/ });
    await expect(card).toContainText("2");
    await card.click();
    await expect(page).toHaveURL("/admin/moderasi?status=terbuka");
    await expect(page.getByLabel("Filter status")).toHaveValue("terbuka");

    const notifications = new NotificationsPage(page);
    await notifications.goto();
    await expect(notifications.item("Akun ditandai Moderasi")).toHaveCount(2);
    await expect(notifications.item("Akun ditandai Moderasi").filter({ hasText: `${SARI.name}: Lonjakan XP harian.` })).toBeVisible();

    // Setelah diabaikan, penandaan itu tidak lagi muncul di Dashboard maupun notifikasi.
    await page.goto("/admin/moderasi");
    await page.getByRole("button", { name: `Abaikan ${BUDI.name}` }).click();
    await page.getByRole("dialog", { name: "Abaikan penandaan ini?" }).getByRole("button", { name: "Abaikan" }).click();
    await expect(notification(page, "Penandaan diabaikan.").last()).toBeVisible();

    await page.goto("/admin");
    await expect(page.getByRole("link", { name: /Ditandai Moderasi/ })).toContainText("1");
    await notifications.goto();
    await expect(notifications.item("Akun ditandai Moderasi")).toHaveCount(1);
    await expect(notifications.item("Akun ditandai Moderasi")).toContainText(SARI.name);
  });

  test("detail pengguna tanpa tindakan moderasi menampilkan keterangan", async ({ page }) => {
    await openModeration(page);
    await page.goto(`/admin/pengguna/${BUDI.id}`);
    await expect(page.getByRole("region", { name: "Riwayat moderasi" })).toContainText("Belum ada tindakan moderasi.");
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test.describe(`aksesibilitas mode ${colorScheme === "light" ? "terang" : "gelap"}`, () => {
      test.use({ colorScheme });

      test("daftar dan dialog moderasi tanpa pelanggaran critical dan serious", async ({ page }) => {
        await openModeration(page);
        await expect(page.getByRole("button", { name: `Koreksi XP ${SARI.name}` })).toBeVisible();
        const serious = async () =>
          (await new AxeBuilder({ page }).analyze()).violations.filter((item) => ["critical", "serious"].includes(item.impact ?? "")).map((item) => item.id);
        expect(await serious()).toEqual([]);

        await page.getByRole("button", { name: `Koreksi XP ${SARI.name}` }).click();
        await expect(page.getByRole("dialog")).toBeVisible();
        await waitForEntranceAnimations(page);
        expect(await serious()).toEqual([]);
      });
    });
  }
});
