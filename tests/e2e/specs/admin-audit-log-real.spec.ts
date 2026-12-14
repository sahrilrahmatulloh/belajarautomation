import AxeBuilder from "@axe-core/playwright";
import { Page } from "@playwright/test";

import { waitForEntranceAnimations } from "../fixtures/animations";
import { expect, test } from "../fixtures/auth";
import { notification } from "../fixtures/notify";
import { MOCK_TOTP_CODE, MockAccount, MockPublicUser, mockSupabase, signInWithMock, uniqueMockAccount } from "../fixtures/supabaseMock";

// Log Aktivitas Admin akun sungguhan (PRD FR-16 J): aksi Admin dari database dengan waktu, Admin,
// aksi, target, dan alasan; pencarian dan filter; hanya bisa dibaca.

const ADMIN: MockAccount = uniqueMockAccount({ name: "Admin Utama", roles: ["student", "admin"], factors: [{ id: "faktor-admin", status: "verified" }] });
const SARI: MockPublicUser = { id: "00000000-0000-4000-8000-0000000000c1", username: "sari_qa", name: "Sari Wulandari", totalXp: 1200 };
const BUDI: MockPublicUser = { id: "00000000-0000-4000-8000-0000000000c2", username: "budi_test", name: "Budi Santoso", totalXp: 40 };

async function openVerifiedAdmin(page: Page, path = "/admin/pengguna") {
  await mockSupabase(page, { accounts: [ADMIN], others: [SARI, BUDI] });
  await signInWithMock(page, ADMIN, "/admin");
  await page.goto(path);
  await page.getByLabel("Kode 6 digit").fill(MOCK_TOTP_CODE);
  await page.getByRole("button", { name: "Verifikasi" }).click();
}

async function openUser(page: Page, name: string) {
  await page.goto("/admin/pengguna");
  await page.getByRole("link", { name: `Lihat detail ${name}` }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

// Tiga aksi Admin: koreksi XP dan membership untuk Sari, peran Creator untuk Budi.
async function recordActions(page: Page) {
  await expect(page.getByRole("heading", { level: 1, name: "Pengguna dan Peran" })).toBeVisible();
  await openUser(page, SARI.name);
  const xp = page.getByRole("form", { name: "Koreksi XP" });
  await xp.getByLabel("Jumlah XP").fill("500");
  await xp.getByLabel("Alasan").fill("Kompensasi bug kuis");
  await xp.getByRole("button", { name: "Simpan koreksi" }).click();
  await expect(notification(page, "XP dikoreksi. Total sekarang 1.700 XP.")).toBeVisible();

  const grant = page.getByRole("form", { name: "Berikan membership" });
  await grant.getByLabel("Paket").selectOption("premium");
  await grant.getByLabel("Durasi").selectOption({ label: "30 hari" });
  await grant.getByLabel("Alasan").fill("Hadiah penguji UAT");
  await grant.getByRole("button", { name: "Berikan membership" }).click();
  await expect(notification(page, "Membership Premium diberikan.")).toBeVisible();

  await openUser(page, BUDI.name);
  await page.getByRole("button", { name: "Tambah Creator", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Alasan").fill("Penulis tamu blog");
  await dialog.getByRole("button", { name: "Tambah peran" }).click();
  await expect(notification(page, "Peran Creator ditambahkan.")).toBeVisible();
}

const table = (page: Page) => page.getByRole("main");

test.describe("Admin: Log Aktivitas akun sungguhan", () => {
  test("log kosong menampilkan keterangan", async ({ page }) => {
    await openVerifiedAdmin(page, "/admin/log");
    await expect(page.getByRole("heading", { level: 1, name: "Log Aktivitas Admin" })).toBeVisible();
    await expect(table(page)).toContainText("Belum ada aktivitas Admin.");
    // Tidak ada tombol ubah atau hapus, dan tidak ada label simulasi.
    await expect(table(page).getByRole("button", { name: /hapus|ubah/i })).toHaveCount(0);
    await expect(table(page)).not.toContainText("Simulasi");
  });

  test("aksi Admin tercatat dengan waktu, Admin, target, dan alasan, lalu dapat dicari dan difilter", async ({ page }) => {
    await openVerifiedAdmin(page);
    await recordActions(page);

    await page.goto("/admin");
    await page.getByRole("link", { name: "Lihat semua log" }).click();
    await expect(page).toHaveURL("/admin/log");
    await expect(page.getByRole("heading", { level: 1, name: "Log Aktivitas Admin" })).toBeVisible();

    const view = page.getByRole("button", { name: /^Lihat rincian / });
    // Tabel desktop atau kartu mobile; yang tersembunyi tidak dihitung.
    await expect(view).toHaveCount(3);
    // Terbaru di atas.
    await expect(view.first()).toHaveAccessibleName("Lihat rincian Tambah peran: Budi Santoso");
    await expect(table(page)).toContainText("Kompensasi bug kuis");
    await expect(table(page)).toContainText("Hadiah penguji UAT");
    await expect(table(page)).toContainText("Penulis tamu blog");

    // Pencarian.
    await page.getByLabel("Cari log").fill("hadiah");
    await expect(page).toHaveURL(/q=hadiah/);
    await expect(view).toHaveCount(1);
    await expect(view.first()).toHaveAccessibleName("Lihat rincian Beri membership: Sari Wulandari");
    await page.getByLabel("Cari log").fill("");

    // Filter jenis aksi dan Admin.
    await page.getByLabel("Filter jenis aksi").selectOption({ label: "Koreksi XP" });
    await expect(page).toHaveURL(/aksi=xp_correction/);
    await expect(view).toHaveCount(1);
    await expect(view.first()).toHaveAccessibleName("Lihat rincian Koreksi XP: Sari Wulandari");
    await page.getByLabel("Filter Admin").selectOption({ label: "Admin Utama" });
    await expect(view).toHaveCount(1);

    // Rentang tanggal di masa lalu tidak memuat log hari ini.
    await page.getByLabel("Sampai tanggal").fill("2026-01-01");
    await expect(table(page)).toContainText("Tidak ada log yang cocok.");
    await page.getByLabel("Sampai tanggal").fill("");

    // Rincian dalam kalimat.
    await view.first().click();
    const dialog = page.getByRole("dialog", { name: "Koreksi XP: Sari Wulandari" });
    await expect(dialog).toContainText("Admin Utama");
    await expect(dialog).toContainText("Kompensasi bug kuis");
    await expect(dialog).toContainText("+500 XP");
    await expect(dialog).toContainText("1.700 XP");
  });

  test("target membuka detail pengguna", async ({ page }) => {
    await openVerifiedAdmin(page);
    await recordActions(page);
    await page.goto("/admin/log?aksi=role_add");

    await page.getByRole("link", { name: "Budi Santoso" }).first().click();
    await expect(page).toHaveURL(`/admin/pengguna/${BUDI.id}`);
    await expect(page.getByRole("heading", { level: 1, name: BUDI.name })).toBeVisible();
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test.describe(`aksesibilitas mode ${colorScheme === "light" ? "terang" : "gelap"}`, () => {
      test.use({ colorScheme });

      test("daftar dan rincian log tanpa pelanggaran critical dan serious", async ({ page }) => {
        await openVerifiedAdmin(page);
        await recordActions(page);
        await page.goto("/admin/log");
        await expect(page.getByRole("button", { name: /^Lihat rincian / })).toHaveCount(3);

        const serious = async () =>
          (await new AxeBuilder({ page }).analyze()).violations.filter((item) => ["critical", "serious"].includes(item.impact ?? "")).map((item) => item.id);
        expect(await serious()).toEqual([]);

        await page.getByRole("button", { name: /^Lihat rincian / }).first().click();
        await expect(page.getByRole("dialog")).toBeVisible();
        // Dialog memudar masuk; kontras baru dinilai setelah animasinya selesai.
        await waitForEntranceAnimations(page);
        expect(await serious()).toEqual([]);
      });
    });
  }
});
