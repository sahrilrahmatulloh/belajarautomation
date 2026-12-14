// Moderasi di database (PRD FR-16 D): penandaan otomatis lonjakan XP dan lesson terlalu cepat,
// tindakan Admin aal2 (abaikan, koreksi XP, sembunyikan dari leaderboard), riwayat, dan log.
import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { as, asAdmin, createDatabase, createUser, fails } from "./setup.mjs";

let db;
let admin;
let rina;
let dimas;
let ayu;

const xp = (userId, source, amount, at = "now()") =>
  db.query(`insert into xp_transactions (user_id, source_type, source_id, xp, created_at) values ($1, 'challenge', $2, $3, ${at})`, [userId, source, amount]);

const lessonAt = (userId, slug, secondsAgo) =>
  db.query("insert into lesson_progress (user_id, course_slug, lesson_slug, completed_at) values ($1, 'playwright', $2, now() - make_interval(secs => $3))", [userId, slug, secondsAgo]);

const flagsOf = async (userId) => (await db.query("select id, reason, detail, status from moderation_flags where user_id = $1 order by id", [userId])).rows;

before(async () => {
  db = await createDatabase();
  admin = await createUser(db, "Admin Utama", ["admin"]);
  rina = await createUser(db, "Rina");
  dimas = await createUser(db, "Dimas");
  ayu = await createUser(db, "Ayu");
  await db.query("update profiles set username = replace(lower(display_name), ' ', '_')");
});

describe("moderation", () => {
  test("lonjakan XP: lebih dari 500 XP sehari WIB ditandai, koreksi Admin tidak dihitung", async () => {
    await xp(rina, "latihan-1", 300);
    assert.deepEqual(await flagsOf(rina), []);
    await xp(rina, "latihan-2", 200);
    assert.deepEqual(await flagsOf(rina), [], "tepat 500 XP belum ditandai");
    await xp(rina, "latihan-3", 100);
    const [flag] = await flagsOf(rina);
    assert.equal(flag.reason, "lonjakan-xp");
    assert.deepEqual(flag.detail, { xp: 600 });

    await xp(rina, "latihan-4", 50);
    assert.deepEqual((await flagsOf(rina))[0].detail, { xp: 650 }, "satu penandaan per hari, jumlahnya diperbarui");

    // XP hari sebelumnya tidak dijumlahkan dengan hari ini.
    await xp(ayu, "kemarin", 400, "now() - interval '2 days'");
    await xp(ayu, "hari-ini", 400);
    assert.deepEqual(await flagsOf(ayu), []);
  });

  test("lesson terlalu cepat: 5 lesson berturut-turut berjarak kurang dari 30 detik", async () => {
    for (const [index, secondsAgo] of [400, 300, 280, 260, 240].entries()) await lessonAt(dimas, `l${index}`, secondsAgo);
    assert.deepEqual(await flagsOf(dimas), [], "baru 4 lesson berdekatan");

    await lessonAt(dimas, "l5", 225);
    const [flag] = await flagsOf(dimas);
    assert.equal(flag.reason, "lesson-terlalu-cepat");
    assert.deepEqual(flag.detail, { lessons: 5, avg_seconds: 19 });
  });

  test("hanya Admin aal2 yang membaca dan menindak; tabel tidak terbaca langsung", async () => {
    await assert.rejects(as(db, admin, "select admin_moderation()"), fails("bukan_admin"));
    await assert.rejects(asAdmin(db, rina, "select admin_moderation()"), fails("bukan_admin"));
    await assert.rejects(as(db, rina, "select * from moderation_flags"), /permission denied/);
    await assert.rejects(as(db, rina, "update profiles set hidden_from_leaderboard = false where id = $1", [rina]), /permission denied/);

    const { rows } = await asAdmin(db, admin, "select admin_moderation() as data");
    assert.deepEqual(rows[0].data.thresholds, { daily_xp: 500, lesson_gap_seconds: 30, fast_lessons: 5 });
    const names = rows[0].data.flags.map((flag) => flag.user_name).sort();
    assert.deepEqual(names, ["Dimas", "Rina"]);
  });

  test("abaikan menutup penandaan tanpa mengubah akun", async () => {
    const [flag] = await flagsOf(dimas);
    await asAdmin(db, admin, "select admin_ignore_flag($1)", [flag.id]);
    assert.equal((await flagsOf(dimas))[0].status, "diabaikan");
    await assert.rejects(asAdmin(db, admin, "select admin_ignore_flag($1)", [flag.id]), fails("penandaan_sudah_ditutup"));
    const log = await db.query("select action from admin_audit_logs where target_user = $1", [dimas]);
    assert.deepEqual(log.rows, [{ action: "moderation_ignore" }]);
  });

  test("koreksi XP dari Moderasi tercatat sebagai transaksi koreksi dan menandai ditangani", async () => {
    await db.query("insert into user_xp_summary (user_id, total_xp) values ($1, 650) on conflict (user_id) do update set total_xp = 650", [rina]);
    const [flag] = await flagsOf(rina);
    await assert.rejects(asAdmin(db, admin, "select admin_moderation_correct_xp($1, $2, $3)", [flag.id, -100, "abc"]), fails("alasan_wajib"));

    const { rows } = await asAdmin(db, admin, "select admin_moderation_correct_xp($1, $2, $3) as total", [flag.id, -150, "XP dari latihan yang dicurangi"]);
    assert.equal(rows[0].total, 500);
    assert.equal((await flagsOf(rina))[0].status, "ditangani");
    const correction = await db.query("select xp, reason from xp_transactions where user_id = $1 and source_type = 'correction'", [rina]);
    assert.deepEqual(correction.rows, [{ xp: -150, reason: "XP dari latihan yang dicurangi" }]);
    assert.equal((await flagsOf(rina)).length, 1, "koreksi tidak memicu penandaan baru");
  });

  test("sembunyikan dari leaderboard lalu tampilkan kembali, dengan riwayat per akun", async () => {
    const leaderboard = async () => (await as(db, ayu, "select username from get_leaderboard()")).rows.map((row) => row.username);
    assert.ok((await leaderboard()).includes("rina"));

    await assert.rejects(asAdmin(db, admin, "select admin_set_leaderboard_hidden($1, true, $2)", [rina, "abc"]), fails("alasan_wajib"));
    await asAdmin(db, admin, "select admin_set_leaderboard_hidden($1, true, $2)", [rina, "Pola XP tidak wajar"]);
    assert.ok(!(await leaderboard()).includes("rina"));
    assert.ok(!(await as(db, rina, "select username from get_leaderboard()")).rows.some((row) => row.username === "rina"), "tidak tampil untuk pemiliknya juga");
    await assert.rejects(asAdmin(db, admin, "select admin_set_leaderboard_hidden($1, true, $2)", [rina, "Pola XP tidak wajar"]), fails("sudah_disembunyikan"));

    await asAdmin(db, admin, "select admin_set_leaderboard_hidden($1, false, $2)", [rina, "Sudah diperiksa, wajar"]);
    assert.ok((await leaderboard()).includes("rina"));

    const { rows } = await asAdmin(db, admin, "select admin_moderation_history($1) as data", [rina]);
    assert.equal(rows[0].data.hidden_from_leaderboard, false);
    assert.deepEqual(rows[0].data.actions.map((item) => item.kind), ["tampilkan", "sembunyikan", "koreksi-xp"]);
    assert.equal(rows[0].data.actions[2].amount, -150);
    assert.equal(rows[0].data.actions[0].admin_name, "Admin Utama");

    const log = await db.query("select action from admin_audit_logs where target_user = $1 order by id", [rina]);
    assert.deepEqual(log.rows.map((row) => row.action), ["xp_correction", "moderation_hide", "moderation_show"]);
  });
});
