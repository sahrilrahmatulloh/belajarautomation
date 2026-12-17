import { expect, Locator, Page } from "@playwright/test";

import { BasePage } from "./BasePage";

// MeowType (PRD FR-04 B): layar pilihan, bermain, dan hasil game mengetik kode.
export class MeowTypePage extends BasePage {
  readonly heading: Locator;
  readonly startButton: Locator;
  readonly weeklyXp: Locator;
  readonly guestPrompt: Locator;
  readonly typingArea: Locator;
  readonly code: Locator;
  readonly stats: Locator;
  readonly timer: Locator;
  readonly result: Locator;
  readonly score: Locator;
  readonly xpStatus: Locator;

  constructor(page: Page) {
    super(page, "/meowtype");
    const main = page.getByRole("main");
    this.heading = main.getByRole("heading", { level: 1, name: "MeowType" });
    this.startButton = main.getByRole("button", { name: "Mulai", exact: true });
    this.weeklyXp = main.getByRole("region", { name: "XP minggu ini" });
    this.guestPrompt = main.getByRole("region", { name: "Ajakan masuk" });
    this.typingArea = main.getByRole("textbox", { name: "Ketik kode di sini" });
    this.code = main.locator("pre[aria-hidden='true']");
    this.stats = main.getByRole("complementary", { name: "Statistik permainan" });
    this.timer = main.getByRole("timer");
    this.result = main.getByRole("region", { name: "Hasil permainan" });
    this.score = this.result.getByLabel(/^Nilai \d+ dari 10$/);
    this.xpStatus = this.result.getByRole("status");
  }

  option(name: string) {
    return this.page.getByRole("main").getByRole("button", { name, exact: true });
  }

  levelCard(label: string) {
    return this.page.getByRole("main").getByRole("button", { name: new RegExp(`^${label}`) });
  }

  stat(label: string) {
    return this.stats.locator("dl > div").filter({ has: this.page.locator("dt", { hasText: new RegExp(`^${label}$`) }) }).locator("dd");
  }

  resultStat(label: string) {
    return this.result.locator("dl > div").filter({ has: this.page.locator("dt", { hasText: new RegExp(`^${label}$`) }) }).locator("dd");
  }

  async start(choice: { mode?: string; language?: string; level?: string } = {}) {
    // Tombol Mulai aktif setelah halaman hydrate, jadi pilihan berikutnya tersimpan di state.
    await this.startButton.waitFor();
    await expect(this.startButton).toBeEnabled();
    if (choice.mode) await this.option(choice.mode).click();
    if (choice.language) {
      // Mobile memilih bahasa lewat dropdown (PRD FR-04 B "Mobile").
      const select = this.page.getByRole("combobox", { name: "Bahasa" });
      if (await select.isVisible()) await select.selectOption({ label: choice.language });
      else await this.option(choice.language).click();
    }
    if (choice.level) await this.levelCard(choice.level).click();
    await this.startButton.click();
    await this.typingArea.waitFor();
  }

  // Teks yang harus diketik: indentasi di awal baris diisi otomatis, jadi tidak ikut diketik.
  async typeableText() {
    const lines = await this.code.locator(":scope > div > span:nth-child(2)").allInnerTexts();
    return lines.map((line) => line.trimEnd().trimStart()).join("\n");
  }

  // Jeda 80 ms ≈ 150 WPM: di bawah batas wajar 180 WPM dan di atas jeda minimal 15 ms, agar hasil
  // tidak ditolak anti-curang.
  async type(text: string, delay = 80) {
    await this.typingArea.focus();
    await this.page.keyboard.type(text, { delay });
  }

  async typeAll() {
    await this.type(await this.typeableText());
    await this.result.waitFor();
  }
}
