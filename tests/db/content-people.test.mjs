// Nama orang di alur konten (supabase/migrations/20261210090000_content_people.sql): hanya
// Creator dan Reviewer pada konten yang boleh dibaca pemanggil, tanpa data selain nama.
import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { as, asAdmin, createDatabase, createUser } from "./setup.mjs";

const CREATOR_CHECKLIST = ["kode", "sumber", "bahasa", "tanpa-video"];
const COMPLETE = {
  judul: "Artikel",
  ringkasan: "Ringkasan.",
  kategori: "Playwright",
  sampul: "x/y/sampul.webp",
  body: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Isi." }] }] },
};

let db;
let admin, creator, creator2, reviewer, reviewer2, reader;

const names = async (userId, options) => {
  const run = options?.aal2 ? asAdmin : as;
  const { rows } = await run(db, userId, "select * from content_people() order by display_name");
  return rows.map((row) => row.display_name);
};

async function submitted(owner) {
  const { rows } = await as(db, owner, "select * from content_create_draft($1)", [COMPLETE]);
  await as(db, owner, "select content_submit($1, $2)", [rows[0].id, CREATOR_CHECKLIST]);
  return rows[0].id;
}

before(async () => {
  db = await createDatabase();
  admin = await createUser(db, "Admin", ["admin"]);
  creator = await createUser(db, "Citra", ["creator"]);
  creator2 = await createUser(db, "Dimas", ["creator"]);
  reviewer = await createUser(db, "Rina", ["reviewer"]);
  reviewer2 = await createUser(db, "Rudi", ["reviewer"]);
  reader = await createUser(db, "Pembaca");
});

describe("content_people", () => {
  test("tamu tidak bisa memanggil, pelajar biasa tidak melihat siapa pun", async () => {
    await assert.rejects(as(db, null, "select * from content_people()"));
    assert.deepEqual(await names(reader), []);
  });

  test("Reviewer melihat Creator di antrean, Creator melihat Reviewer setelah catatan dikirim", async () => {
    const id = await submitted(creator);
    await as(db, creator2, "select * from content_create_draft($1)", [COMPLETE]);

    // Draf Creator lain tidak masuk antrean, jadi namanya tidak terlihat.
    assert.deepEqual(await names(reviewer), ["Citra"]);
    assert.deepEqual(await names(creator), ["Citra"]);

    await as(db, reviewer, "select review_claim($1)", [id]);
    await as(db, reviewer, "select review_add_note($1, 'umum', null, 'Tambahkan contoh.')", [id]);
    assert.deepEqual(await names(creator), ["Citra", "Rina"]);
    // Reviewer lain tidak lagi melihat konten yang sudah diambil.
    assert.deepEqual(await names(reviewer2), []);

    await as(db, reviewer, "select review_request_revision($1)", [id]);
    assert.deepEqual(await names(creator), ["Citra", "Rina"]);
    assert.deepEqual(await names(creator2), ["Dimas"]);
  });

  test("hanya id dan nama tampilan yang dikembalikan; Admin melihat semua", async () => {
    const { fields } = await as(db, reviewer, "select * from content_people()");
    assert.deepEqual(fields.map((field) => field.name), ["user_id", "display_name"]);
    assert.deepEqual(await names(admin, { aal2: true }), ["Citra", "Dimas", "Rina"]);
  });
});
