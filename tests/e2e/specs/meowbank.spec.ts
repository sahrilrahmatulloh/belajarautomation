import AxeBuilder from "@axe-core/playwright";
import { Locator } from "@playwright/test";

import { expect, test } from "../fixtures/auth";
import { MeowBankPage } from "../pages/MeowBankPage";

// MeowBank (demo), PRD FR-17: menu di bawah Playground dengan logo MeowBank sebagai ikon, dan
// halaman informasi beraksen oranye tua (terang) dan oranye cerah (gelap).

test.use({ role: "user" });

// Warna akhir elemen dalam RGB. Tailwind 4 memakai oklch, jadi warnanya digambar ke kanvas 1x1
// lalu pikselnya dibaca.
async function rgbOf(locator: Locator, property: "color" | "backgroundColor") {
  return locator.evaluate((element, prop) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d")!;
    context.fillStyle = getComputedStyle(element)[prop];
    context.fillRect(0, 0, 1, 1);
    const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
    return { r, g, b };
  }, property);
}

const isOrange = ({ r, g, b }: { r: number; g: number; b: number }) => r > g && g > b && r - b > 100;

test.describe("MeowBank (demo)", () => {
  test("menu MeowBank tepat di bawah Playground, berikon logo MeowBank, dan membuka halaman informasi", async ({ page, isMobile }) => {
    const meowbank = new MeowBankPage(page);
    await page.goto("/playground");
    if (isMobile) await page.getByRole("button", { name: "Buka atau tutup sidebar" }).click();

    const menu = page.getByRole("navigation", { name: "Menu User" });
    await expect(meowbank.menuLink).toBeVisible();
    const labels = await menu.getByRole("link").allInnerTexts();
    const index = labels.findIndex((label) => label.includes("Playground"));
    expect(labels[index + 1]).toContain("MeowBank (demo)");
    await expect(meowbank.menuLink.locator('img[src*="meowbank-icon"]')).toBeVisible();

    await meowbank.menuLink.click();

    await expect(page).toHaveURL("/meowbank");
    await expect(meowbank.heading).toBeVisible();
    // Di mobile sidebar tertutup setelah pindah halaman.
    if (isMobile) await page.getByRole("button", { name: "Buka atau tutup sidebar" }).click();
    await expect(meowbank.menuLink).toHaveAttribute("aria-current", "page");
    await expect(page).toHaveTitle("MeowBank (demo) | belajarautomation.com");
  });

  test("berisi peringatan bukan bank sungguhan, akun demo, dan tautan ke MeowBank di tab baru", async ({ page }) => {
    const meowbank = new MeowBankPage(page);
    await meowbank.goto();

    await expect(meowbank.safetyNote).toContainText("MeowBank bukan bank sungguhan.");
    await expect(page.getByRole("main")).toContainText("meow123");
    await expect(page.getByRole("main")).toContainText("123456");
    const rows = meowbank.accounts.getByRole("row");
    await expect(rows).toHaveCount(6);
    for (const username of ["kimi", "oyen", "mochi", "domino", "mendung"]) {
      await expect(meowbank.accounts).toContainText(username);
    }

    for (const [link, href] of [
      [meowbank.openLink, "https://meowbank.vercel.app"],
      [meowbank.apiDocsLink, "https://meowbank.vercel.app/api/docs"],
      [meowbank.scenariosLink, "https://meowbank.vercel.app/latihan"],
    ] as const) {
      await expect(link).toHaveAttribute("href", href);
      await expect(link).toHaveAttribute("target", "_blank");
      await expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }
  });

  test.describe("warna oranye", () => {
    test.describe("mode terang", () => {
      test.use({ colorScheme: "light" });

      test("tombol utama oranye tua dengan teks putih", async ({ page }) => {
        const meowbank = new MeowBankPage(page);
        await meowbank.goto();

        const background = await rgbOf(meowbank.openLink, "backgroundColor");
        expect(isOrange(background)).toBe(true);
        expect(background.r).toBeLessThan(220);
        expect(await rgbOf(meowbank.openLink, "color")).toEqual({ r: 255, g: 255, b: 255 });
      });
    });

    test.describe("mode gelap", () => {
      test.use({ colorScheme: "dark" });

      test("tombol utama oranye cerah dengan teks gelap", async ({ page }) => {
        const meowbank = new MeowBankPage(page);
        await meowbank.goto();

        const background = await rgbOf(meowbank.openLink, "backgroundColor");
        expect(isOrange(background)).toBe(true);
        expect(background.r).toBeGreaterThan(240);
        const text = await rgbOf(meowbank.openLink, "color");
        expect(text.r).toBeLessThan(100);
      });
    });
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test.describe(`aksesibilitas mode ${colorScheme === "light" ? "terang" : "gelap"}`, () => {
      test.use({ colorScheme });

      test("tanpa pelanggaran critical dan serious", async ({ page }) => {
        const meowbank = new MeowBankPage(page);
        await meowbank.goto();
        await expect(meowbank.heading).toBeVisible();

        const result = await new AxeBuilder({ page }).analyze();
        expect(result.violations.filter((item) => ["critical", "serious"].includes(item.impact ?? "")).map((item) => item.id)).toEqual([]);
      });
    });
  }
});
