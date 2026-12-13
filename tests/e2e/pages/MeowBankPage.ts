import { Locator, Page } from "@playwright/test";

import { BasePage } from "./BasePage";

// Halaman informasi MeowBank (demo), PRD FR-17.
export class MeowBankPage extends BasePage {
  readonly heading: Locator;
  readonly menuLink: Locator;
  readonly openLink: Locator;
  readonly apiDocsLink: Locator;
  readonly scenariosLink: Locator;
  readonly accounts: Locator;
  readonly safetyNote: Locator;

  constructor(page: Page) {
    super(page, "/meowbank");
    this.heading = page.getByRole("heading", { level: 1, name: "MeowBank (demo)" });
    this.menuLink = page.getByRole("navigation", { name: "Menu User" }).getByRole("link", { name: "MeowBank (demo)" });
    this.openLink = page.getByRole("link", { name: "Buka MeowBank (tab baru)" });
    this.apiDocsLink = page.getByRole("link", { name: "Dokumentasi API (tab baru)" });
    this.scenariosLink = page.getByRole("link", { name: "Lihat skenario latihan (tab baru)" });
    this.accounts = page.getByRole("table", { name: "Akun demo MeowBank dan perilakunya" });
    this.safetyNote = page.getByRole("note", { name: "Penting" });
  }
}
