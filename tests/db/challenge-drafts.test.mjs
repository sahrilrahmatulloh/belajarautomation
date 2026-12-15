// Draf jawaban dan waktu pengerjaan latihan di database (PRD 7.5, FR-16 K): hanya milik sendiri
// yang terbaca, penulisan lewat fungsi yang memeriksa isian, dan baris kosong atau lama dihapus.
import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { as, createDatabase, createUser, fails } from "./setup.mjs";

let db;
let sari;
let budi;

before(async () => {
  db = await createDatabase();
  sari = await createUser(db, "Sari");
  budi = await createUser(db, "Budi");
});

const own = (user) => as(db, user, "select challenge_slug, state, summary, pending_submit, interrupted_by, started_at is not null as timed from challenge_drafts order by challenge_slug");

describe("challenge_drafts", () => {
  test("draf dan waktu mulai tersimpan, hanya terbaca pemiliknya", async () => {
    await as(db, sari, "select set_challenge_timer('kuis-dasar', now() - interval '2 minutes')");
    await as(db, sari, "select save_challenge_draft('kuis-dasar', $1, '1 dari 10 soal terjawab', false)", [{ answers: { q1: "a" } }]);
    await as(db, sari, "select save_challenge_draft('kuis-dasar', $1, '2 dari 10 soal terjawab', true)", [{ answers: { q1: "a", q2: "b" } }]);

    assert.deepEqual((await own(sari)).rows, [
      { challenge_slug: "kuis-dasar", state: { answers: { q1: "a", q2: "b" } }, summary: "2 dari 10 soal terjawab", pending_submit: true, interrupted_by: null, timed: true },
    ]);
    assert.deepEqual((await own(budi)).rows, []);
  });

  test("tandai terpotong maintenance hanya untuk draf berisi jawaban, lalu bisa ditutup", async () => {
    await as(db, sari, "select set_challenge_timer('bug-login', now())");
    await as(db, sari, "select set_challenge_drafts_interrupted('jadwal-1')");
    let rows = (await own(sari)).rows;
    assert.deepEqual(rows.map((row) => [row.challenge_slug, row.interrupted_by]), [["bug-login", null], ["kuis-dasar", "jadwal-1"]]);

    // Menyimpan jawaban baru tidak menghapus tanda terpotong.
    await as(db, sari, "select save_challenge_draft('kuis-dasar', $1, '3 dari 10 soal terjawab', false)", [{ answers: {} }]);
    assert.equal((await own(sari)).rows.find((row) => row.challenge_slug === "kuis-dasar").interrupted_by, "jadwal-1");

    await as(db, sari, "select set_challenge_drafts_interrupted(null)");
    rows = (await own(sari)).rows;
    assert.ok(rows.every((row) => row.interrupted_by === null));
  });

  test("menghapus draf dan menghentikan waktu menghapus baris yang kosong", async () => {
    await as(db, sari, "select clear_challenge_draft('kuis-dasar')");
    let row = (await own(sari)).rows.find((item) => item.challenge_slug === "kuis-dasar");
    assert.deepEqual(row, { challenge_slug: "kuis-dasar", state: null, summary: null, pending_submit: false, interrupted_by: null, timed: true });

    await as(db, sari, "select set_challenge_timer('kuis-dasar', null)");
    await as(db, sari, "select set_challenge_timer('bug-login', null)");
    assert.deepEqual((await own(sari)).rows, []);

    // Menghapus draf yang tidak ada tidak gagal.
    await as(db, sari, "select clear_challenge_draft('tidak-ada')");
  });

  test("tidak bisa ditulis langsung, tamu ditolak, dan isian dibatasi", async () => {
    await assert.rejects(as(db, sari, "insert into challenge_drafts (user_id, challenge_slug) values ($1, 'x')", [sari]), /permission denied/);
    await assert.rejects(as(db, null, "select save_challenge_draft('x', '{}'::jsonb, '', false)"), /permission denied/);
    await assert.rejects(as(db, sari, "select save_challenge_draft('Bukan Slug', '{}'::jsonb, '', false)"), fails("isian_tidak_valid"));
    await assert.rejects(as(db, sari, "select save_challenge_draft('x', null, '', false)"), fails("isian_tidak_valid"));
    await assert.rejects(as(db, sari, "select save_challenge_draft('x', $1, '', false)", [{ big: "a".repeat(70000) }]), fails("isian_tidak_valid"));
    await assert.rejects(as(db, sari, "select save_challenge_draft('x', '{}'::jsonb, $1, false)", ["a".repeat(121)]), fails("isian_tidak_valid"));
    await assert.rejects(as(db, sari, "select set_challenge_timer('x', now() + interval '1 hour')"), fails("isian_tidak_valid"));
    await assert.rejects(as(db, sari, "select set_challenge_timer('x', now() - interval '8 days')"), fails("isian_tidak_valid"));
    await assert.rejects(as(db, sari, "select set_challenge_drafts_interrupted('')"), fails("isian_tidak_valid"));
  });

  test("draf yang tidak berubah lebih dari 30 hari dibersihkan saat menyimpan", async () => {
    await db.query("insert into challenge_drafts (user_id, challenge_slug, state, summary, updated_at) values ($1, 'lama', '{}'::jsonb, '', now() - interval '31 days')", [budi]);
    await as(db, budi, "select save_challenge_draft('baru', '{}'::jsonb, '', false)");
    assert.deepEqual((await own(budi)).rows.map((row) => row.challenge_slug), ["baru"]);
  });
});
