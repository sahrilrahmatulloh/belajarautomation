import { Locator, Page } from "@playwright/test";

import { BasePage } from "./BasePage";

// Playground (PRD FR-04 B v2.70): tempat game mengetik kode. Selama game belum tersedia, halaman ini
// mengarahkan ke kuis dan side quest yang sudah pindah ke dalam course.
export class PlaygroundPage extends BasePage {
  readonly heading: Locator;
  readonly gameNotice: Locator;
  readonly movedNotice: Locator;
  readonly learnLink: Locator;

  constructor(page: Page) {
    super(page, "/playground");
    const main = page.getByRole("main");
    this.heading = main.getByRole("heading", { level: 1, name: "QA Automation Playground" });
    this.gameNotice = main.getByRole("heading", { name: "Game mengetik kode segera hadir" });
    this.movedNotice = main.getByRole("heading", { name: "Kuis dan side quest pindah ke course" });
    this.learnLink = main.getByRole("link", { name: "Buka Belajar" });
  }
}
