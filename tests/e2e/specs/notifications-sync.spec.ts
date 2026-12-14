import { Browser, Page } from "@playwright/test";

import { expect, test } from "../fixtures/auth";
import { createNotificationStore, MockAccount, MockNotificationStore, mockSupabase, signInWithMock, uniqueMockAccount } from "../fixtures/supabaseMock";
import { NotificationsPage } from "../pages/NotificationsPage";
import { SettingsPage } from "../pages/SettingsPage";

// Akun sungguhan menyimpan status dibaca dan preferensi notifikasi di database (PRD 4.4),
// jadi berlaku di semua perangkat. Dua halaman yang memakai store yang sama meniru dua perangkat.

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

async function openDevice(browser: Browser, baseURL: string | undefined, account: MockAccount, store: MockNotificationStore) {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await mockSupabase(page, { accounts: [account], notificationStore: store });
  await signInWithMock(page, account);
  return page;
}

async function openNotifications(page: Page) {
  const notifications = new NotificationsPage(page);
  await notifications.goto();
  await expect(notifications.list).toBeVisible();
  return notifications;
}

test.describe("Notifikasi akun sungguhan tersinkron antarperangkat", () => {
  test("tandai semua dibaca di satu perangkat ikut terbaca di perangkat lain", async ({ page, browser, baseURL }) => {
    const account = uniqueMockAccount({ joinedAt: minutesAgo(30) });
    const store = createNotificationStore();
    await mockSupabase(page, { accounts: [account], notificationStore: store });
    await signInWithMock(page, account);

    const first = await openNotifications(page);
    await expect(first.item("Selamat datang")).toBeVisible();
    await expect(first.bellBadge).toHaveText("1");
    await first.markAllButton.click();
    await expect(first.bellBadge).toHaveCount(0);
    await expect.poll(() => [...(store.reads.get(account.id) ?? [])]).toEqual(["selamat-datang"]);

    const otherPage = await openDevice(browser, baseURL, account, store);
    const second = await openNotifications(otherPage);
    await expect(second.item("Selamat datang")).toBeVisible();
    await expect(second.bellBadge).toHaveCount(0);
    await otherPage.context().close();
  });

  test("preferensi notifikasi tersimpan di akun dan berlaku di perangkat lain", async ({ page, browser, baseURL }) => {
    const account = uniqueMockAccount();
    const store = createNotificationStore();
    await mockSupabase(page, { accounts: [account], notificationStore: store });
    await signInWithMock(page, account);

    const settings = new SettingsPage(page);
    await settings.goto();
    await expect(settings.notificationSection).toContainText("Preferensi tersimpan di akunmu dan berlaku di semua perangkat.");
    await expect(settings.notificationSection).not.toContainText("belum tersimpan permanen");
    await settings.notificationSwitch("Konten baru").click();
    await expect(settings.notificationSwitch("Konten baru")).toHaveAttribute("aria-checked", "false");
    await expect.poll(() => store.preferences.get(account.id)?.muted_groups).toEqual(["content"]);

    const otherPage = await openDevice(browser, baseURL, account, store);
    const other = new SettingsPage(otherPage);
    await other.goto();
    await expect(other.notificationSwitch("Konten baru")).toHaveAttribute("aria-checked", "false");
    await expect(other.notificationSwitch("Progres belajar")).toHaveAttribute("aria-checked", "true");
    await otherPage.context().close();
  });

  test("status dibaca dari browser ini dipindahkan ke akun saat pertama masuk", async ({ page }) => {
    const account = uniqueMockAccount({ joinedAt: minutesAgo(30) });
    const store = createNotificationStore();
    await page.addInitScript(() => window.localStorage.setItem("belajarautomation-notifications-read", JSON.stringify(["selamat-datang"])));
    await mockSupabase(page, { accounts: [account], notificationStore: store });
    await signInWithMock(page, account);

    await expect.poll(() => [...(store.reads.get(account.id) ?? [])]).toEqual(["selamat-datang"]);
  });
});

test.describe("Notifikasi peran akun sungguhan", () => {
  const CREATOR = uniqueMockAccount({ name: "Citra Penulis", roles: ["student", "creator"], roleSince: { creator: minutesAgo(60 * 24 * 30) } });
  const REVIEWER = { id: "00000000-0000-4000-8000-00000000e001", name: "Rina Reviewer" };

  test("Creator menerima Konten perlu revisi dari riwayat status konten", async ({ page }) => {
    const contentId = "00000000-0000-4000-8000-00000000c101";
    const mock = await mockSupabase(page, {
      accounts: [CREATOR],
      people: [REVIEWER],
      contents: [{ id: contentId, author_id: CREATOR.id, judul: "Artikel Locator", status: "perlu-revisi", submission_count: 1 }],
    });
    mock.content.events.push({ id: 1, content_id: contentId, action: "minta-revisi", from_status: "menunggu-review", to_status: "perlu-revisi", actor_id: REVIEWER.id, target_user_id: null, reason: null, created_at: minutesAgo(10) });
    await signInWithMock(page, CREATOR, "/creator");

    const notifications = await openNotifications(page);
    await expect(notifications.list.getByText("Konten perlu revisi")).toBeVisible();
    await expect(notifications.list).toContainText("Artikel Locator");
  });
});
