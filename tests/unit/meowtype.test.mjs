// Penilaian dan aturan XP MeowType (PRD FR-04 B): fungsi murni yang dipakai browser dan server.
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { MEOWTYPE_RULES } from "../../data/meowtype.ts";
import { TYPING_TEXTS } from "../../data/typingTexts.ts";
import { BACKSPACE, buildLayout, checkKeystrokes, scoreTyping } from "../../lib/meowtype/scoring.ts";
import { beatsRecord, ledgerOf, playGame, recordsOf, wibDay, wibWeekStart, xpGain, xpStatusMessage, xpStatusOf } from "../../lib/meowtype/rules.ts";

// Mengubah daftar tombol menjadi log ketikan berjarak tetap (ms).
const strokes = (keys, gap = 100) => keys.map((key, index) => [key, (index + 1) * gap]);
// Tombol yang harus diketik untuk teks: indentasi di awal baris tidak diketik.
const keysOf = (text) => buildLayout(text).typeable.map((index) => text[index]);

const TEN = "abcdefghij";

describe("penilaian", () => {
  test("ketikan sempurna mendapat nilai 10", () => {
    const result = scoreTyping(TEN, strokes(keysOf(TEN)), 90);
    assert.equal(result.score, 10);
    assert.equal(result.correct, 10);
    assert.equal(result.typos, 0);
    assert.equal(result.accuracy, 100);
    assert.equal(result.completed, true);
    // 10 karakter dalam 1 detik: (10 / 5) / (1/60) = 120 WPM.
    assert.equal(result.elapsedMs, 1000);
    assert.equal(result.wpm, 120);
  });

  test("typo yang dibetulkan dengan Backspace tetap mengurangi nilai", () => {
    const keys = ["a", "x", BACKSPACE, "b", ..."cdefghij"];
    const result = scoreTyping(TEN, strokes(keys), 90);
    assert.equal(result.completed, true);
    assert.equal(result.correct, 9);
    assert.equal(result.typos, 1);
    assert.equal(result.score, 9);
    assert.equal(result.accuracy, 90);
  });

  test("huruf yang terlewat menggeser ketikan dan dihitung salah", () => {
    // "c" terlewat: d..j diketik satu posisi lebih awal, lalu waktu habis.
    const keys = ["a", "b", ..."defghij"];
    const result = scoreTyping(TEN, strokes(keys), 90);
    assert.equal(result.completed, false);
    assert.equal(result.correct, 2);
    assert.equal(result.typos, 7);
    assert.equal(result.score, 2);
  });

  test("waktu habis di 60%: sisa karakter dihitung salah", () => {
    // 6 dari 10 karakter benar; ketikan setelah batas waktu diabaikan.
    const keys = [..."abcdef"];
    const late = [["g", 2500], ["h", 2600]];
    const result = scoreTyping(TEN, [...strokes(keys, 300), ...late], 2);
    assert.equal(result.completed, false);
    assert.equal(result.correct, 6);
    assert.equal(result.typed, 6);
    assert.equal(result.accuracy, 100);
    assert.equal(result.score, 6);
    assert.equal(result.elapsedMs, 2000);
  });

  test("indentasi di awal baris diisi otomatis dan tidak dihitung", () => {
    const text = "if (a) {\n  b();\n}";
    const layout = buildLayout(text);
    assert.deepEqual([...layout.indentation], [9, 10]);
    assert.equal(layout.typeable.length, text.length - 2);
    const result = scoreTyping(text, strokes(keysOf(text)), 90);
    assert.equal(result.total, text.length - 2);
    assert.equal(result.score, 10);
    // Mengetik spasi indentasi sendiri dihitung salah karena posisi itu sudah terisi.
    const extra = scoreTyping(text, strokes([..."if (a) {\n", " ", ..."b();\n}"]), 90);
    assert.ok(extra.typos >= 1);
  });

  test("nilai dibulatkan ke bawah", () => {
    // 19 dari 20 benar: 9,5 menjadi 9. 1 dari 20: 0,5 menjadi 0.
    const twenty = TEN + TEN;
    assert.equal(scoreTyping(twenty, strokes(["x", ...twenty.slice(1)]), 90).score, 9);
    assert.equal(scoreTyping(twenty, strokes(["a"]), 90).score, 0);
  });

  test("semua paket teks bisa diketik sempurna sampai nilai 10", () => {
    for (const item of TYPING_TEXTS) {
      const result = scoreTyping(item.text, strokes(keysOf(item.text), 20), 1000);
      assert.equal(result.score, 10, item.id);
    }
  });
});

describe("pemeriksaan log ketikan", () => {
  const rules = MEOWTYPE_RULES;

  test("log yang sah diterima", () => {
    const { problem, keystrokes } = checkKeystrokes(strokes(keysOf(TEN), 80), TEN.length, rules);
    assert.equal(problem, null);
    assert.equal(keystrokes.length, 10);
  });

  test("bentuk, tombol, atau urutan waktu yang tidak sah ditolak", () => {
    for (const value of [null, "abc", [["a"]], [["ab", 1]], [["\t", 1]], [["a", 5], ["b", 4]], [["a", Number.NaN]]]) {
      assert.equal(checkKeystrokes(value, 10, rules).problem, "log-tidak-valid", JSON.stringify(value));
    }
    assert.equal(checkKeystrokes(new Array(500).fill(["a", 1]), 10, rules).problem, "log-tidak-valid", "log terlalu panjang");
  });

  test("ketikan berturut-turut di bawah 15 ms ditolak sebagai tidak wajar", () => {
    const burst = [..."abcdefghij"].map((key, index) => [key, index * 5]);
    assert.equal(checkKeystrokes(burst, 10, rules).problem, "ketikan-tidak-wajar");
    // Sesekali dua tombol berdekatan masih wajar.
    const human = [["a", 0], ["b", 5], ["c", 120], ["d", 125], ["e", 250]];
    assert.equal(checkKeystrokes(human, 10, rules).problem, null);
  });
});

describe("XP MeowType", () => {
  const caps = MEOWTYPE_RULES;

  test("nilai terbaik harian menjadi XP, diberikan sebesar selisihnya", () => {
    assert.deepEqual(xpGain(6, { dayBest: 0, weekXp: 0, lifetimeXp: 0 }, caps), { awarded: 6, dayBest: 6 });
    assert.deepEqual(xpGain(8, { dayBest: 6, weekXp: 6, lifetimeXp: 6 }, caps), { awarded: 2, dayBest: 8 });
    assert.deepEqual(xpGain(5, { dayBest: 8, weekXp: 8, lifetimeXp: 8 }, caps), { awarded: 0, dayBest: 8 });
  });

  test("batas 30 XP per minggu dan 500 XP sepanjang waktu memotong selisih", () => {
    assert.equal(xpGain(10, { dayBest: 0, weekXp: 25, lifetimeXp: 25 }, caps).awarded, 5);
    assert.equal(xpGain(10, { dayBest: 0, weekXp: 30, lifetimeXp: 30 }, caps).awarded, 0);
    assert.equal(xpGain(10, { dayBest: 0, weekXp: 0, lifetimeXp: 497 }, caps).awarded, 3);
    assert.equal(xpGain(10, { dayBest: 0, weekXp: 0, lifetimeXp: 500 }, caps).awarded, 0);
  });

  test("hari dan minggu memakai WIB (Senin–Minggu)", () => {
    // Senin 14 Desember 2026 00.00 WIB = Minggu 13 Desember 17.00 UTC.
    const mondayWib = Date.parse("2026-12-13T17:00:00Z");
    assert.equal(wibDay(mondayWib) - wibDay(mondayWib - 1), 1, "pergantian hari tepat pukul 00.00 WIB");
    assert.equal(wibWeekStart(mondayWib), wibDay(mondayWib), "Senin adalah awal minggu");
    assert.equal(wibWeekStart(mondayWib - 1), wibDay(mondayWib) - 7, "Minggu malam masih minggu sebelumnya");
    // Minggu 20 Desember 2026 23.59 WIB masih minggu yang sama.
    assert.equal(wibWeekStart(Date.parse("2026-12-20T16:59:00Z")), wibDay(mondayWib));
  });

  test("lima status XP dengan teks PRD", () => {
    const message = (status, extra = {}) =>
      xpStatusMessage({ status, awarded: 3, dayBestBefore: 5, dayBest: 8, weekXp: 15, lifetimeXp: 15, ...extra }, caps);
    assert.equal(message("bertambah"), "+3 XP — nilai terbaik hari ini naik dari 5 ke 8. Sisa kuota minggu ini 15 XP.");
    assert.equal(message("tetap", { awarded: 0, dayBest: 9 }), "Belum menambah XP — nilai terbaik hari ini masih 9.");
    assert.equal(message("kuota-penuh"), "Kuota XP minggu ini sudah penuh (30/30). Kamu tetap bisa main untuk rekor pribadi.");
    assert.equal(message("batas-tercapai"), "Batas XP MeowType sudah tercapai (500/500). Kamu tetap bisa main untuk rekor pribadi.");
    assert.equal(message("tidak-wajar"), "Hasil ini tidak dapat diberi XP.");

    assert.equal(xpStatusOf(3, 15, 15, caps), "bertambah");
    assert.equal(xpStatusOf(0, 12, 12, caps), "tetap");
    assert.equal(xpStatusOf(0, 30, 40, caps), "kuota-penuh");
    assert.equal(xpStatusOf(0, 30, 500, caps), "batas-tercapai");
    assert.equal(xpStatusOf(5, 5, 5, caps, true), "tidak-wajar");
  });

  test("rekor pribadi: nilai, lalu WPM, lalu akurasi", () => {
    const record = { score: 8, wpm: 60, accuracy: 95 };
    assert.equal(beatsRecord({ score: 9, wpm: 40, accuracy: 80 }, record), true);
    assert.equal(beatsRecord({ score: 8, wpm: 61, accuracy: 90 }, record), true);
    assert.equal(beatsRecord({ score: 8, wpm: 60, accuracy: 95 }, record), false);
    assert.equal(beatsRecord({ score: 7, wpm: 99, accuracy: 100 }, record), false);
    assert.equal(beatsRecord(record, null), true);
  });
});

describe("riwayat akun demo", () => {
  const MONDAY = Date.parse("2026-12-13T17:00:00Z"); // Senin 14 Desember 2026 00.00 WIB
  const base = { mode: "code-sprint", language: "javascript", level: "mudah", wpm: 50, accuracy: 90, rejected: false };
  const play = (games, score, finishedAt, extra = {}) => playGame(games, { ...base, score, finishedAt, ...extra }, MEOWTYPE_RULES);

  test("aturan XP sama dengan server: selisih nilai terbaik harian, ganti hari pukul 00.00 WIB", () => {
    let games = [];
    const first = play(games, 6, MONDAY + 3_600_000);
    games = [first.game];
    assert.equal(first.xp.awarded, 6);
    const second = play(games, 9, MONDAY + 7_200_000);
    games.push(second.game);
    assert.deepEqual([second.xp.awarded, second.xp.dayBestBefore, second.xp.status], [3, 6, "bertambah"]);
    // Selasa 00.00 WIB: nilai terbaik hari baru mulai dari 0.
    const tuesday = play(games, 5, MONDAY + 86_400_000);
    assert.deepEqual([tuesday.xp.awarded, tuesday.xp.dayBestBefore, tuesday.xp.weekXp], [5, 0, 14]);
  });

  test("hasil yang ditolak tanpa XP dan tidak menjadi rekor", () => {
    const rejected = play([], 10, MONDAY, { wpm: 200, rejected: true });
    assert.equal(rejected.xp.status, "tidak-wajar");
    assert.equal(rejected.xp.awarded, 0);
    assert.deepEqual(recordsOf([rejected.game]), []);
    assert.equal(ledgerOf([{ ...rejected.game, xp: 10 }], MONDAY).lifetimeXp, 0);
  });

  test("kuota minggu lalu tidak terbawa ke minggu ini", () => {
    const lastWeek = { ...base, score: 10, xp: 30, finishedAt: MONDAY - 1 };
    assert.equal(ledgerOf([lastWeek], MONDAY).weekXp, 0);
    assert.equal(ledgerOf([lastWeek], MONDAY - 2).weekXp, 30);
    assert.equal(play([lastWeek], 7, MONDAY).xp.awarded, 7);
  });

  test("rekor per mode, bahasa, dan tingkat", () => {
    const games = [
      { ...base, score: 8, wpm: 40, xp: 0, finishedAt: MONDAY },
      { ...base, score: 8, wpm: 60, xp: 0, finishedAt: MONDAY },
      { ...base, mode: "locator-rush", language: null, score: 5, xp: 0, finishedAt: MONDAY },
    ];
    const records = recordsOf(games).map((r) => [r.mode, r.language, r.score, r.wpm]);
    assert.deepEqual(records, [["code-sprint", "javascript", 8, 60], ["locator-rush", null, 5, 50]]);
  });
});
