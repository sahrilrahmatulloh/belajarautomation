import { expect, test } from "../fixtures/auth";
import { PlaygroundPage } from "../pages/PlaygroundPage";

test.use({ role: "user" });

// Kuis dan challenge pindah ke dalam course (PRD FR-04 A v2.70); Playground menjadi game mengetik
// kode (FR-04 B) yang belum tersedia.
test.describe("Playground", () => {
  let playground: PlaygroundPage;

  test.beforeEach(async ({ page }) => {
    playground = new PlaygroundPage(page);
    await playground.goto();
    await expect(playground.heading).toBeVisible();
  });

  test("banner hanya memakai latar tema, tanpa avatar kucing", async ({ page }) => {
    // PRD FR-12 v2.47: avatar tetap di header, profil, dan leaderboard.
    const banner = page.locator("section").filter({ has: page.getByRole("heading", { level: 1, name: "QA Automation Playground" }) });
    await expect(banner.locator('img[src*="padang-rumput%2Fbanner.webp"]')).toBeAttached();
    await expect(banner.locator('img[src*="%2Fprofile%2F"], img[src^="/profile/"]')).toHaveCount(0);
  });

  test("tidak lagi memuat daftar latihan dan mengarahkan ke course", async ({ page }) => {
    await expect(playground.gameNotice).toBeVisible();
    await expect(playground.movedNotice).toBeVisible();
    await expect(page.getByRole("main").getByRole("article")).toHaveCount(0);
    await expect(page.getByRole("main").getByRole("link", { name: /Mulai Latihan|Coba Lagi|Ulangi/ })).toHaveCount(0);

    await playground.learnLink.click();
    await expect(page).toHaveURL("/learn");
  });
});
