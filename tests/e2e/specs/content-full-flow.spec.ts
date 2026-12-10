import { Page } from "@playwright/test";

import { expect, test } from "../fixtures/auth";
import { MOCK_TOTP_CODE, MockAccount, mockSupabase, signInWithMock, SUPABASE_TEST_URL, uniqueMockAccount } from "../fixtures/supabaseMock";
import { DashboardPage } from "../pages/DashboardPage";
import { ArticleEditorPage, CreatorContentsPage, RevisionPages } from "../pages/CreatorStudioPages";
import { ReviewPageObject } from "../pages/ReviewerPages";

// Alur konten penuh dengan akun sungguhan (Panduan Backend Konten B, PR 6): Creator menulis dan
// mengirim, Admin menugaskan Reviewer, Reviewer meminta revisi, Creator memperbaiki dan mengirim
// ulang, Reviewer menyetujui, Admin menerbitkan, artikel tampil di daftar dan halaman blog, lalu
// Admin menariknya dan artikel kembali menjadi Draf milik Creator.
//
// Spec ini berjalan di project "alur-konten" setelah semua test lain (playwright.config.ts), karena
// daftar /blog ikut memuat artikel database dan akan mengubah jumlah artikel yang diperiksa blog.spec.

// Ketiga akun memakai email uji yang sama (popup promosi dimatikan fixture) dan dibedakan lewat password.
const CREATOR: MockAccount = uniqueMockAccount({ name: "Citra Penulis", password: "password-creator", roles: ["student", "creator"] });
const REVIEWER: MockAccount = uniqueMockAccount({ name: "Rina Reviewer", password: "password-reviewer", roles: ["student", "reviewer"] });
const ADMIN: MockAccount = uniqueMockAccount({ name: "Admin Utama", password: "password-admin", roles: ["student", "admin"], factors: [{ id: "faktor-admin", status: "verified" }] });

async function switchAccount(page: Page, account: MockAccount, home: string) {
  await new DashboardPage(page).logout();
  await expect(page).toHaveURL("/login");
  await signInWithMock(page, account, home);
}

async function openAdminContents(page: Page) {
  await switchAccount(page, ADMIN, "/admin");
  await page.goto("/admin/konten");
  await page.getByLabel("Kode 6 digit").fill(MOCK_TOTP_CODE);
  await page.getByRole("button", { name: "Verifikasi" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Semua Konten" })).toBeVisible();
}

const adminRow = (page: Page, title: string) => page.getByRole("main").getByRole("row").filter({ hasText: title });

test.describe("Alur konten penuh akun sungguhan", () => {
  test("dari tulisan Creator sampai terbit di blog, lalu ditarik kembali", async ({ page, request }) => {
    test.slow();
    const stamp = Date.now();
    const title = `Alur Konten Penuh ${stamp}`;
    const slug = `alur-konten-penuh-${stamp}`;
    const mock = await mockSupabase(page, { accounts: [CREATOR, REVIEWER, ADMIN], agreements: [CREATOR.id] });

    // 1. Creator menulis lalu mengirim untuk review.
    await signInWithMock(page, CREATOR, "/creator");
    const editor = new ArticleEditorPage(page);
    await editor.goto();
    await editor.fillInfo({ title, excerpt: "Artikel uji alur penuh.", category: "Automation Testing" }, false);
    await editor.typeBody("Gunakan getByRole terlebih dahulu.");
    await editor.checkAll();
    await editor.submit.click();
    await expect(page).toHaveURL("/creator/konten");
    await expect(new CreatorContentsPage(page).entry(title)).toContainText("Menunggu Review");
    const contentId = mock.content.contents[0].id;

    // 2. Admin menugaskan Reviewer.
    await openAdminContents(page);
    await adminRow(page, title).getByRole("button", { name: "Tugaskan Reviewer", exact: true }).click();
    await expect(page.getByRole("dialog").getByRole("combobox", { name: "Reviewer" })).toHaveValue(REVIEWER.id);
    await page.getByRole("dialog").getByRole("button", { name: "Tugaskan" }).click();
    await expect(adminRow(page, title)).toContainText("Rina Reviewer");

    // 3. Reviewer meminta revisi dengan satu catatan.
    await switchAccount(page, REVIEWER, "/reviewer");
    const review = new ReviewPageObject(page);
    await review.goto(contentId);
    await expect(review.panel).toContainText("Citra Penulis");
    await review.writeNote("Catatan umum", "Tambahkan contoh kode.");
    await expect(review.newNotes).toHaveCount(1);
    await review.requestRevision.click();
    await review.dialog.getByRole("button", { name: "Minta Revisi" }).click();
    await expect(page).toHaveURL("/reviewer/antrean");

    // 4. Creator membalas, menandai diperbaiki, lalu mengirim ulang.
    await switchAccount(page, CREATOR, "/creator");
    const revision = new RevisionPages(page);
    await revision.goto(contentId);
    await expect(page.getByRole("main")).toContainText("Tambahkan contoh kode.");
    await revision.replies.first().fill("Contoh kode sudah ditambahkan.");
    await revision.replies.first().blur();
    await expect.poll(() => mock.content.notes[0].creator_reply).toBe("Contoh kode sudah ditambahkan.");
    await revision.fixedBoxes.first().click();
    await expect(revision.fixedBoxes.first()).toBeChecked();
    await revision.resubmit.click();
    await expect.poll(() => mock.content.contents[0].status).toBe("menunggu-review");

    // 5. Reviewer menyetujui kiriman ulang.
    await switchAccount(page, REVIEWER, "/reviewer");
    await review.goto(contentId);
    await expect(review.previousNotes.first()).toContainText("Balasan Creator: Contoh kode sudah ditambahkan.");
    await review.checkAll();
    await review.approve.click();
    await review.dialog.getByRole("button", { name: "Setujui" }).click();
    await expect(page).toHaveURL("/reviewer/antrean");

    // 6. Admin menerbitkan. Database tiruan di sisi server Next.js diisi artikel yang sama, karena
    // database tiruan browser tidak terlihat oleh server; Terbitkan menyegarkan cache blog.
    await request.post(`${SUPABASE_TEST_URL}/__test/blog-articles`, {
      data: {
        slug,
        judul: title,
        ringkasan: "Artikel uji alur penuh.",
        kategori: "Automation Testing",
        sampul_path: "",
        ajakan: null,
        sumber: [],
        body: mock.content.contents[0].body,
        author_name: CREATOR.name,
        published_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        listed: true,
      },
    });
    await openAdminContents(page);
    await adminRow(page, title).getByRole("button", { name: "Terbitkan", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Terbitkan" }).click();
    await expect(adminRow(page, title)).toContainText("Terbit");
    expect(mock.content.contents[0]).toMatchObject({ status: "terbit", slug });

    // 7. Artikel tampil di daftar blog dan halaman detailnya.
    await page.goto("/blog");
    await page.getByRole("main").getByRole("link", { name: title }).first().click();
    await expect(page).toHaveURL(`/blog/${slug}`);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(page.getByRole("main")).toContainText("Gunakan getByRole terlebih dahulu.");

    // 8. Admin menarik dari website; artikel hilang dari blog dan kembali menjadi Draf.
    await request.delete(`${SUPABASE_TEST_URL}/__test/blog-articles?slug=${slug}`);
    await openAdminContents(page);
    await adminRow(page, title).getByRole("button", { name: "Tarik dari website", exact: true }).click();
    await page.getByRole("dialog").getByLabel("Alasan penarikan").fill("Perlu pembaruan data.");
    await page.getByRole("dialog").getByRole("button", { name: "Tarik dari website" }).click();
    await expect(adminRow(page, title)).toContainText("Draf");

    await page.goto("/blog");
    await expect(page.getByRole("main").getByRole("link", { name: title })).toHaveCount(0);
    await page.goto(`/blog/${slug}`);
    await expect(page.getByRole("heading", { level: 1, name: "Artikel tidak ditemukan" })).toBeVisible();

    await switchAccount(page, CREATOR, "/creator");
    await new CreatorContentsPage(page).goto();
    await expect(new CreatorContentsPage(page).entry(title)).toContainText("Draf");
    expect(mock.content.events.map((event) => event.action)).toEqual([
      "buat",
      "kirim",
      "tugaskan",
      "minta-revisi",
      "kirim-ulang",
      "setujui",
      "terbitkan",
      "tarik-website",
    ]);
  });
});
