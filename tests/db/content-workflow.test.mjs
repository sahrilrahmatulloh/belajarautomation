// Test SQL alur konten (supabase/migrations/20261208090000_content_workflow.sql).
// Acuan: docs/PANDUAN_BACKEND_KONTEN.md B1 (tabel transisi), B4 (aturan akses), B10 (risiko).
// Jalankan: npm run test:db
import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { as, asAdmin, createDatabase, createUser, fails } from "./setup.mjs";

const CREATOR_CHECKLIST = ["kode", "sumber", "bahasa", "tanpa-video"];
const REVIEWER_CHECKLIST = ["akurasi", "kode", "sumber", "bahasa", "video"];

const COMPLETE = {
  judul: "Belajar Locator Playwright",
  ringkasan: "Cara memilih locator yang stabil.",
  kategori: "Playwright",
  sampul: "content-images/sampul.webp",
  body: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Isi artikel." }] }] },
  videos: [{ id: "dQw4w9WgXcQ", judul: "Video", channel: "Kanal", durasi: "5:00", bahasa: "id", embed: true, alasan: "Rahasia Reviewer" }],
};

let db;
let admin, admin2, creator, creator2, reviewer, reviewer2, reader;

const one = async (promise) => (await promise).rows[0];

// Satu konten sampai tahap tertentu, dipakai beberapa test.
async function draft(owner = creator, input = COMPLETE) {
  return one(as(db, owner, "select * from content_create_draft($1)", [input]));
}
async function submitted(owner = creator) {
  const item = await draft(owner);
  await as(db, owner, "select content_submit($1, $2)", [item.id, CREATOR_CHECKLIST]);
  return item;
}
async function approved(owner = creator) {
  const item = await submitted(owner);
  await as(db, reviewer, "select review_claim($1)", [item.id]);
  await as(db, reviewer, "select review_approve($1, $2)", [item.id, REVIEWER_CHECKLIST]);
  return item;
}
async function published(slug, owner = creator) {
  const item = await approved(owner);
  await asAdmin(db, admin, "select admin_publish($1, $2)", [item.id, slug]);
  return item;
}
const status = async (id) => (await one(db.query("select status from content_items where id = $1", [id]))).status;

before(async () => {
  db = await createDatabase();
  admin = await createUser(db, "admin", ["admin"]);
  admin2 = await createUser(db, "admin2", ["admin"]);
  creator = await createUser(db, "creator", ["creator"]);
  creator2 = await createUser(db, "creator2", ["creator"]);
  // Reviewer yang juga Creator, untuk menguji larangan me-review tulisan sendiri.
  reviewer = await createUser(db, "reviewer", ["reviewer", "creator"]);
  reviewer2 = await createUser(db, "reviewer2", ["reviewer"]);
  reader = await createUser(db, "reader");
  await asAdmin(db, admin, "select admin_record_agreement($1, current_date, 'Kesepakatan v1')", [creator]);
  await asAdmin(db, admin, "select admin_record_agreement($1, current_date, 'Kesepakatan v1')", [reviewer]);
});

describe("Penulisan hanya lewat fungsi", () => {
  test("pengguna login tidak bisa menulis langsung ke tabel konten", async () => {
    const item = await draft();
    await assert.rejects(as(db, creator, "update content_items set status = 'terbit' where id = $1", [item.id]), fails("permission denied"));
    await assert.rejects(as(db, creator, "insert into content_items (author_id, status) values ($1, 'terbit')", [creator]), fails("permission denied"));
    await assert.rejects(as(db, creator, "delete from content_items where id = $1", [item.id]), fails("permission denied"));
    await assert.rejects(as(db, creator, "insert into content_status_events (content_id, action, to_status) values ($1, 'terbitkan', 'terbit')", [item.id]), fails("permission denied"));
    await assert.rejects(as(db, admin, "insert into creator_agreements (user_id, signed_on, document) values ($1, current_date, 'x')", [creator2]), fails("permission denied"));
  });

  test("tamu tidak bisa membaca tabel konten maupun menjalankan fungsi alur", async () => {
    await assert.rejects(as(db, null, "select * from content_items"), fails("permission denied"));
    await assert.rejects(as(db, null, "select content_create_draft('{}'::jsonb)"), fails("permission denied"));
    await assert.rejects(as(db, null, "select admin_publish(gen_random_uuid(), 'x')"), fails("permission denied"));
  });

  test("fungsi pembantu di schema private tidak bisa dipanggil pengguna", async () => {
    await assert.rejects(as(db, creator, "select private.require_role('creator')"), fails("permission denied"));
  });

  test("peran diperiksa: pelajar biasa tidak bisa membuat draf atau me-review", async () => {
    await assert.rejects(as(db, reader, "select content_create_draft('{}'::jsonb)"), fails("bukan_creator"));
    await assert.rejects(as(db, creator, "select review_claim(gen_random_uuid())"), fails("bukan_reviewer"));
  });

  test("aksi Admin hanya untuk sesi dengan verifikasi dua langkah (aal2)", async () => {
    const item = await approved();
    await assert.rejects(as(db, admin, "select admin_publish($1, 'tanpa-aal2')", [item.id]), fails("bukan_admin"));
    assert.equal(await status(item.id), "disetujui");
  });

  test("akun nonaktif tidak bisa menjalankan aksi", async () => {
    const inactive = await createUser(db, "nonaktif", ["creator"]);
    await db.query("update profiles set status = 'deactivated' where id = $1", [inactive]);
    await assert.rejects(as(db, inactive, "select content_create_draft('{}'::jsonb)"), fails("akun_tidak_aktif"));
  });
});

describe("Alur satu arah sampai terbit (B8)", () => {
  test("Draf -> Menunggu Review -> Perlu Revisi -> Menunggu Review -> Disetujui -> Terbit -> ditarik", async () => {
    // Creator: draf kosong tidak bisa dikirim.
    const item = await draft(creator, { judul: "Artikel Alur" });
    assert.equal(item.status, "draf");
    await assert.rejects(as(db, creator, "select content_submit($1, $2)", [item.id, CREATOR_CHECKLIST]), fails("kolom_wajib_kosong"));

    await as(db, creator, "select content_update_draft($1, $2)", [item.id, { ...COMPLETE, judul: "Artikel Alur" }]);
    await assert.rejects(as(db, creator, "select content_submit($1, $2)", [item.id, ["kode"]]), fails("checklist_belum_lengkap"));
    const sent = await one(as(db, creator, "select * from content_submit($1, $2)", [item.id, CREATOR_CHECKLIST]));
    assert.equal(sent.status, "menunggu-review");
    assert.equal(sent.submission_count, 1);

    // Setelah dikirim, Creator tidak bisa mengubah isi.
    await assert.rejects(as(db, creator, "select content_update_draft($1, $2)", [item.id, { judul: "Ubah" }]), fails("status_tidak_sesuai"));

    // Reviewer: tampil di antrean, ambil, beri catatan, minta revisi.
    const queue = await as(db, reviewer, "select id from content_items where status = 'menunggu-review' and reviewer_id is null");
    assert.ok(queue.rows.some((row) => row.id === item.id));
    await as(db, reviewer, "select review_claim($1)", [item.id]);
    await assert.rejects(as(db, reviewer2, "select review_claim($1)", [item.id]), fails("sudah_ditugaskan"));
    await assert.rejects(as(db, reviewer, "select review_request_revision($1)", [item.id]), fails("catatan_baru_wajib"));
    const general = await one(as(db, reviewer, "select * from review_add_note($1, 'umum', null, 'Tambahkan contoh.')", [item.id]));
    await assert.rejects(as(db, reviewer, "select review_add_note($1, 'bagian', null, 'Bagian mana?')", [item.id]), fails("bagian_wajib"));
    const section = await one(as(db, reviewer, "select * from review_add_note($1, 'bagian', 'pendahuluan', 'Perjelas.')", [item.id]));

    // Catatan belum terlihat Creator sebelum revisi diminta.
    assert.equal((await as(db, creator, "select id from content_review_notes where content_id = $1", [item.id])).rows.length, 0);
    const revising = await one(as(db, reviewer, "select * from review_request_revision($1)", [item.id]));
    assert.equal(revising.status, "perlu-revisi");
    assert.equal((await as(db, creator, "select id from content_review_notes where content_id = $1", [item.id])).rows.length, 2);

    // Creator: harus menandai semua catatan sebelum kirim ulang.
    await as(db, creator, "select content_reply_note($1, 'Sudah ditambah.')", [general.id]);
    await as(db, creator, "select content_mark_note_fixed($1, true)", [general.id]);
    await assert.rejects(as(db, creator, "select content_resubmit($1)", [item.id]), fails("catatan_belum_diperbaiki"));
    await as(db, creator, "select content_mark_note_fixed($1, true)", [section.id]);
    await as(db, creator, "select content_update_draft($1, $2)", [item.id, { ringkasan: "Ringkasan baru." }]);
    const resent = await one(as(db, creator, "select * from content_resubmit($1)", [item.id]));
    assert.equal(resent.status, "menunggu-review");
    assert.equal(resent.submission_count, 2);

    // Reviewer: setujui dengan checklist lengkap. Semua catatan selesai.
    await assert.rejects(as(db, reviewer, "select review_approve($1, $2)", [item.id, ["akurasi"]]), fails("checklist_belum_lengkap"));
    await as(db, reviewer, "select review_approve($1, $2)", [item.id, REVIEWER_CHECKLIST]);
    assert.equal(await status(item.id), "disetujui");
    const open = await db.query("select id from content_review_notes where content_id = $1 and not resolved", [item.id]);
    assert.equal(open.rows.length, 0);

    // Admin: terbitkan. Tamu membaca lewat view, tanpa alasan video.
    const live = await one(asAdmin(db, admin, "select * from admin_publish($1, 'artikel-alur')", [item.id]));
    assert.equal(live.status, "terbit");
    const article = await one(as(db, null, "select * from published_articles where slug = 'artikel-alur'"));
    assert.equal(article.judul, "Artikel Alur");
    assert.equal(article.author_name, "creator");
    assert.equal(article.videos[0].id, "dQw4w9WgXcQ");
    assert.equal("alasan" in article.videos[0], false);

    // Admin: tarik dari website. Kembali Draf, alasan jadi catatan umum, artikel hilang.
    await assert.rejects(asAdmin(db, admin, "select admin_takedown($1, '')", [item.id]), fails("alasan_wajib"));
    await asAdmin(db, admin, "select admin_takedown($1, 'Data sudah usang.')", [item.id]);
    assert.equal(await status(item.id), "draf");
    assert.equal((await as(db, null, "select id from published_articles where slug = 'artikel-alur'")).rows.length, 0);
    const reason = await as(db, creator, "select isi from content_review_notes where content_id = $1 and isi = 'Data sudah usang.'", [item.id]);
    assert.equal(reason.rows.length, 1);
    // Konten yang pernah terbit tidak bisa dihapus, agar slug dan riwayatnya tetap ada.
    await assert.rejects(as(db, creator, "select content_delete_draft($1)", [item.id]), fails("pernah_terbit"));

    // Riwayat status lengkap, dan aksi Admin tercatat di log.
    const events = await as(db, creator, "select action from content_status_events where content_id = $1 order by id", [item.id]);
    assert.deepEqual(events.rows.map((row) => row.action), [
      "buat", "kirim", "ambil", "minta-revisi", "kirim-ulang", "setujui", "terbitkan", "tarik-website",
    ]);
    const logs = await asAdmin(db, admin, "select action from admin_audit_logs where details ->> 'content_id' = $1 order by id", [item.id]);
    assert.deepEqual(logs.rows.map((row) => row.action), ["content_publish", "content_takedown"]);
  });

  test("status tidak bisa melompat", async () => {
    const item = await draft();
    await assert.rejects(asAdmin(db, admin, "select admin_publish($1, 'lompat')", [item.id]), fails("status_tidak_sesuai"));
    await assert.rejects(as(db, creator, "select content_resubmit($1)", [item.id]), fails("status_tidak_sesuai"));
    await assert.rejects(as(db, creator, "select content_withdraw($1)", [item.id]), fails("status_tidak_sesuai"));
    await assert.rejects(asAdmin(db, admin, "select admin_takedown($1, 'Bukan konten terbit.')", [item.id]), fails("status_tidak_sesuai"));
  });

  test("tarik kembali mengembalikan Draf dan menghapus catatan yang belum dikirim", async () => {
    const item = await submitted();
    await as(db, reviewer, "select review_claim($1)", [item.id]);
    await as(db, reviewer, "select review_add_note($1, 'umum', null, 'Draf catatan.')", [item.id]);
    await as(db, creator, "select content_withdraw($1)", [item.id]);
    assert.equal(await status(item.id), "draf");
    assert.equal((await db.query("select id from content_review_notes where content_id = $1", [item.id])).rows.length, 0);
  });

  test("terbit butuh kesepakatan Creator yang tercatat", async () => {
    const item = await approved(creator2);
    await assert.rejects(asAdmin(db, admin, "select admin_publish($1, 'tanpa-kesepakatan')", [item.id]), fails("kesepakatan_belum_ada"));
    await asAdmin(db, admin, "select admin_record_agreement($1, current_date, 'Kesepakatan Creator 2')", [creator2]);
    await asAdmin(db, admin, "select admin_publish($1, 'dengan-kesepakatan')", [item.id]);
    assert.equal(await status(item.id), "terbit");
  });

  test("slug harus valid dan tidak boleh bentrok", async () => {
    await published("slug-unik");
    const other = await approved();
    await assert.rejects(asAdmin(db, admin, "select admin_publish($1, 'slug-unik')", [other.id]), fails("slug_sudah_dipakai"));
    await assert.rejects(asAdmin(db, admin, "select admin_publish($1, 'Slug Salah!')", [other.id]), fails("slug_tidak_valid"));
  });

  test("video lebih dari 3 atau id YouTube tidak valid ditolak", async () => {
    const video = COMPLETE.videos[0];
    await assert.rejects(draft(creator, { videos: [video, video, video, video] }), fails("video_tidak_valid"));
    await assert.rejects(draft(creator, { videos: [{ ...video, id: "bukan-id" }] }), fails("video_tidak_valid"));
  });
});

describe("Aturan akses lintas akun (B4, B10)", () => {
  test("Creator tidak bisa membaca atau mengubah konten Creator lain", async () => {
    const item = await draft(creator);
    assert.equal((await as(db, creator2, "select id from content_items where id = $1", [item.id])).rows.length, 0);
    await assert.rejects(as(db, creator2, "select content_update_draft($1, $2)", [item.id, { judul: "Diambil alih" }]), fails("bukan_pemilik"));
    await assert.rejects(as(db, creator2, "select content_delete_draft($1)", [item.id]), fails("bukan_pemilik"));
    await assert.rejects(as(db, creator2, "select content_submit($1, $2)", [item.id, CREATOR_CHECKLIST]), fails("bukan_pemilik"));
  });

  test("Reviewer tidak melihat Draf, dan tidak bisa me-review tulisannya sendiri", async () => {
    const item = await draft(creator);
    assert.equal((await as(db, reviewer, "select id from content_items where id = $1", [item.id])).rows.length, 0);

    const own = await submitted(reviewer);
    assert.equal((await as(db, reviewer2, "select id from content_items where id = $1", [own.id])).rows.length, 1);
    await assert.rejects(as(db, reviewer, "select review_claim($1)", [own.id]), fails("konten_sendiri"));
    await assert.rejects(asAdmin(db, admin, "select admin_assign_reviewer($1, $2)", [own.id, reviewer]), fails("konten_sendiri"));
  });

  test("hanya Reviewer yang ditugaskan yang bisa memberi catatan dan melihatnya", async () => {
    const item = await submitted();
    await asAdmin(db, admin, "select admin_assign_reviewer($1, $2)", [item.id, reviewer]);
    await as(db, reviewer, "select review_add_note($1, 'umum', null, 'Catatan.')", [item.id]);
    await assert.rejects(as(db, reviewer2, "select review_add_note($1, 'umum', null, 'Ikut campur.')", [item.id]), fails("bukan_reviewer_konten"));
    await assert.rejects(as(db, reviewer2, "select review_approve($1, $2)", [item.id, REVIEWER_CHECKLIST]), fails("bukan_reviewer_konten"));
    assert.equal((await as(db, reviewer2, "select id from content_review_notes where content_id = $1", [item.id])).rows.length, 0);
    assert.equal((await as(db, reviewer2, "select id from content_items where id = $1", [item.id])).rows.length, 0);
  });

  test("Admin hanya menugaskan pengguna berperan Reviewer", async () => {
    const item = await submitted();
    await assert.rejects(asAdmin(db, admin, "select admin_assign_reviewer($1, $2)", [item.id, reader]), fails("bukan_reviewer_target"));
  });

  test("Creator lain tidak bisa membalas catatan konten orang lain", async () => {
    const item = await submitted();
    await as(db, reviewer, "select review_claim($1)", [item.id]);
    const note = await one(as(db, reviewer, "select * from review_add_note($1, 'umum', null, 'Catatan.')", [item.id]));
    await as(db, reviewer, "select review_request_revision($1)", [item.id]);
    await assert.rejects(as(db, creator2, "select content_reply_note($1, 'Bukan punyaku')", [note.id]), fails("catatan_tidak_ditemukan"));
  });

  test("tamu dan pelajar hanya melihat artikel terbit", async () => {
    await published("hanya-terbit");
    const draftItem = await draft();
    const visible = await as(db, reader, "select slug from published_articles");
    assert.ok(visible.rows.some((row) => row.slug === "hanya-terbit"));
    assert.equal((await as(db, reader, "select id from content_items where id = $1", [draftItem.id])).rows.length, 0);
  });
});

describe("Revisi konten terbit", () => {
  test("versi terbit tetap tayang sampai revisinya terbit, lalu digantikan dengan slug yang sama", async () => {
    const original = await published("artikel-revisi");
    const revision = await one(as(db, creator, "select * from content_create_revision($1)", [original.id]));
    assert.equal(revision.status, "draf");
    assert.equal(revision.revision_of, original.id);
    await assert.rejects(as(db, creator, "select content_create_revision($1)", [original.id]), fails("revisi_sudah_ada"));

    await as(db, creator, "select content_update_draft($1, $2)", [revision.id, { judul: "Judul Revisi" }]);
    assert.equal((await one(as(db, null, "select judul from published_articles where slug = 'artikel-revisi'"))).judul, COMPLETE.judul);

    await as(db, creator, "select content_submit($1, $2)", [revision.id, CREATOR_CHECKLIST]);
    await as(db, reviewer, "select review_claim($1)", [revision.id]);
    await as(db, reviewer, "select review_approve($1, $2)", [revision.id, REVIEWER_CHECKLIST]);
    // Slug dari Admin diabaikan: revisi mewarisi slug aslinya.
    const live = await one(asAdmin(db, admin, "select * from admin_publish($1, 'slug-lain')", [revision.id]));
    assert.equal(live.slug, "artikel-revisi");

    const articles = await as(db, null, "select id, judul from published_articles where slug = 'artikel-revisi'");
    assert.deepEqual(articles.rows, [{ id: revision.id, judul: "Judul Revisi" }]);
    await assert.rejects(as(db, creator, "select content_create_revision($1)", [original.id]), fails("konten_tidak_ditemukan"));
  });
});

describe("Peran dan kesepakatan Creator", () => {
  test("Admin menambah dan mencabut peran dengan alasan, tercatat di log", async () => {
    const target = await createUser(db, "calon-creator");
    await assert.rejects(asAdmin(db, admin, "select admin_set_role($1, 'creator', 'tambah', '')", [target]), fails("alasan_wajib"));
    const roles = await one(asAdmin(db, admin, "select admin_set_role($1, 'creator', 'tambah', 'Penulis tamu') as roles", [target]));
    assert.deepEqual(roles.roles, ["student", "creator"]);
    await assert.rejects(asAdmin(db, admin, "select admin_set_role($1, 'creator', 'tambah', 'Penulis tamu')", [target]), fails("peran_sudah_ada"));
    await assert.rejects(asAdmin(db, admin, "select admin_set_role($1, 'student', 'cabut', 'Tidak boleh')", [target]), fails("peran_tidak_valid"));
    await asAdmin(db, admin, "select admin_set_role($1, 'creator', 'cabut', 'Kontrak selesai')", [target]);
    const logs = await asAdmin(db, admin, "select action from admin_audit_logs where target_user = $1 order by id", [target]);
    assert.deepEqual(logs.rows.map((row) => row.action), ["role_add", "role_remove"]);
  });

  test("Admin terakhir tidak bisa dicabut", async () => {
    await asAdmin(db, admin, "select admin_set_role($1, 'admin', 'cabut', 'Pindah tugas')", [admin2]);
    await assert.rejects(asAdmin(db, admin, "select admin_set_role($1, 'admin', 'cabut', 'Mundur')", [admin]), fails("admin_terakhir"));
    await asAdmin(db, admin, "select admin_set_role($1, 'admin', 'tambah', 'Kembali bertugas')", [admin2]);
  });

  test("kesepakatan hanya untuk Creator, tanggal tidak boleh di masa depan", async () => {
    await assert.rejects(asAdmin(db, admin, "select admin_record_agreement($1, current_date, 'Dokumen')", [reader]), fails("bukan_creator_target"));
    await assert.rejects(asAdmin(db, admin, "select admin_record_agreement($1, current_date + 1, 'Dokumen')", [creator]), fails("tanggal_tidak_valid"));
    await assert.rejects(asAdmin(db, admin, "select admin_record_agreement($1, current_date, '  ')", [creator]), fails("dokumen_wajib"));
    assert.equal((await as(db, creator2, "select id from creator_agreements where user_id = $1", [creator])).rows.length, 0);
  });
});

describe("Gambar konten di Storage", () => {
  const upload = (userId, name) => as(db, userId, "insert into storage.objects (bucket_id, name, owner) values ('content-images', $1, $2)", [name, userId]);

  test("bucket content-images publik dengan batas 2 MB dan format gambar", async () => {
    const bucket = await one(db.query("select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'content-images'"));
    assert.deepEqual(bucket, { public: true, file_size_limit: 2097152, allowed_mime_types: ["image/jpeg", "image/png", "image/webp"] });
  });

  test("Creator hanya mengunggah ke folder konten miliknya yang masih bisa diubah", async () => {
    const item = await draft(creator);
    await upload(creator, `${creator}/${item.id}/gambar.webp`);
    await assert.rejects(upload(creator2, `${creator2}/${item.id}/curang.webp`), fails("row-level security"));
    await assert.rejects(upload(creator2, `${creator}/${item.id}/curang.webp`), fails("row-level security"));
    await assert.rejects(upload(reader, `${reader}/${item.id}/curang.webp`), fails("row-level security"));

    const sent = await submitted(creator);
    await assert.rejects(upload(creator, `${creator}/${sent.id}/setelah-kirim.webp`), fails("row-level security"));
  });
});
