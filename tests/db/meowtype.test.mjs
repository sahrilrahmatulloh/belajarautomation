// MeowType di database (PRD FR-04 B, FR-05, FR-16 D): sesi dikirim sekali, durasi diperiksa
// terhadap waktu server, XP dari nilai terbaik harian dengan batas mingguan dan sepanjang waktu
// (hari dan minggu WIB), hasil di atas batas WPM menjadi penandaan Moderasi tanpa XP, dan XP
// MeowType tidak masuk statistik materi, challenge, maupun aktivitas belajar.
import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { as, createDatabase, createUser, fails } from "./setup.mjs";

// Sama dengan data/meowtype.ts.
const RULES = { maxWpm: 180, weeklyCap: 30, lifetimeCap: 500, grace: 3, prestart: 300, perMinute: 6 };

let db;

before(async () => {
  db = await createDatabase();
});

const start = (user, { mode = "code-sprint", language = "javascript", level = "mudah", limit = 90 } = {}) =>
  db
    .query("select start_typing_session($1, 'cs-uji', $2, $3, $4, $5, $6) as row", [user, mode, mode === "code-sprint" ? language : null, level, limit, RULES.perMinute])
    .then(({ rows }) => rows[0].row);

// Mengirim hasil. Waktu mulai sesi dimundurkan agar durasinya wajar terhadap waktu server.
const finish = async (user, session, { score = 8, wpm = 60, accuracy = 95, typedMs = 30_000, reject = null, startedAgoMs = typedMs + 1000 } = {}) => {
  await db.query("update typing_sessions set started_at = now() - make_interval(secs => $2::numeric / 1000) where id = $1", [session, startedAgoMs]);
  const { rows } = await db.query(
    "select finish_typing_session($1, $2, $3, $4, $5, $6, 1, 100, 110, $7, $8, $9, $10, $11, $12, $13) as row",
    [user, session, JSON.stringify([["a", 100]]), score, wpm, accuracy, typedMs, reject, RULES.maxWpm, RULES.weeklyCap, RULES.lifetimeCap, RULES.grace, RULES.prestart],
  );
  return rows[0].row;
};

const play = async (user, result = {}, choice = {}) => finish(user, (await start(user, choice)).id, result);

// Riwayat lama: sesi selesai pada waktu tertentu dengan XP yang pernah diberikan.
const pastSession = (user, at, { score = 10, xp = 10 } = {}) =>
  db.query(
    `insert into typing_sessions (user_id, text_id, mode, language, level, time_limit_seconds, started_at, finished_at, score, wpm, accuracy, xp_awarded, status)
     values ($1, 'cs-lama', 'code-sprint', 'javascript', 'mudah', 90, ${at}, ${at}, $2, 50, 90, $3, 'selesai')`,
    [user, score, xp],
  );

// Awal hari dan minggu WIB sekarang, sebagai timestamptz.
const TODAY_WIB = "((now() at time zone 'Asia/Jakarta')::date::timestamp at time zone 'Asia/Jakarta')";
const WEEK_WIB = "(date_trunc('week', now() at time zone 'Asia/Jakarta') at time zone 'Asia/Jakarta')";

describe("meowtype", () => {
  test("nilai terbaik harian menjadi XP sebesar selisihnya, dicatat sebagai sumber meowtype", async () => {
    const sari = await createUser(db, "Sari");
    const first = await play(sari, { score: 6 });
    assert.equal(first.status, "selesai");
    assert.equal(first.xp_awarded, 6);
    assert.equal(first.day_best_before, 0);
    assert.equal(first.personal_best, true);

    const better = await play(sari, { score: 8 });
    assert.equal(better.xp_awarded, 2);
    assert.equal(better.day_best_before, 6);
    assert.equal(better.day_best, 8);
    assert.equal(better.week_xp, 8);
    assert.equal(better.total_xp, 8);

    const worse = await play(sari, { score: 5 });
    assert.equal(worse.xp_awarded, 0);
    assert.equal(worse.day_best, 8);
    assert.equal(worse.personal_best, false);

    const { rows } = await db.query("select source_type, xp from xp_transactions where user_id = $1 order by id", [sari]);
    assert.deepEqual(rows, [{ source_type: "meowtype", xp: 6 }, { source_type: "meowtype", xp: 2 }]);
  });

  test("hari berganti pukul 00.00 WIB: nilai kemarin tidak mengurangi XP hari ini", async () => {
    const budi = await createUser(db, "Budi");
    await pastSession(budi, `${TODAY_WIB} - interval '1 second'`, { score: 10, xp: 10 });
    const today = await play(budi, { score: 7 });
    assert.equal(today.day_best_before, 0);
    assert.equal(today.xp_awarded, 7);

    // Sesi tepat pukul 00.00 WIB sudah termasuk hari ini.
    const ayu = await createUser(db, "Ayu");
    await pastSession(ayu, TODAY_WIB, { score: 9, xp: 9 });
    const again = await play(ayu, { score: 10 });
    assert.equal(again.day_best_before, 9);
    assert.equal(again.xp_awarded, 1);
  });

  test("batas 30 XP per minggu Senin–Minggu WIB, selisih yang melewati kuota dipotong", async () => {
    const dimas = await createUser(db, "Dimas");
    // Minggu lalu tidak dihitung; minggu ini sudah 25 XP (sesi tepat Senin 00.00 WIB).
    await pastSession(dimas, `${WEEK_WIB} - interval '1 second'`, { score: 10, xp: 10 });
    await pastSession(dimas, WEEK_WIB, { score: 10, xp: 25 });
    const capped = await play(dimas, { score: 10 });
    // Bila hari ini Senin, sesi Senin 00.00 juga menjadi nilai terbaik hari ini.
    const mondayToday = (await db.query(`select ${WEEK_WIB} = ${TODAY_WIB} as same`)).rows[0].same;
    assert.equal(capped.xp_awarded, mondayToday ? 0 : 5);
    assert.equal(capped.week_xp, mondayToday ? 25 : 30);

    const rina = await createUser(db, "Rina");
    await pastSession(rina, WEEK_WIB, { score: 0, xp: 30 });
    const full = await play(rina, { score: 9 });
    assert.equal(full.xp_awarded, 0);
    assert.equal(full.week_xp, 30);
  });

  test("batas 500 XP sepanjang waktu", async () => {
    const lia = await createUser(db, "Lia");
    await pastSession(lia, "now() - interval '30 days'", { score: 10, xp: 497 });
    const result = await play(lia, { score: 10 });
    assert.equal(result.xp_awarded, 3);
    assert.equal(result.lifetime_xp, 500);
    assert.equal((await play(lia, { score: 10 }, { level: "sulit", limit: 150 })).xp_awarded, 0);
  });

  test("sesi hanya bisa dikirim sekali dan hanya oleh pemiliknya", async () => {
    const joko = await createUser(db, "Joko");
    const tari = await createUser(db, "Tari");
    const session = (await start(joko)).id;
    await finish(joko, session, { score: 9 });
    await assert.rejects(finish(joko, session, { score: 10 }), fails("sesi_sudah_dikirim"));
    const other = (await start(joko)).id;
    await assert.rejects(finish(tari, other), fails("sesi_tidak_ditemukan"));
    const { rows } = await db.query("select sum(xp) as xp from xp_transactions where user_id = $1", [joko]);
    assert.equal(Number(rows[0].xp), 9, "pengiriman ulang tidak menambah XP");
  });

  test("durasi tidak wajar atau kedaluwarsa ditolak tanpa XP", async () => {
    const eka = await createUser(db, "Eka");
    // Log mengaku 30 detik, padahal sesi baru dimulai 5 detik lalu.
    const tooFast = await play(eka, { typedMs: 30_000, startedAgoMs: 5_000 });
    assert.equal(tooFast.status, "ditolak");
    assert.equal(tooFast.reason, "durasi-tidak-wajar");
    assert.equal(tooFast.xp_awarded, 0);

    // Log melewati batas waktu 90 detik ditambah toleransi.
    assert.equal((await play(eka, { typedMs: 95_000, startedAgoMs: 96_000 })).reason, "durasi-tidak-wajar");
    // Sesi dibiarkan lebih lama dari batas waktu ditambah waktu tunggu.
    assert.equal((await play(eka, { typedMs: 10_000, startedAgoMs: 400_000 })).reason, "kedaluwarsa");
    // Penolakan dari pemeriksaan log di server Next.js.
    assert.equal((await play(eka, { reject: "ketikan-tidak-wajar" })).reason, "ketikan-tidak-wajar");

    const { rows } = await db.query("select count(*)::int as n from xp_transactions where user_id = $1", [eka]);
    assert.equal(rows[0].n, 0);
  });

  test("hasil di atas 180 WPM tidak diberi XP dan menjadi penandaan Moderasi", async () => {
    const fajar = await createUser(db, "Fajar");
    const result = await play(fajar, { score: 10, wpm: 181 });
    assert.equal(result.status, "ditolak");
    assert.equal(result.reason, "wpm-tidak-wajar");
    assert.equal(result.xp_awarded, 0);
    const { rows } = await db.query("select reason, detail, status from moderation_flags where user_id = $1", [fajar]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].reason, "meowtype-tidak-wajar");
    assert.equal(rows[0].detail.wpm, 181);
    assert.equal(rows[0].detail.max_wpm, 180);

    // Tepat di batas masih wajar.
    assert.equal((await play(fajar, { score: 10, wpm: 180 })).xp_awarded, 10);
  });

  test("dibatasi 6 sesi baru per menit", async () => {
    const gita = await createUser(db, "Gita");
    for (let index = 0; index < RULES.perMinute; index += 1) assert.ok((await start(gita)).id);
    assert.deepEqual(await start(gita), { error: "terlalu-sering" });
  });

  test("XP MeowType tidak masuk materi selesai, challenge selesai, maupun aktivitas belajar", async () => {
    const hana = await createUser(db, "Hana");
    await play(hana, { score: 10 });
    const progress = (await as(db, hana, "select get_my_progress() as p")).rows[0].p;
    assert.equal(progress.total_xp, 10, "ikut total XP dan rank");
    assert.equal(progress.lessons_completed, 0);
    assert.equal(progress.challenges_completed, 0);
    assert.deepEqual(progress.lessons, []);
    assert.deepEqual(progress.challenges, []);

    const achievements = (await as(db, hana, "select get_achievement_data() as a")).rows[0].a;
    assert.deepEqual(achievements.lessons, []);
    assert.deepEqual(achievements.attempts, [], "tidak menjadi hari aktif belajar");

    // Pengguna aktif di Laporan dihitung dari login dan aktivitas belajar, bukan XP MeowType.
    // Semua akun di database uji ini belum pernah login dan hanya punya XP MeowType.
    const active = (await db.query("select private.active_users_within(interval '7 days') as n")).rows[0].n;
    assert.equal(Number(active), 0);
  });

  test("pengguna hanya membaca permainannya sendiri dan tidak bisa menulis langsung", async () => {
    const ina = await createUser(db, "Ina");
    const joni = await createUser(db, "Joni");
    await play(ina, { score: 7 });
    assert.equal((await as(db, ina, "select count(*)::int as n from typing_sessions")).rows[0].n, 1);
    assert.equal((await as(db, joni, "select count(*)::int as n from typing_sessions")).rows[0].n, 0);
    await assert.rejects(as(db, ina, "insert into typing_sessions (user_id, text_id, mode, language, level, time_limit_seconds) values ($1, 'x', 'code-sprint', 'sql', 'mudah', 90)", [ina]), fails("permission denied"));
    await assert.rejects(as(db, ina, "update typing_sessions set score = 10"), fails("permission denied"));
    await assert.rejects(as(db, ina, "select start_typing_session($1, 'x', 'code-sprint', 'sql', 'mudah', 90, 6)", [ina]), fails("permission denied"));
  });

  test("ringkasan MeowType: XP minggu ini, nilai terbaik hari ini, dan rekor per mode, bahasa, dan tingkat", async () => {
    const kiki = await createUser(db, "Kiki");
    await play(kiki, { score: 6, wpm: 50, accuracy: 90 });
    await play(kiki, { score: 8, wpm: 40, accuracy: 85 });
    await play(kiki, { score: 8, wpm: 70, accuracy: 80 }, { mode: "locator-rush", level: "sedang", limit: 120 });
    const summary = (await as(db, kiki, "select get_my_meowtype() as s")).rows[0].s;
    assert.equal(summary.week_xp, 8);
    assert.equal(summary.lifetime_xp, 8);
    assert.equal(summary.today_best, 8);
    const records = Object.fromEntries(summary.records.map((r) => [`${r.mode}/${r.language ?? "-"}/${r.level}`, [r.score, r.wpm, r.accuracy]]));
    assert.deepEqual(records, { "code-sprint/javascript/mudah": [8, 40, 85], "locator-rush/-/sedang": [8, 70, 80] });
    assert.equal((await as(db, null, "select get_my_meowtype() as s").catch(() => ({ rows: [{ s: null }] }))).rows[0].s, null);
  });
});
