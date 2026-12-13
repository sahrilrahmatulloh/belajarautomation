import { Page } from "@playwright/test";

import { MockContentSeed, MockNoteSeed } from "../fixtures/contentMock";
import { expect, test } from "../fixtures/auth";
import { MockAccount, mockSupabase, signInWithMock, uniqueMockAccount } from "../fixtures/supabaseMock";
import { ReviewPageObject, ReviewQueuePageObject } from "../pages/ReviewerPages";

// Reviewer dengan akun sungguhan (Panduan Backend Konten B, PR 4): antrean dari database lewat
// RLS, keputusan lewat fungsi review_*, dan nama Creator dari content_people.

const REVIEWER: MockAccount = uniqueMockAccount({ name: "Rina Reviewer", roles: ["student", "reviewer"] });
const CREATOR = { id: "00000000-0000-4000-8000-00000000f001", name: "Citra Penulis" };
const OTHER_REVIEWER = "00000000-0000-4000-8000-00000000f002";

const BODY = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Isi artikel untuk direview." }] }] };
const waiting = (seed: Partial<MockContentSeed> & Pick<MockContentSeed, "id" | "judul">): MockContentSeed => ({
  author_id: CREATOR.id,
  status: "menunggu-review",
  ringkasan: "Ringkasan.",
  kategori: "Automation Testing",
  sampul_path: `${CREATOR.id}/${seed.id}/sampul.webp`,
  body: BODY,
  submission_count: 1,
  submitted_at: "2026-12-05T03:00:00Z",
  ...seed,
});

async function openAsReviewer(page: Page, options: { contents?: MockContentSeed[]; notes?: MockNoteSeed[] } = {}) {
  const mock = await mockSupabase(page, { accounts: [REVIEWER], people: [CREATOR], ...options });
  await signInWithMock(page, REVIEWER, "/reviewer");
  return mock;
}

test.describe("Reviewer akun sungguhan", () => {
  test("mengambil konten dari antrean, mengelola catatan, lalu meminta revisi", async ({ page }) => {
    const id = "00000000-0000-4000-8000-00000000a101";
    const mock = await openAsReviewer(page, {
      contents: [
        waiting({ id, judul: "Artikel Antrean" }),
        // Draf Creator tidak masuk antrean.
        { id: "00000000-0000-4000-8000-00000000a102", author_id: CREATOR.id, judul: "Draf Rahasia", status: "draf" },
      ],
    });
    const queue = new ReviewQueuePageObject(page);
    await queue.goto();
    await queue.tab(/^Belum ditugaskan/).click();

    await expect(queue.row("Artikel Antrean")).toContainText("Citra Penulis");
    await expect(page.getByRole("main")).not.toContainText("Draf Rahasia");

    await queue.row("Artikel Antrean").getByRole("button", { name: "Ambil untuk review" }).click();
    await expect.poll(() => mock.content.contents[0].reviewer_id).toBe(REVIEWER.id);

    const review = new ReviewPageObject(page);
    await review.goto(id);
    await expect(review.panel).toContainText("Citra Penulis");

    // Catatan yang belum dikirim bisa dihapus.
    await review.writeNote("Catatan umum", "Catatan keliru.");
    await expect(review.newNotes).toHaveCount(1);
    await review.newNotes.first().getByRole("button", { name: /^Hapus catatan/ }).click();
    await expect(review.newNotes).toHaveCount(0);

    await review.writeNote("Catatan umum", "Tambahkan contoh kode.");
    await expect(review.newNotes).toHaveCount(1);
    await review.requestRevision.click();
    await review.dialog.getByRole("button", { name: "Minta Revisi" }).click();

    await expect(page).toHaveURL("/reviewer/antrean");
    expect(mock.content.contents[0].status).toBe("perlu-revisi");
    expect(mock.content.notes.map((note) => [note.isi, note.released])).toEqual([["Tambahkan contoh kode.", true]]);
    expect(mock.content.events.map((event) => event.action)).toEqual(["ambil", "minta-revisi"]);
  });

  test("menyetujui kiriman ulang setelah checklist lengkap", async ({ page }) => {
    const id = "00000000-0000-4000-8000-00000000a201";
    const mock = await openAsReviewer(page, {
      contents: [waiting({ id, judul: "Artikel Kiriman Ulang", reviewer_id: REVIEWER.id, submission_count: 2 })],
      notes: [{ id: "00000000-0000-4000-8000-00000000b201", content_id: id, isi: "Perbaiki sumber.", reviewer_id: REVIEWER.id, creator_reply: "Sudah saya perbaiki.", marked_fixed: true }],
    });
    const review = new ReviewPageObject(page);
    await review.goto(id);

    await expect(review.previousNotes).toHaveCount(1);
    await expect(review.previousNotes.first()).toContainText("Balasan Creator: Sudah saya perbaiki.");
    await expect(review.approve).toBeDisabled();

    await review.checkAll();
    await review.approve.click();
    await review.dialog.getByRole("button", { name: "Setujui" }).click();

    await expect(page).toHaveURL("/reviewer/antrean");
    expect(mock.content.contents[0].status).toBe("disetujui");
    expect(mock.content.notes[0].resolved).toBe(true);
  });

  test("konten yang sudah diambil Reviewer lain ditolak database dengan pesan Bahasa Indonesia", async ({ page }) => {
    const id = "00000000-0000-4000-8000-00000000a301";
    const mock = await openAsReviewer(page, { contents: [waiting({ id, judul: "Artikel Rebutan" })] });
    const review = new ReviewPageObject(page);
    await review.goto(id);
    await expect(page.getByRole("button", { name: "Ambil untuk review" })).toBeVisible();

    // Reviewer lain mengambilnya lebih dulu.
    mock.content.contents[0].reviewer_id = OTHER_REVIEWER;
    await page.getByRole("button", { name: "Ambil untuk review" }).click();

    await expect(page.getByRole("alert").filter({ hasText: "Konten ini sudah diambil Reviewer lain." })).toBeVisible();
    expect(mock.content.contents[0].reviewer_id).toBe(OTHER_REVIEWER);
  });
});
