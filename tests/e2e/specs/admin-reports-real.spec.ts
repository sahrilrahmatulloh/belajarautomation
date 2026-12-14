import { readFileSync } from "node:fs";

import AxeBuilder from "@axe-core/playwright";
import { Page } from "@playwright/test";

import { expect, test } from "../fixtures/auth";
import { MOCK_TOTP_CODE, MockAccount, MockReport, mockSupabase, signInWithMock, uniqueMockAccount } from "../fixtures/supabaseMock";
import { ReportsPageObject } from "../pages/AdminPages";

// Laporan akun sungguhan (PRD FR-16 I): angka dari database dengan rentang tanggal WIB, pengguna
// aktif dari login atau aktivitas belajar, course dimulai dan diselesaikan, konten terbit, dan
// ekspor CSV. Penjualan belum tercatat sampai pembayaran tersambung.

const REPORT: MockReport = {
  // 1 Desember 23.30 WIB masih terhitung 1 Desember.
  joinedAt: ["2026-12-01T16:30:00Z", "2026-12-01T03:00:00Z", "2026-12-10T03:00:00Z"],
  active7: 2,
  active30: 5,
  courses: [
    { slug: "qa-fundamentals", startedAt: ["2026-12-01T03:00:00Z", "2026-12-02T03:00:00Z", "2026-12-10T03:00:00Z"], completedAt: ["2026-12-11T03:00:00Z"] },
    { slug: "test-design", startedAt: ["2026-12-12T03:00:00Z"], completedAt: [] },
  ],
  published: [
    { title: "Belajar Locator", at: "2026-12-01T18:00:00Z" },
    { title: "Assertion Playwright", at: "2026-12-12T03:00:00Z" },
  ],
};

const newAdmin = (): MockAccount => uniqueMockAccount({ name: "Admin Laporan", roles: ["student", "admin"], factors: [{ id: "faktor-admin", status: "verified" }] });

async function openReports(page: Page, report: MockReport | null = REPORT) {
  const admin = newAdmin();
  await mockSupabase(page, { accounts: [admin], report: report ?? undefined });
  await signInWithMock(page, admin, "/admin");
  await page.goto("/admin/laporan");
  await page.getByLabel("Kode 6 digit").fill(MOCK_TOTP_CODE);
  await page.getByRole("button", { name: "Verifikasi" }).click();
  const reports = new ReportsPageObject(page);
  await expect(reports.heading).toBeVisible();
  await expect(page.getByText("Memuat laporan...")).toHaveCount(0);
  return reports;
}

const main = (page: Page) => page.getByRole("main");

test.describe("Admin: Laporan akun sungguhan", () => {
  test("angka sepanjang waktu dari database, tanpa label dummy dan tanpa angka penjualan", async ({ page }) => {
    const reports = await openReports(page);
    await expect(page.getByText("Dihitung dari data database. Tanggal memakai WIB.")).toBeVisible();
    await expect(main(page)).not.toContainText("dummy");
    await expect(page.getByText("Periode: sepanjang waktu")).toBeVisible();

    await expect(reports.stat("Pengguna baru (sepanjang waktu)")).toHaveText("3");
    await expect(reports.stat("Aktif 7 hari")).toHaveText("2");
    await expect(reports.stat("Aktif 30 hari")).toHaveText("5");
    await expect(page.getByText("Penjualan tercatat setelah pembayaran tersambung.")).toBeVisible();
    await expect(reports.sales).toHaveCount(0);

    // Course memakai judul dari katalog, urut dari yang paling banyak dimulai.
    await expect(main(page)).toContainText("QA Fundamental");
    await expect(main(page)).toContainText("Test Design & Test Case");
    await expect(page.getByRole("heading", { level: 2, name: "Konten Terbit (2)" })).toBeVisible();
  });

  test("rentang tanggal WIB tersimpan di alamat dan menyaring laporan", async ({ page }) => {
    const reports = await openReports(page);

    await page.getByLabel("Dari tanggal").fill("2026-12-01");
    await page.getByLabel("Sampai tanggal").fill("2026-12-02");
    await expect(page).toHaveURL(/dari=2026-12-01/);
    await expect(page).toHaveURL(/sampai=2026-12-02/);
    await expect(page.getByText("Periode: 1 Des 2026 – 2 Des 2026")).toBeVisible();

    await expect(reports.stat("Pengguna baru")).toHaveText("2");
    // Pengguna aktif tidak mengikuti rentang.
    await expect(reports.stat("Aktif 7 hari")).toHaveText("2");
    await expect(page.getByRole("heading", { level: 2, name: "Konten Terbit (1)" })).toBeVisible();
    await expect(main(page)).toContainText("Belajar Locator");
    await expect(main(page)).not.toContainText("Test Design & Test Case");

    // Rentang dari alamat tetap berlaku setelah halaman dimuat ulang.
    await page.reload();
    await expect(reports.stat("Pengguna baru")).toHaveText("2");

    await page.getByLabel("Sampai tanggal").fill("2000-01-01");
    await expect(reports.stat("Pengguna baru")).toHaveText("0");
    await expect(page.getByText("Belum ada course pada rentang ini.")).toBeVisible();
    await expect(page.getByText("Belum ada konten terbit pada rentang ini.")).toBeVisible();
  });

  test("ekspor CSV berisi angka yang sama dengan halaman", async ({ page }) => {
    const reports = await openReports(page);
    const [download] = await Promise.all([page.waitForEvent("download"), reports.exportButton.click()]);

    expect(download.suggestedFilename()).toBe("laporan-belajarautomation.csv");
    const lines = readFileSync(await download.path(), "utf8").replace(/^﻿/, "").split("\r\n");
    expect(lines.slice(0, 4)).toEqual(["Bagian,Nama,Jumlah,Nominal", "Pengguna,Pengguna baru,3,", "Pengguna,Aktif 7 hari,2,", "Pengguna,Aktif 30 hari,5,"]);
    expect(lines).toContain("Course dimulai,QA Fundamental,3,");
    expect(lines).toContain("Course diselesaikan,QA Fundamental,1,");
    expect(lines).toContain("Konten terbit,Assertion Playwright,1,");
    expect(lines.some((line) => line.startsWith("Penjualan,"))).toBe(false);
  });

  test("tanpa data menampilkan keterangan kosong", async ({ page }) => {
    const reports = await openReports(page, null);
    await expect(reports.stat("Pengguna baru (sepanjang waktu)")).toHaveText("0");
    await expect(page.getByText("Belum ada course pada rentang ini.")).toBeVisible();
    await expect(page.getByText("Belum ada konten terbit pada rentang ini.")).toBeVisible();
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test.describe(`aksesibilitas mode ${colorScheme === "light" ? "terang" : "gelap"}`, () => {
      test.use({ colorScheme });

      test("laporan tanpa pelanggaran critical dan serious", async ({ page }) => {
        await openReports(page);
        const { violations } = await new AxeBuilder({ page }).analyze();
        expect(violations.filter((item) => ["critical", "serious"].includes(item.impact ?? "")).map((item) => item.id)).toEqual([]);
      });
    });
  }
});
