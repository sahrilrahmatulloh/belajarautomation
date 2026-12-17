// Kuis Modul dan aturan penyelesaian modul (PRD FR-04 A dan FR-05 v2.70): XP modul baru
// diberikan saat seluruh lesson selesai dan Kuis Modul lulus, bonus course saat seluruh modul
// selesai, modul tanpa Kuis Modul selesai dari lesson saja, dan modul lama tetap selesai.
import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { as, createDatabase, createUser, fails } from "./setup.mjs";

let db;

before(async () => {
  db = await createDatabase();
});

// Course uji: modul-1 berisi a dan b dengan Kuis Modul "kuis-1"; modul-2 berisi c tanpa Kuis Modul.
const MODULES = ["modul-1", "modul-2"];
const MODULE_1 = { key: "modul-1", lessons: ["a", "b"], quiz: "kuis-1" };
const MODULE_2 = { key: "modul-2", lessons: ["c"], quiz: null };

const lesson = (user, slug, module) =>
  db.query("select record_lesson_completion($1, 'course-uji', $2, $3, $4, $5, $6, 10, 50) as row", [user, slug, module.key, module.lessons, module.quiz, MODULES]).then(({ rows }) => rows[0].row);

const attempt = (user, slug, passed) =>
  db.query("select record_challenge_attempt($1, $2, 'quiz', $3, $4, 30) as row", [user, slug, passed ? 80 : 40, passed]).then(({ rows }) => rows[0].row);

const moduleDone = (user, module) =>
  db.query("select record_module_completion($1, 'course-uji', $2, $3, $4, $5, 10, 50) as row", [user, module.key, module.lessons, module.quiz, MODULES]).then(({ rows }) => rows[0].row);

const xpRows = (user) =>
  db.query("select source_type, source_id, xp from xp_transactions where user_id = $1 order by id", [user]).then(({ rows }) => rows);

describe("kuis modul", () => {
  test("modul dengan Kuis Modul baru selesai setelah kuis lulus", async () => {
    const sari = await createUser(db, "Sari");
    await lesson(sari, "a", MODULE_1);
    const last = await lesson(sari, "b", MODULE_1);
    assert.equal(last.module_bonus, false);
    assert.equal(last.xp_awarded, 0);
    assert.equal(last.lessons_completed, 2);

    // Kuis gagal: modul belum selesai.
    await attempt(sari, "kuis-1", false);
    assert.equal((await moduleDone(sari, MODULE_1)).module_bonus, false);

    await attempt(sari, "kuis-1", true);
    const done = await moduleDone(sari, MODULE_1);
    assert.equal(done.module_bonus, true);
    assert.equal(done.course_bonus, false);
    assert.equal(done.xp_awarded, 10);
    assert.equal(done.total_xp, 40);

    // Dipanggil ulang tidak memberi XP lagi.
    assert.equal((await moduleDone(sari, MODULE_1)).xp_awarded, 0);
  });

  test("Kuis Modul lulus sebelum lesson tuntas: modul selesai saat lesson terakhir", async () => {
    const budi = await createUser(db, "Budi");
    await attempt(budi, "kuis-1", true);
    await lesson(budi, "a", MODULE_1);
    assert.equal((await moduleDone(budi, MODULE_1)).module_bonus, false);
    const last = await lesson(budi, "b", MODULE_1);
    assert.equal(last.module_bonus, true);
    assert.equal(last.xp_awarded, 10);
  });

  test("modul tanpa Kuis Modul selesai dari lesson, dan bonus course saat seluruh modul selesai", async () => {
    const rina = await createUser(db, "Rina");
    // Modul-2 selesai lebih dulu: belum ada bonus course karena modul-1 belum selesai.
    const second = await lesson(rina, "c", MODULE_2);
    assert.deepEqual([second.module_bonus, second.course_bonus, second.xp_awarded], [true, false, 10]);

    await lesson(rina, "a", MODULE_1);
    await lesson(rina, "b", MODULE_1);
    await attempt(rina, "kuis-1", true);
    const done = await moduleDone(rina, MODULE_1);
    assert.deepEqual([done.module_bonus, done.course_bonus, done.xp_awarded], [true, true, 60]);
    assert.equal(done.total_xp, 30 + 10 + 10 + 50);

    assert.deepEqual(await xpRows(rina), [
      { source_type: "module", source_id: "course-uji/modul-2", xp: 10 },
      { source_type: "quiz", source_id: "kuis-1", xp: 30 },
      { source_type: "module", source_id: "course-uji/modul-1", xp: 10 },
      { source_type: "course", source_id: "course-uji", xp: 50 },
    ]);
  });

  test("modul yang selesai sebelum Kuis Modul ada tetap dihitung selesai", async () => {
    const dewi = await createUser(db, "Dewi");
    // Modul-1 selesai dengan aturan lama (lesson saja).
    await db.query("select private.add_xp($1, 'module', 'course-uji/modul-1', 10)", [dewi]);
    const done = await lesson(dewi, "c", MODULE_2);
    assert.deepEqual([done.module_bonus, done.course_bonus, done.xp_awarded], [true, true, 60]);
  });

  test("get_my_progress dan get_achievement_data memuat modul selesai", async () => {
    const eka = await createUser(db, "Eka");
    await lesson(eka, "c", MODULE_2);

    const progress = (await as(db, eka, "select get_my_progress() as row")).rows[0].row;
    assert.deepEqual(progress.modules, ["course-uji/modul-2"]);

    const data = (await as(db, eka, "select get_achievement_data() as row")).rows[0].row;
    assert.equal(data.modules.length, 1);
    assert.equal(data.modules[0].module, "course-uji/modul-2");
    assert.ok(data.modules[0].completed_at);
  });

  test("pencatat hanya bisa dipanggil service role", async () => {
    const fajar = await createUser(db, "Fajar");
    await assert.rejects(
      as(db, fajar, "select record_module_completion($1, 'course-uji', 'modul-2', $2, null, $3, 10, 50)", [fajar, ["c"], MODULES]),
      fails("permission denied")
    );
    await assert.rejects(
      as(db, fajar, "select record_lesson_completion($1, 'course-uji', 'c', 'modul-2', $2, null, $3, 10, 50)", [fajar, ["c"], MODULES]),
      fails("permission denied")
    );
  });
});
