import AxeBuilder from "@axe-core/playwright";
import { Page } from "@playwright/test";

import { expect, test } from "../fixtures/auth";
import { notification } from "../fixtures/notify";
import { MOCK_TOTP_CODE, MockAccount, MockPublicUser, mockSupabase, signInWithMock, uniqueMockAccount } from "../fixtures/supabaseMock";

// Peran dan kesepakatan Creator untuk akun sungguhan (PRD FR-16 C), oleh Admin yang sudah lolos
// verifikasi dua langkah. Panduan Backend Konten Bagian B, PR 2.

const ADMIN: MockAccount = uniqueMockAccount({ roles: ["student", "admin"], factors: [{ id: "faktor-admin", status: "verified" }] });
const SARI: MockPublicUser = { id: "00000000-0000-4000-8000-0000000000b1", username: "sari_qa", name: "Sari Wulandari", totalXp: 1200 };

async function openUser(page: Page, name: string) {
  await mockSupabase(page, { accounts: [ADMIN], others: [SARI] });
  await signInWithMock(page, ADMIN, "/admin");
  await page.goto("/admin/pengguna");
  await page.getByLabel("Kode 6 digit").fill(MOCK_TOTP_CODE);
  await page.getByRole("button", { name: "Verifikasi" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Pengguna dan Peran" })).toBeVisible();
  await page.getByRole("link", { name: `Lihat detail ${name}` }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

async function changeRole(page: Page, button: string, confirm: string, reason: string) {
  await page.getByRole("button", { name: button, exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Alasan").fill(reason);
  await dialog.getByRole("button", { name: confirm }).click();
}

const roles = (page: Page) => page.getByRole("list", { name: "Peran pengguna" });
const agreementSection = (page: Page) => page.getByRole("region", { name: "Kesepakatan Creator" });

test.describe("Admin: peran dan kesepakatan Creator akun sungguhan", () => {
  test("menambah peran Creator lalu mencatat kesepakatan", async ({ page }) => {
    await openUser(page, SARI.name);

    await expect(roles(page)).toContainText("CreatorTidak dimiliki");
    // Kesepakatan hanya untuk Creator.
    await expect(agreementSection(page)).toBeHidden();

    await changeRole(page, "Tambah Creator", "Tambah peran", "Penulis tamu blog");

    await expect(notification(page, "Peran Creator ditambahkan.")).toBeVisible();
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(roles(page)).toContainText("CreatorDimiliki");
    await expect(page.getByRole("button", { name: "Cabut Creator", exact: true })).toBeVisible();
    const history = page.getByRole("list", { name: "Riwayat peran" });
    await expect(history).toContainText("Tambah Creator");
    await expect(history).toContainText("Penulis tamu blog");

    const section = agreementSection(page);
    await expect(section).toContainText("Belum ada kesepakatan tercatat.");
    const form = section.getByRole("form", { name: "Catat kesepakatan" });
    const save = form.getByRole("button", { name: "Catat kesepakatan" });
    await expect(save).toBeDisabled();

    await form.getByLabel("Tanggal kesepakatan").fill("2026-11-20");
    await form.getByLabel("Tautan atau keterangan dokumen").fill("https://drive.contoh.id/kesepakatan-sari");
    await save.click();

    await expect(notification(page, "Kesepakatan Creator tercatat.")).toBeVisible();
    const agreements = section.getByRole("list", { name: "Riwayat kesepakatan" });
    await expect(agreements).toContainText("https://drive.contoh.id/kesepakatan-sari");
    await expect(agreements).toContainText("Berlaku");
    await expect(agreements).toContainText("Tanggal 20 November 2026");
    await expect(form.getByRole("button", { name: "Perbarui kesepakatan" })).toBeDisabled();

    // Daftar pengguna menampilkan peran baru.
    await page.getByRole("link", { name: "Kembali ke daftar pengguna" }).click();
    await expect(page.getByRole("main")).toContainText("Creator");
  });

  test("mencabut peran wajib beralasan dan tercatat di riwayat", async ({ page }) => {
    await openUser(page, SARI.name);
    await changeRole(page, "Tambah Reviewer", "Tambah peran", "Bantu review artikel");
    await expect(roles(page)).toContainText("ReviewerDimiliki");

    await page.getByRole("button", { name: "Cabut Reviewer", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Cabut peran Reviewer?" });
    await dialog.getByLabel("Alasan").fill("abc");
    await dialog.getByRole("button", { name: "Cabut peran" }).click();
    await expect(dialog.getByRole("alert")).toHaveText("Alasan wajib diisi, minimal 5 karakter.");

    await dialog.getByLabel("Alasan").fill("Masa bantu selesai");
    await dialog.getByRole("button", { name: "Cabut peran" }).click();

    await expect(notification(page, "Peran Reviewer dicabut.")).toBeVisible();
    await expect(roles(page)).toContainText("ReviewerTidak dimiliki");
    const history = page.getByRole("list", { name: "Riwayat peran" }).getByRole("listitem");
    await expect(history).toHaveCount(2);
    await expect(history.first()).toContainText("Cabut Reviewer");
    await expect(history.first()).toContainText("Masa bantu selesai");
  });

  test("Admin terakhir tidak bisa mencabut peran Admin", async ({ page }) => {
    await openUser(page, ADMIN.name);
    await changeRole(page, "Cabut Admin", "Cabut peran", "Uji pencabutan Admin");

    await expect(page.getByRole("dialog").getByRole("alert")).toHaveText("Peran Admin tidak bisa dicabut karena ini Admin terakhir.");
    await page.getByRole("button", { name: "Batal" }).click();
    await expect(roles(page)).toContainText("AdminDimiliki");
  });

  test("bagian peran dan kesepakatan tanpa pelanggaran aksesibilitas critical dan serious", async ({ page }) => {
    await openUser(page, SARI.name);
    await changeRole(page, "Tambah Creator", "Tambah peran", "Penulis tamu blog");
    await expect(agreementSection(page)).toBeVisible();

    const result = await new AxeBuilder({ page }).analyze();
    expect(result.violations.filter((item) => ["critical", "serious"].includes(item.impact ?? "")).map((item) => item.id)).toEqual([]);
  });
});
