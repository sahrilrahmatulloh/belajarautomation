// Isi lesson di database (PRD 6.3): tamu dan pengguna hanya membaca lesson terbit, tidak ada yang
// bisa menulis selain service role (skrip impor), dan slug divalidasi.
import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { as, createDatabase, createUser } from "./setup.mjs";

let db;
let sari;

const asService = (sql, params = []) =>
  db.transaction(async (tx) => {
    await tx.exec("set local role service_role");
    return tx.query(sql, params);
  });

const upsert = (course, lesson, status, body = "## Isi") =>
  asService(
    `insert into lesson_contents (course_slug, lesson_slug, status, author, body) values ($1, $2, $3, 'Tim', $4)
     on conflict (course_slug, lesson_slug) do update set status = excluded.status, body = excluded.body, updated_at = now()`,
    [course, lesson, status, body]
  );

before(async () => {
  db = await createDatabase();
  sari = await createUser(db, "Sari");
});

describe("lesson_contents", () => {
  test("impor berulang memperbarui lesson dengan slug yang sama, bukan menduplikasi", async () => {
    await upsert("qa-fundamentals", "sdlc", "draft", "## Versi 1");
    await upsert("qa-fundamentals", "sdlc", "published", "## Versi 2");
    await upsert("qa-fundamentals", "stlc", "draft");
    const { rows } = await db.query("select lesson_slug, status, body from lesson_contents order by lesson_slug");
    assert.deepEqual(rows, [
      { lesson_slug: "sdlc", status: "published", body: "## Versi 2" },
      { lesson_slug: "stlc", status: "draft", body: "## Isi" },
    ]);
  });

  test("tamu dan pengguna hanya membaca lesson terbit", async () => {
    for (const user of [null, sari]) {
      const { rows } = await as(db, user, "select lesson_slug from lesson_contents order by lesson_slug");
      assert.deepEqual(rows.map((row) => row.lesson_slug), ["sdlc"]);
    }
  });

  test("hanya service role yang bisa menulis, dan slug serta isi divalidasi", async () => {
    await assert.rejects(as(db, sari, "insert into lesson_contents (course_slug, lesson_slug, status, body) values ('a', 'b', 'published', 'x')"), /permission denied/);
    await assert.rejects(as(db, null, "update lesson_contents set body = 'x'"), /permission denied/);
    await assert.rejects(as(db, sari, "delete from lesson_contents"), /permission denied/);
    await assert.rejects(upsert("Bukan Slug", "sdlc", "draft"), /check/);
    await assert.rejects(upsert("qa-fundamentals", "sdlc", "terbit"), /check/);
    await assert.rejects(upsert("qa-fundamentals", "kosong", "draft", ""), /check/);
  });
});
