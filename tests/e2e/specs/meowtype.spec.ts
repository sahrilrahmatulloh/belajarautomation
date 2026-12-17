import AxeBuilder from "@axe-core/playwright";
import { Page } from "@playwright/test";

import { expect, test } from "../fixtures/auth";
import { notification } from "../fixtures/notify";
import { mockSupabase, signInWithMock, SUPABASE_TEST_URL, uniqueMockAccount } from "../fixtures/supabaseMock";
import { DashboardPage } from "../pages/DashboardPage";
import { MeowTypePage } from "../pages/MeowTypePage";
import { ProfilePage } from "../pages/ProfilePage";
import { RankPage } from "../pages/RankPage";

// MeowType, game mengetik kode (PRD FR-04 B): layar pilihan → bermain → hasil, penilaian dari
// ketikan pertama, status XP harian dan mingguan, akun demo di browser, akun sungguhan lewat
// server, dan tamu tanpa XP. Teks dipilih acak oleh server, jadi test membaca teks dari layar.

async function seriousViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).include("main").analyze();
  return violations.filter((item) => ["critical", "serious"].includes(item.impact ?? "")).map((item) => item.id);
}

test.describe("MeowType: halaman dan menu", () => {
  test.use({ role: "user" });

  test("/playground dialihkan ke /meowtype, menu MeowType berikon keyboard tepat di atas MeowBank", async ({ page, isMobile }) => {
    await page.goto("/playground");
    await expect(page).toHaveURL("/meowtype");
    const meowtype = new MeowTypePage(page);
    await expect(meowtype.heading).toBeVisible();
    await expect(page).toHaveTitle("MeowType | belajarautomation.com");

    if (isMobile) await page.getByRole("button", { name: "Buka atau tutup sidebar" }).click();
    const menu = page.getByRole("navigation", { name: "Menu User" });
    const labels = await menu.getByRole("link").allInnerTexts();
    const index = labels.findIndex((label) => label.includes("MeowType"));
    expect(index).toBeGreaterThan(-1);
    expect(labels[index + 1]).toContain("MeowBank (demo)");
    expect(labels.some((label) => label.includes("Playground"))).toBe(false);
    await expect(menu.getByRole("link", { name: "MeowType" })).toHaveAttribute("aria-current", "page");
  });

  test("keterangan dan aturan nilai hanya ada di popup (i) banner", async ({ page }) => {
    const meowtype = new MeowTypePage(page);
    await meowtype.goto();
    const description = "Game mengetik kode QA Automation. Asah kecepatan dan ketepatan mengetik kode; nilai terbaikmu setiap hari menjadi XP, maksimal 30 XP per minggu.";
    await expect(page.getByText(description)).toBeHidden();

    const info = page.getByRole("button", { name: "Tentang MeowType" });
    const popup = page.getByRole("dialog").filter({ hasText: description });
    await expect(async () => {
      if (!(await popup.isVisible())) await info.click();
      await expect(popup).toBeVisible({ timeout: 1_000 });
    }).toPass();
    await expect(popup).toContainText("Spasi di awal baris diisi otomatis.");
  });

  test("halaman Rank mencantumkan MeowType di Cara Mendapatkan XP", async ({ page }) => {
    const rank = new RankPage(page);
    await rank.goto();
    await expect(rank.xpRewards).toContainText("Bermain MeowType: nilai terbaik setiap hari, maksimal 30 XP per minggu dan 500 XP sepanjang waktu");
    await expect(rank.xpRewards).toContainText("0–10 XP");
  });
});

test.describe("MeowType: layar pilihan", () => {
  test.use({ role: "user" });

  test("urutan Mode → Bahasa → Tingkat; Locator Rush tanpa pilihan bahasa", async ({ page, isMobile }) => {
    const meowtype = new MeowTypePage(page);
    await meowtype.goto();
    await expect(meowtype.option("Code Sprint")).toHaveAttribute("aria-pressed", "true");
    await expect(meowtype.levelCard("Mudah")).toHaveAttribute("aria-pressed", "true");
    await expect(meowtype.levelCard("Mudah")).toContainText("± 150 karakter · 90 detik");
    await expect(meowtype.levelCard("Sedang")).toContainText("± 300 karakter · 120 detik");
    await expect(meowtype.levelCard("Sulit")).toContainText("± 500 karakter · 150 detik");
    await expect(meowtype.levelCard("Sulit")).toContainText("Belum ada rekor");
    await expect(meowtype.weeklyXp).toContainText("0 / 30 XP");
    await expect(meowtype.weeklyXp).toContainText("Nilai terbaik setiap hari menjadi XP.");

    // Mobile memilih bahasa lewat dropdown dan menampilkan saran memakai keyboard.
    if (isMobile) {
      await expect(page.getByRole("combobox", { name: "Bahasa" })).toBeVisible();
      await expect(page.getByText("Paling nyaman dimainkan dengan keyboard")).toBeVisible();
    } else {
      await expect(meowtype.option("JavaScript")).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByText("Paling nyaman dimainkan dengan keyboard")).toBeHidden();
    }

    await meowtype.option("Locator Rush").click();
    await expect(page.getByRole("heading", { name: "Pilih Bahasa" })).toHaveCount(0);
    await meowtype.start({ level: "Sedang" });
    await expect(page.getByRole("main")).toContainText("Locator Rush · Sedang");
    await expect(page.getByRole("main")).toContainText("Ketik kode setepat mungkin sebelum waktu habis.");
    await expect(meowtype.timer).toHaveAccessibleName("Sisa waktu 2:00 dari 2:00");
  });
});

test.describe("MeowType: bermain (akun demo)", () => {
  test.use({ role: "user" });

  test("typo yang dibetulkan tetap dihitung; indentasi terisi otomatis; paste diblokir", async ({ page }) => {
    const meowtype = new MeowTypePage(page);
    await meowtype.goto();
    await meowtype.start({ language: "Python" });
    await expect(page.getByRole("main")).toContainText("Code Sprint · Python · Mudah");
    await expect(page.getByText("Tempel (paste) dinonaktifkan.")).toBeVisible();

    const text = await meowtype.typeableText();
    // Karakter salah: merah bergaris bawah, lalu dibetulkan dengan Backspace.
    await meowtype.type(text[0] === "x" ? "y" : "x");
    await expect(meowtype.code.locator('[data-status="wrong"]')).toHaveCount(1);
    await expect(meowtype.stat("Typo")).toHaveText("1");
    await page.keyboard.press("Backspace");
    await expect(meowtype.code.locator('[data-status="wrong"]')).toHaveCount(0);
    await meowtype.type(text.slice(0, 5));
    await expect(meowtype.code.locator('[data-status="correct"]')).toHaveCount(5);
    await expect(meowtype.stat("Typo")).toHaveText("1");
    await expect(meowtype.stats).toContainText(`5 / ${text.length} karakter`);

    // Teks Python bertingkat memuat indentasi yang ditandai dan tidak perlu diketik.
    await expect(meowtype.code.locator('[data-status="indent"]').first()).toBeAttached();

    const prevented = await meowtype.typingArea.evaluate((element) => {
      const data = new DataTransfer();
      data.setData("text/plain", "print('curang')");
      return !element.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, cancelable: true, bubbles: true }));
    });
    expect(prevented).toBe(true);
    await expect(meowtype.code.locator('[data-status="correct"], [data-status="wrong"]')).toHaveCount(5);

    // Ulangi memberi teks baru dari awal; Keluar kembali ke layar pilihan.
    await page.getByRole("button", { name: "Ulangi" }).click();
    await expect(meowtype.code.locator('[data-status="correct"], [data-status="wrong"]')).toHaveCount(0);
    await page.getByRole("button", { name: "Keluar" }).click();
    await expect(meowtype.startButton).toBeVisible();
  });

  test("teks diketik sempurna: nilai 10, rekor pribadi, +10 XP; main lagi tanpa menambah XP", async ({ page }) => {
    test.slow();
    const meowtype = new MeowTypePage(page);
    await meowtype.goto();
    await meowtype.start();
    await meowtype.typeAll();

    await expect(meowtype.score).toHaveText("10 / 10");
    await expect(meowtype.result).toContainText("Rekor pribadi baru!");
    await expect(meowtype.resultStat("Typo")).toHaveText("0");
    await expect(meowtype.resultStat("Akurasi")).toHaveText("100%");
    await expect(meowtype.xpStatus).toHaveText("+10 XP — nilai terbaik hari ini naik dari 0 ke 10. Sisa kuota minggu ini 20 XP.");
    // Maskot kucing putih tanpa mahkota (dekoratif).
    await expect(meowtype.result.locator('img[alt=""]')).toBeVisible();

    await page.getByRole("button", { name: "Ganti tingkat" }).click();
    await expect(meowtype.weeklyXp).toContainText("10 / 30 XP");
    await expect(meowtype.levelCard("Mudah")).toContainText(/Rekor pribadi: 10 \/ 10 · \d+ WPM · 100%/);

    // Main lagi dengan satu karakter terakhir salah: nilai lebih rendah tidak menambah XP.
    await meowtype.start();
    const text = await meowtype.typeableText();
    await meowtype.type(text.slice(0, -1));
    await meowtype.type(text.at(-1) === "x" ? "y" : "x");
    await expect(meowtype.score).toHaveText("9 / 10");
    await expect(meowtype.result).not.toContainText("Rekor pribadi baru!");
    await expect(meowtype.xpStatus).toHaveText("Belum menambah XP — nilai terbaik hari ini masih 10.");

    // Rekor tampil di tab Pencapaian profil.
    const profile = new ProfilePage(page);
    await profile.gotoTab("pencapaian");
    const records = page.getByRole("region", { name: "Rekor MeowType" });
    await expect(records.getByRole("row", { name: /Code Sprint · JavaScript · Mudah/ })).toContainText("10 / 10");
  });

  test("waktu habis: alert sisa 1 menit, lingkaran merah 10 detik terakhir, sisa teks dihitung salah", async ({ page }) => {
    await page.clock.install();
    const meowtype = new MeowTypePage(page);
    await meowtype.goto();
    await meowtype.start();
    const text = await meowtype.typeableText();
    await meowtype.type(text.slice(0, 3), 0);
    await expect(meowtype.stats).toContainText("3 / ");

    await page.clock.runFor(30_500);
    await expect(notification(page, "Sisa waktu 1 menit")).toBeVisible();
    await expect(meowtype.timer.locator("circle.stroke-destructive")).toHaveCount(0);
    await page.clock.runFor(50_000);
    await expect(meowtype.timer.locator("circle.stroke-destructive")).toHaveCount(1);
    await page.clock.runFor(10_000);

    await expect(meowtype.score).toHaveText("0 / 10");
    await expect(meowtype.resultStat("Waktu")).toHaveText("1:30");
    await expect(meowtype.resultStat("Karakter")).toContainText(/^3 \/ \d+$/);
  });
});

test.describe("MeowType: tamu", () => {
  test("tamu bisa bermain tanpa XP, dengan ajakan masuk di layar pilihan dan hasil", async ({ page }) => {
    const meowtype = new MeowTypePage(page);
    await meowtype.goto();
    await expect(page).toHaveURL("/meowtype");
    await expect(meowtype.guestPrompt).toContainText("Masuk untuk menyimpan hasil dan mendapat XP");
    await expect(meowtype.weeklyXp).toHaveCount(0);
    await expect(meowtype.levelCard("Mudah")).not.toContainText("rekor");
    await expect(meowtype.guestPrompt.getByRole("link", { name: "Masuk" })).toHaveAttribute("href", "/login?next=%2Fmeowtype");
    await expect(meowtype.guestPrompt.getByRole("link", { name: "Daftar" })).toHaveAttribute("href", "/register?next=%2Fmeowtype");

    await meowtype.start({ mode: "Locator Rush" });
    await meowtype.typeAll();
    await expect(meowtype.score).toHaveText("10 / 10");
    await expect(meowtype.xpStatus).toHaveCount(0);
    await expect(meowtype.result.getByRole("region", { name: "Ajakan masuk" })).toBeVisible();
  });
});

test.describe("MeowType: akun Supabase", () => {
  test("XP dicatat server: masuk total XP tanpa menambah materi atau challenge selesai", async ({ page }) => {
    test.slow();
    const account = uniqueMockAccount();
    await mockSupabase(page, { accounts: [account] });
    await signInWithMock(page, account);

    const meowtype = new MeowTypePage(page);
    await meowtype.goto();
    await expect(meowtype.weeklyXp).toContainText("0 / 30 XP");
    await meowtype.start({ language: "SQL" });
    await meowtype.typeAll();
    await expect(meowtype.score).toHaveText("10 / 10");
    await expect(meowtype.result).toContainText("Rekor pribadi baru!");
    await expect(meowtype.xpStatus).toHaveText("+10 XP — nilai terbaik hari ini naik dari 0 ke 10. Sisa kuota minggu ini 20 XP.");

    await page.getByRole("button", { name: "Ganti tingkat" }).click();
    await expect(meowtype.weeklyXp).toContainText("10 / 30 XP");
    await expect(meowtype.levelCard("Mudah")).toContainText("Rekor pribadi: 10 / 10");

    const dashboard = new DashboardPage(page);
    await dashboard.goto();
    const stat = (label: string) => dashboard.stats.getByRole("heading", { level: 3, name: label }).locator("xpath=following-sibling::p");
    await expect(stat("Total XP")).toHaveText("10");
    await expect(stat("Materi Selesai")).toHaveText("0");
    await expect(stat("Challenge Selesai")).toHaveText("0");
  });

  test("kuota minggu ini penuh: tetap bisa main untuk rekor pribadi", async ({ page, request }) => {
    const account = uniqueMockAccount();
    await request.post(`${SUPABASE_TEST_URL}/__test/meowtype-session`, { data: { user: account.id, score: 0, xp: 30 } });
    await mockSupabase(page, { accounts: [account] });
    await signInWithMock(page, account);

    const meowtype = new MeowTypePage(page);
    await meowtype.goto();
    await expect(meowtype.weeklyXp).toContainText("30 / 30 XP");
    await meowtype.start({ mode: "Locator Rush" });
    await meowtype.typeAll();
    await expect(meowtype.xpStatus).toHaveText("Kuota XP minggu ini sudah penuh (30/30). Kamu tetap bisa main untuk rekor pribadi.");
    await expect(meowtype.result).toContainText("Rekor pribadi baru!");
  });

  test("ketikan tidak wajar (terlalu cepat) tidak diberi XP", async ({ page }) => {
    const account = uniqueMockAccount();
    await mockSupabase(page, { accounts: [account] });
    await signInWithMock(page, account);

    const meowtype = new MeowTypePage(page);
    await meowtype.goto();
    await meowtype.start();
    await meowtype.type(await meowtype.typeableText(), 0);
    await meowtype.result.waitFor();
    await expect(meowtype.xpStatus).toHaveText("Hasil ini tidak dapat diberi XP.");
  });
});

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`MeowType: aksesibilitas mode ${colorScheme === "light" ? "terang" : "gelap"}`, () => {
    test.use({ colorScheme, role: "user" });

    test("layar pilihan, bermain, dan hasil tanpa pelanggaran critical dan serious", async ({ page }) => {
      test.slow();
      const meowtype = new MeowTypePage(page);
      await meowtype.goto();
      await expect(meowtype.weeklyXp).toBeVisible();
      expect(await seriousViolations(page)).toEqual([]);

      await meowtype.start({ language: "TypeScript" });
      const text = await meowtype.typeableText();
      await meowtype.type(text.slice(0, 4) + (text[4] === "x" ? "y" : "x"));
      await expect(meowtype.code.locator('[data-status="wrong"]')).toHaveCount(1);
      expect(await seriousViolations(page)).toEqual([]);

      await meowtype.type(text.slice(5));
      await meowtype.result.waitFor();
      expect(await seriousViolations(page)).toEqual([]);
    });
  });
}
