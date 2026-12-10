import { APIRequestContext, Page } from "@playwright/test";

import { MockContentSeed } from "../fixtures/contentMock";
import { expect, test } from "../fixtures/auth";
import { MOCK_TOTP_CODE, MockAccount, mockSupabase, signInWithMock, SUPABASE_TEST_URL, uniqueMockAccount } from "../fixtures/supabaseMock";

// Admin dengan akun sungguhan di Semua Konten (Panduan Backend Konten B, PR 5): tugaskan Reviewer,
// Terbitkan, dan Tarik dari website lewat fungsi database, lalu blog membaca artikel database dan
// disegarkan oleh Server Action revalidateBlog.

const ADMIN: MockAccount = uniqueMockAccount({ name: "Admin Utama", roles: ["student", "admin"], factors: [{ id: "faktor-admin", status: "verified" }] });
const CREATOR = { id: "00000000-0000-4000-8000-00000000c501", name: "Citra Penulis", roles: ["student", "creator"] };
const REVIEWER = { id: "00000000-0000-4000-8000-00000000c502", name: "Rina Reviewer", roles: ["student", "reviewer"] };

const BODY = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Mengapa locator penting" }] },
    { type: "paragraph", content: [{ type: "text", text: "Locator yang stabil membuat test tidak mudah gagal." }] },
  ],
};
const item = (seed: Partial<MockContentSeed> & Pick<MockContentSeed, "id" | "judul" | "status">): MockContentSeed => ({
  author_id: CREATOR.id,
  ringkasan: "Ringkasan artikel.",
  kategori: "Automation Testing",
  sampul_path: `${CREATOR.id}/${seed.id}/sampul.webp`,
  body: BODY,
  submission_count: 1,
  submitted_at: "2026-12-05T03:00:00Z",
  ...seed,
});

async function openContents(page: Page, contents: MockContentSeed[], agreements: string[] = [CREATOR.id]) {
  const mock = await mockSupabase(page, { accounts: [ADMIN], people: [CREATOR, REVIEWER], contents, agreements });
  await signInWithMock(page, ADMIN, "/admin");
  await page.goto("/admin/konten");
  await page.getByLabel("Kode 6 digit").fill(MOCK_TOTP_CODE);
  await page.getByRole("button", { name: "Verifikasi" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Semua Konten" })).toBeVisible();
  return mock;
}

const row = (page: Page, title: string) => page.getByRole("main").getByRole("row").filter({ hasText: title }).or(page.getByRole("main").getByRole("listitem").filter({ hasText: title }));
const action = (page: Page, title: string, name: string) => row(page, title).getByRole("button", { name, exact: true });

// Artikel terbit di server Supabase tiruan, dibaca halaman blog dari server Next.js.
async function seedBlogArticle(request: APIRequestContext, slug: string, judul: string) {
  await request.post(`${SUPABASE_TEST_URL}/__test/blog-articles`, {
    data: {
      slug,
      judul,
      ringkasan: "Artikel dari database.",
      kategori: "Automation Testing",
      sampul_path: "",
      ajakan: null,
      sumber: [{ title: "Dokumentasi Playwright", url: "https://playwright.dev/docs/locators" }],
      body: BODY,
      author_name: CREATOR.name,
      published_at: "2026-12-06T03:00:00Z",
      updated_at: "2026-12-06T03:00:00Z",
    },
  });
}

test.describe("Admin: Semua Konten akun sungguhan", () => {
  test("menugaskan Reviewer untuk konten yang menunggu review", async ({ page }) => {
    const mock = await openContents(page, [item({ id: "00000000-0000-4000-8000-00000000d501", judul: "Artikel Menunggu", status: "menunggu-review" })]);

    await expect(row(page, "Artikel Menunggu")).toContainText("Citra Penulis");
    await action(page, "Artikel Menunggu", "Tugaskan Reviewer").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("combobox", { name: "Reviewer" })).toHaveValue(REVIEWER.id);
    await dialog.getByRole("button", { name: "Tugaskan" }).click();

    await expect(dialog).toBeHidden();
    await expect(row(page, "Artikel Menunggu")).toContainText("Rina Reviewer");
    expect(mock.content.contents[0].reviewer_id).toBe(REVIEWER.id);
  });

  test("Creator dan Reviewer tanpa nama tampilan tetap dapat dikenali dan dipilih", async ({ page }) => {
    // Akun yang dibuat dari dashboard Supabase belum punya nama tampilan.
    const nameless = { creator: "ab120000-0000-4000-8000-00000000c503", reviewer: "cd340000-0000-4000-8000-00000000c504" };
    const mock = await mockSupabase(page, {
      accounts: [ADMIN],
      people: [
        { id: nameless.creator, name: "", roles: ["student", "creator"] },
        { id: nameless.reviewer, name: "", roles: ["student", "reviewer"] },
      ],
      contents: [item({ id: "00000000-0000-4000-8000-00000000d505", author_id: nameless.creator, judul: "Artikel Tanpa Nama", status: "menunggu-review" })],
    });
    await signInWithMock(page, ADMIN, "/admin");
    await page.goto("/admin/konten");
    await page.getByLabel("Kode 6 digit").fill(MOCK_TOTP_CODE);
    await page.getByRole("button", { name: "Verifikasi" }).click();

    await expect(row(page, "Artikel Tanpa Nama")).toContainText("Tanpa nama (ab12)");
    await action(page, "Artikel Tanpa Nama", "Tugaskan Reviewer").click();
    const reviewer = page.getByRole("dialog").getByRole("combobox", { name: "Reviewer" });
    await expect(reviewer.getByRole("option")).toHaveText(["Tanpa nama (cd34)"]);
    await page.getByRole("dialog").getByRole("button", { name: "Tugaskan" }).click();

    await expect(page.getByRole("dialog")).toBeHidden();
    expect(mock.content.contents[0].reviewer_id).toBe(nameless.reviewer);
  });

  test("menerbitkan dengan slug dari judul yang tidak bentrok dengan artikel file", async ({ page }) => {
    // Slug "locator-playwright-best-practice" sudah dipakai artikel file di content/blog.
    const mock = await openContents(page, [item({ id: "00000000-0000-4000-8000-00000000d502", judul: "Locator Playwright Best Practice", status: "disetujui", reviewer_id: REVIEWER.id })]);

    await action(page, "Locator Playwright Best Practice", "Terbitkan").click();
    await page.getByRole("dialog").getByRole("button", { name: "Terbitkan" }).click();

    await expect(row(page, "Locator Playwright Best Practice")).toContainText("Terbit");
    expect(mock.content.contents[0]).toMatchObject({ status: "terbit", slug: "locator-playwright-best-practice-2" });
  });

  test("terbit terkunci tanpa kesepakatan Creator", async ({ page }) => {
    await openContents(page, [item({ id: "00000000-0000-4000-8000-00000000d503", judul: "Artikel Tanpa Kesepakatan", status: "disetujui" })], []);

    await expect(row(page, "Artikel Tanpa Kesepakatan")).toContainText("Terkunci: Creator belum punya kesepakatan.");
    await expect(action(page, "Artikel Tanpa Kesepakatan", "Terbitkan")).toBeDisabled();
  });

  test("artikel database tampil di blog, lalu hilang setelah ditarik dari website", async ({ page, request }) => {
    const slug = `artikel-database-${Date.now()}`;
    await seedBlogArticle(request, slug, "Artikel dari Database");

    await page.goto(`/blog/${slug}`);
    await expect(page.getByRole("heading", { level: 1, name: "Artikel dari Database" })).toBeVisible();
    await expect(page.getByRole("main")).toContainText("Locator yang stabil membuat test tidak mudah gagal.");
    await expect(page.getByRole("main")).toContainText("Citra Penulis");

    const mock = await openContents(page, [item({ id: "00000000-0000-4000-8000-00000000d504", judul: "Artikel dari Database", status: "terbit", slug, published_at: "2026-12-06T03:00:00Z" })]);
    // Database tidak lagi menampilkannya setelah ditarik; cache blog disegarkan oleh revalidateBlog.
    await request.delete(`${SUPABASE_TEST_URL}/__test/blog-articles?slug=${slug}`);

    await action(page, "Artikel dari Database", "Tarik dari website").click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Alasan penarikan").fill("Data sudah usang.");
    await dialog.getByRole("button", { name: "Tarik dari website" }).click();

    await expect(row(page, "Artikel dari Database")).toContainText("Draf");
    expect(mock.content.notes.map((note) => [note.isi, note.released])).toEqual([["Data sudah usang.", true]]);

    await page.goto(`/blog/${slug}`);
    await expect(page.getByRole("heading", { level: 1, name: "Artikel tidak ditemukan" })).toBeVisible();
  });
});
