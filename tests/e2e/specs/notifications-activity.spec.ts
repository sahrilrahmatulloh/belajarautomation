import { Page } from "@playwright/test";

import { expect, test } from "../fixtures/auth";
import { mockSupabase, signInWithMock, SUPABASE_TEST_URL, uniqueMockAccount } from "../fixtures/supabaseMock";
import { CHALLENGE_KEYS } from "../fixtures/testData";
import { seedModuleLessons } from "../fixtures/moduleQuiz";
import { ChallengePage, latihanPath } from "../pages/ChallengePage";
import { NotificationsPage } from "../pages/NotificationsPage";

// Notifikasi akun sungguhan dibuat dari aktivitas di database, bukan data dummy (PRD 4.4):
// selamat datang, membership, latihan, koreksi XP, dan peran baru. Pilihan notifikasi di
// Pengaturan peran menyaring notifikasi peran.

const { quiz } = CHALLENGE_KEYS;
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

async function openNotifications(page: Page) {
  const notifications = new NotificationsPage(page);
  await notifications.goto();
  await expect(notifications.list).toBeVisible();
  return notifications;
}

test.describe("Notifikasi dari aktivitas akun sungguhan", () => {
  test("akun baru hanya menerima Selamat datang, tanpa notifikasi contoh", async ({ page }) => {
    const account = uniqueMockAccount({ joinedAt: minutesAgo(30) });
    await mockSupabase(page, { accounts: [account] });
    await signInWithMock(page, account);

    const notifications = await openNotifications(page);

    await expect(notifications.item("Selamat datang")).toBeVisible();
    await expect(notifications.entries).toHaveCount(1);
    for (const sample of ["Pembayaran tertunda", "Membership aktif", "Latihan baru tersedia", "Lulus latihan"]) {
      await expect(notifications.item(sample)).toHaveCount(0);
    }
  });

  test("membership dari Admin memberi notifikasi aktif, lalu dicabut", async ({ page }) => {
    const account = uniqueMockAccount();
    const supabase = await mockSupabase(page, { accounts: [account] });
    await signInWithMock(page, account);
    supabase.grantMembership(account.id, "premium", "2027-01-09T15:58:54Z");

    let notifications = await openNotifications(page);
    const granted = notifications.item("Membership Premium aktif");
    await expect(granted).toContainText("Kamu dapat mengakses materi premium yang termasuk dalam paketmu.");
    await expect(granted).toContainText("Berlaku sampai 9 Januari 2027.");

    supabase.revokeMembership(account.id);
    notifications = await openNotifications(page);
    await expect(notifications.item("Membership Premium dicabut")).toBeVisible();

    await notifications.item("Membership Premium dicabut").click();
    await expect(page).toHaveURL("/membership");
  });

  test("lulus latihan pertama kali dan koreksi XP oleh Admin", async ({ page, request }) => {
    const account = uniqueMockAccount();
    await seedModuleLessons(request, account.id, quiz.slug);
    await mockSupabase(page, { accounts: [account] });
    await signInWithMock(page, account);

    const challenge = new ChallengePage(page, quiz.slug);
    await challenge.goto();
    await challenge.answerQuiz(quiz.answers);
    await challenge.submitAnswerButton.click();
    await expect(challenge.result.getByRole("heading", { name: "Lulus" })).toBeVisible();
    await request.post(`${SUPABASE_TEST_URL}/__test/xp-transaction`, { data: { user: account.id, type: "correction", source: "koreksi-uji", xp: 50 } });

    const notifications = await openNotifications(page);
    await expect(notifications.item("Lulus latihan")).toContainText(`Kamu lulus ${quiz.title} untuk pertama kalinya.`);
    await expect(notifications.item("XP dikoreksi Admin")).toContainText("Total XP kamu bertambah 50 XP");

    await notifications.item("Lulus latihan").click();
    await expect(page).toHaveURL(latihanPath(quiz.slug));
  });

  test("peran baru dari Admin tampil di mode peran dan membuka halaman peran", async ({ page }) => {
    const account = uniqueMockAccount({ roles: ["student", "creator"], roleSince: { creator: minutesAgo(5) } });
    await mockSupabase(page, { accounts: [account] });
    await signInWithMock(page, account, "/creator");

    const notifications = await openNotifications(page);
    await expect(notifications.item("Peran baru: Creator")).toContainText("Admin memberimu peran Creator.");

    await notifications.item("Peran baru: Creator").click();
    await expect(page).toHaveURL("/creator");
  });
});

// Notifikasi peran yang perlu ditindaklanjuti, dari data dummy konten (PRD FR-15, FR-16 L).
const ROLE_FOLLOW_UPS = [
  { role: "admin", title: "Konten baru menunggu review", content: "Strategi Regression Testing", href: "/admin/konten?status=menunggu-review" },
  { role: "admin", title: "Review menunggu lebih dari 3 hari", content: "Manual Testing vs Automation Testing", href: "/admin/konten?status=menunggu-review&lama=1" },
  { role: "reviewer", title: "Konten baru di antrean", content: "Strategi Regression Testing", href: "/reviewer/antrean?tab=belum" },
] as const;

for (const { role, title, content, href } of ROLE_FOLLOW_UPS) {
  test.describe(`Notifikasi ${role}: ${title}`, () => {
    test.use({ role });

    test("tampil untuk konten yang masih menunggu dan membuka halaman tindak lanjut", async ({ page }) => {
      const notifications = await openNotifications(page);
      const item = notifications.list.getByRole("link").filter({ hasText: title }).filter({ hasText: content });
      await expect(item).toHaveCount(1);

      await item.click();
      await expect(page).toHaveURL(href);
    });
  });
}

test.describe("Pilihan notifikasi peran", () => {
  test.use({ role: "creator" });

  test("notifikasi yang dimatikan di Pengaturan Creator tidak ditampilkan", async ({ page }) => {
    let notifications = await openNotifications(page);
    await expect(notifications.list.getByText("Konten perlu revisi").first()).toBeVisible();

    await page.goto("/creator/pengaturan");
    await page.getByRole("checkbox", { name: /Konten diminta revisi/ }).uncheck();

    notifications = await openNotifications(page);
    await expect(notifications.list.getByText("Konten disetujui").first()).toBeVisible();
    await expect(notifications.list.getByText("Konten perlu revisi")).toHaveCount(0);
  });
});
