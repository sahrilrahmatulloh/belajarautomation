// Laporan Admin di database (PRD FR-16 I): pengguna baru per rentang WIB, pengguna aktif 7 dan 30
// hari dari login atau aktivitas belajar, course dimulai dan diselesaikan, serta konten terbit.
import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { as, asAdmin, createDatabase, createUser, fails } from "./setup.mjs";

let db;
let admin;
let rina;
let dimas;
let ayu;

const report = async (from = null, to = null) => (await asAdmin(db, admin, "select admin_report($1, $2) as r", [from, to])).rows[0].r;

const lesson = (userId, course, slug, at) =>
  db.query("insert into lesson_progress (user_id, course_slug, lesson_slug, completed_at) values ($1, $2, $3, $4)", [userId, course, slug, at]);

before(async () => {
  db = await createDatabase();
  admin = await createUser(db, "Admin Utama", ["admin"]);
  rina = await createUser(db, "Rina");
  dimas = await createUser(db, "Dimas");
  ayu = await createUser(db, "Ayu");

  // Tanggal tetap di 2025 agar jauh dari saat test berjalan. Rina dan Dimas daftar 1 Desember
  // pukul 23.30 WIB (16.30 UTC), Ayu 10 Desember, Admin jauh sebelumnya.
  await db.query("update profiles set created_at = '2025-12-01 16:30:00+00' where id in ($1, $2)", [rina, dimas]);
  await db.query("update profiles set created_at = '2025-12-10 03:00:00+00' where id = $1", [ayu]);
  await db.query("update profiles set created_at = '2025-01-01 03:00:00+00' where id = $1", [admin]);

  // Aktivitas: Admin login 2 hari lalu, Rina belajar 3 hari lalu, Dimas hanya aktif 20 hari lalu,
  // Ayu tidak aktif sama sekali dalam 30 hari.
  await db.query("update auth.users set last_sign_in_at = now() - interval '2 days' where id = $1", [admin]);
  await lesson(rina, "playwright", "intro", new Date(Date.now() - 3 * 86_400_000).toISOString());
  await db.query("insert into challenge_attempts (user_id, challenge_slug, challenge_type, score, passed, created_at) values ($1, 'kuis-1', 'quiz', 80, true, now() - interval '20 days')", [dimas]);
  await db.query("update auth.users set last_sign_in_at = now() - interval '45 days' where id = $1", [ayu]);

  // Course: Dimas memulai playwright 1 Desember WIB (lesson pertama), Ayu memulai dan menyelesaikan
  // selenium 10 Desember.
  await lesson(dimas, "playwright", "intro", "2025-11-30 18:00:00+00");
  await lesson(dimas, "playwright", "locator", "2025-12-05 03:00:00+00");
  await lesson(ayu, "selenium", "intro", "2025-12-10 03:00:00+00");
  await db.query("insert into xp_transactions (user_id, source_type, source_id, xp, created_at) values ($1, 'course', 'selenium', 100, '2025-12-10 04:00:00+00')", [ayu]);

  // Konten terbit 2 Desember WIB dan 12 Desember WIB; satu konten masih draf.
  const content = async (judul, publishedAt) => {
    const { rows } = await db.query("insert into content_items (judul, author_id, status) values ($1, $2, $3) returning id", [judul, rina, publishedAt ? "terbit" : "draf"]);
    if (publishedAt) {
      await db.query("insert into content_status_events (content_id, action, from_status, to_status, actor_id, created_at) values ($1, 'terbitkan', 'disetujui', 'terbit', $2, $3)", [rows[0].id, admin, publishedAt]);
    }
    return rows[0].id;
  };
  await content("Belajar Locator", "2025-12-01 18:00:00+00");
  await content("Assertion Playwright", "2025-12-12 03:00:00+00");
  await content("Draf Selenium", null);
});

describe("admin_report", () => {
  test("hanya Admin aal2 yang bisa membaca laporan", async () => {
    await assert.rejects(as(db, rina, "select admin_report()"), fails("bukan_admin"));
    await assert.rejects(as(db, admin, "select admin_report()"), fails("bukan_admin"));
    await assert.rejects(as(db, null, "select admin_report()"));
    await assert.rejects(as(db, admin, "select private.active_users_within(interval '7 days')", [], { aal: "aal2" }));
  });

  test("tanpa rentang menghitung sepanjang waktu", async () => {
    const r = await report();
    assert.equal(r.new_users, 4);
    assert.equal(r.active_7d, 2, "Admin login dan Rina belajar");
    assert.equal(r.active_30d, 3, "ditambah Dimas yang mengerjakan kuis 20 hari lalu");
    assert.deepEqual(
      r.courses.map(({ course_slug, started, completed }) => [course_slug, started, completed]),
      [
        ["playwright", 2, 0],
        ["selenium", 1, 1],
      ],
    );
    assert.deepEqual(r.published.map((item) => item.title), ["Assertion Playwright", "Belajar Locator"]);
  });

  test("rentang tanggal memakai WIB untuk pengguna baru, course, dan konten terbit", async () => {
    const r = await report("2025-12-01", "2025-12-02");
    assert.equal(r.new_users, 2, "daftar 23.30 WIB 1 Desember masih terhitung 1 Desember");
    assert.deepEqual(r.courses.map(({ course_slug, started, completed }) => [course_slug, started, completed]), [["playwright", 1, 0]]);
    assert.deepEqual(r.published.map((item) => item.title), ["Belajar Locator"]);
    // Pengguna aktif tidak mengikuti rentang.
    assert.equal(r.active_7d, 2);

    const empty = await report("2000-01-01", "2000-01-02");
    assert.deepEqual([empty.new_users, empty.courses, empty.published], [0, [], []]);
  });

  test("lesson lanjutan tidak dihitung sebagai course dimulai", async () => {
    const r = await report("2025-12-05", "2025-12-05");
    assert.deepEqual(r.courses, []);
  });
});
