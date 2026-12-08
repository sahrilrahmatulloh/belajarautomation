import { Page } from "@playwright/test";

import { MockContentSeed, MockNoteSeed } from "../fixtures/contentMock";
import { expect, test } from "../fixtures/auth";
import { MockAccount, mockSupabase, signInWithMock, uniqueMockAccount } from "../fixtures/supabaseMock";
import { ArticleEditorPage, CreatorContentsPage, RevisionPages } from "../pages/CreatorStudioPages";

// Creator dengan akun sungguhan (Panduan Backend Konten B, PR 3): data dari database lewat RLS,
// perubahan lewat fungsi database, dan gambar ke Storage content-images/<user>/<konten>/.

const CREATOR: MockAccount = uniqueMockAccount({ name: "Citra Penulis", roles: ["student", "creator"] });
// Pembuat catatan bawaan contentMock.
const REVIEWER = { id: "00000000-0000-4000-8000-00000000e001", name: "Rina Reviewer" };

const COMPLETE_BODY = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Isi artikel lengkap." }] }] };
const complete = (seed: MockContentSeed): MockContentSeed => ({
  ringkasan: "Ringkasan artikel.",
  kategori: "Automation Testing",
  sampul_path: `${CREATOR.id}/${seed.id}/sampul.webp`,
  body: COMPLETE_BODY,
  ...seed,
});

async function openAsCreator(page: Page, options: { contents?: MockContentSeed[]; notes?: MockNoteSeed[] } = {}) {
  const mock = await mockSupabase(page, { accounts: [CREATOR], people: [REVIEWER], ...options });
  await signInWithMock(page, CREATOR, "/creator");
  return mock;
}

test.describe("Creator akun sungguhan", () => {
  test("menulis artikel dengan sampul di Storage lalu mengirim untuk review", async ({ page, isMobile }) => {
    const mock = await openAsCreator(page);
    const editor = new ArticleEditorPage(page);
    await editor.goto();
    await expect(editor.heading).toBeVisible();
    await expect(page.getByRole("note").filter({ hasText: "Tersimpan di database DEV" })).toBeVisible();

    await editor.fillInfo({ title: "Strategi Locator yang Stabil", excerpt: "Cara memilih locator.", category: "Automation Testing" }, isMobile);
    await editor.typeBody("Gunakan getByRole terlebih dahulu.");
    await editor.checkAll();
    await editor.submit.click();

    await expect(page).toHaveURL("/creator/konten");
    const contents = new CreatorContentsPage(page);
    await expect(contents.entry("Strategi Locator yang Stabil")).toContainText("Menunggu Review");

    // Draf dibuat dulu agar gambar masuk ke folder kontennya; sampul tersimpan sebagai path.
    expect(mock.content.contents).toHaveLength(1);
    const [row] = mock.content.contents;
    expect(row).toMatchObject({ author_id: CREATOR.id, status: "menunggu-review", submission_count: 1, kategori: "Automation Testing" });
    expect(row.sampul_path).toMatch(new RegExp(`^${CREATOR.id}/${row.id}/[0-9a-f-]+\\.webp$`));
    expect([...mock.content.files.keys()]).toEqual([row.sampul_path]);
    expect(mock.content.events.map((event) => event.action)).toEqual(["buat", "kirim"]);
  });

  test("tarik kembali kiriman menjadi Draf, lalu menghapus drafnya", async ({ page }) => {
    const mock = await openAsCreator(page, {
      contents: [complete({ id: "00000000-0000-4000-8000-00000000c001", author_id: CREATOR.id, judul: "Artikel Ditarik", status: "menunggu-review", submission_count: 1 })],
    });
    const contents = new CreatorContentsPage(page);
    await contents.goto();

    await contents.entry("Artikel Ditarik").getByRole("button", { name: "Tarik kembali" }).click();
    await expect(contents.entry("Artikel Ditarik")).toContainText("Draf");
    expect(mock.content.contents[0].status).toBe("draf");

    await contents.entry("Artikel Ditarik").getByRole("button", { name: "Hapus" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Hapus" }).click();

    await expect(contents.entry("Artikel Ditarik")).toHaveCount(0);
    expect(mock.content.contents).toHaveLength(0);
  });

  test("membalas catatan, menandai diperbaiki, lalu mengirim ulang", async ({ page }) => {
    const contentId = "00000000-0000-4000-8000-00000000c002";
    const mock = await openAsCreator(page, {
      contents: [complete({ id: contentId, author_id: CREATOR.id, judul: "Artikel Direvisi", status: "perlu-revisi", submission_count: 1 })],
      notes: [
        { id: "00000000-0000-4000-8000-00000000d001", content_id: contentId, isi: "Tambahkan contoh kode." },
        { id: "00000000-0000-4000-8000-00000000d002", content_id: contentId, isi: "Perbaiki sumber." },
        // Catatan yang belum dikirim Reviewer tidak terlihat Creator.
        { id: "00000000-0000-4000-8000-00000000d003", content_id: contentId, isi: "Catatan rahasia", released: false },
      ],
    });
    const revision = new RevisionPages(page);
    await revision.goto(contentId);

    const main = page.getByRole("main");
    await expect(main).toContainText("Tambahkan contoh kode.");
    await expect(main).not.toContainText("Catatan rahasia");
    // Nama Reviewer dari content_people, karena profil orang lain tidak dapat dibaca langsung.
    await expect(main).toContainText("Rina Reviewer ·");

    await revision.replies.first().fill("Contoh kode sudah ditambahkan.");
    await revision.replies.first().blur();
    await expect.poll(() => mock.content.notes[0].creator_reply).toBe("Contoh kode sudah ditambahkan.");

    // Centang berubah setelah database menyimpan, jadi diklik lalu ditunggu.
    for (const index of [0, 1]) {
      await revision.fixedBoxes.nth(index).click();
      await expect(revision.fixedBoxes.nth(index)).toBeChecked();
      expect(mock.content.notes[index].marked_fixed).toBe(true);
    }

    await revision.resubmit.click();

    await expect.poll(() => mock.content.contents[0].status).toBe("menunggu-review");
    expect(mock.content.contents[0].submission_count).toBe(2);
  });

  test("draf yang pernah terbit ditolak database saat dihapus, dengan pesan Bahasa Indonesia", async ({ page }) => {
    const mock = await openAsCreator(page, {
      contents: [complete({ id: "00000000-0000-4000-8000-00000000c003", author_id: CREATOR.id, judul: "Artikel Pernah Terbit", status: "draf", published_at: "2026-11-20T03:00:00Z" })],
    });
    const contents = new CreatorContentsPage(page);
    await contents.goto();

    await contents.entry("Artikel Pernah Terbit").getByRole("button", { name: "Hapus" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Hapus" }).click();

    await expect(page.getByRole("main")).toContainText("Konten yang pernah terbit tidak dapat dihapus.");
    await expect(contents.entry("Artikel Pernah Terbit")).toHaveCount(1);
    expect(mock.content.contents).toHaveLength(1);
  });
});
