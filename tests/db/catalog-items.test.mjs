// Status roadmap dan latihan Playground di database (PRD FR-16 G): dibaca semua orang, diubah
// hanya lewat admin_set_catalog_item oleh service role (Server Action), dan tercatat di log Admin.
// Juga jumlah akun ditandai Moderasi di Dashboard Admin (PRD FR-16 A).
import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { as, asAdmin, createDatabase, createUser, fails } from "./setup.mjs";

let db;
let admin;
let sari;
let budi;

const asService = (sql, params = []) =>
  db.transaction(async (tx) => {
    await tx.exec("set local role service_role");
    return tx.query(sql, params);
  });

const setItem = (adminId, kind, id, beforeActive, active, reason = "Uji status katalog") =>
  asService("select admin_set_catalog_item($1, $2, $3, $4, $5, $6, $7) as row", [adminId, kind, id, `Judul ${id}`, beforeActive, active, reason]);

before(async () => {
  db = await createDatabase();
  admin = await createUser(db, "Admin Utama", ["admin"]);
  sari = await createUser(db, "Sari");
  budi = await createUser(db, "Budi");
});

describe("catalog_items", () => {
  test("hanya service role yang bisa mengubah; pengguna dan Admin tidak bisa langsung", async () => {
    const call = "select admin_set_catalog_item($1, $2, $3, $4, $5, $6, $7)";
    const args = [admin, "latihan", "kuis-dasar", "Kuis", true, false, "Uji status katalog"];
    await assert.rejects(asAdmin(db, admin, call, args), /permission denied/);
    await assert.rejects(as(db, null, call, args), /permission denied/);
    await assert.rejects(asAdmin(db, admin, "insert into catalog_items (kind, item_id, active) values ('latihan', 'x', false)"), /permission denied/);
  });

  test("pemanggil harus Admin aktif, alasan wajib, dan isian valid", async () => {
    await assert.rejects(setItem(sari, "latihan", "kuis-dasar", true, false), fails("bukan_admin"));
    await assert.rejects(setItem(admin, "latihan", "kuis-dasar", true, false, "abc"), fails("alasan_wajib"));
    await assert.rejects(setItem(admin, "course", "kuis-dasar", true, false), fails("isian_tidak_valid"));
    await assert.rejects(setItem(admin, "latihan", "Bukan Slug", true, false), fails("isian_tidak_valid"));
    await assert.rejects(setItem(admin, "latihan", "kuis-dasar", true, true), fails("status_sama"));
  });

  test("perubahan tersimpan, terbaca tamu, dan tercatat di log Admin", async () => {
    const { rows } = await setItem(admin, "latihan", "kuis-dasar", true, false, "Soal sedang diperbaiki");
    assert.deepEqual(rows[0].row, { kind: "latihan", item_id: "kuis-dasar", active: false });
    await setItem(admin, "roadmap", "qa-manual", true, false, "Jalur sedang disusun ulang");
    await setItem(admin, "latihan", "kuis-dasar", false, true, "Soal sudah diperbaiki");

    const read = await as(db, null, "select kind, item_id, active from catalog_items order by kind, item_id");
    assert.deepEqual(read.rows, [
      { kind: "latihan", item_id: "kuis-dasar", active: true },
      { kind: "roadmap", item_id: "qa-manual", active: false },
    ]);
    // Kolom pengubah tidak terbaca publik.
    await assert.rejects(as(db, null, "select updated_by from catalog_items"), /permission denied/);

    const logs = (await asAdmin(db, admin, "select admin_audit_log() as data")).rows[0].data.rows;
    assert.deepEqual(
      logs.map((log) => [log.action, log.reason, log.details.kind, log.details.before, log.details.after]),
      [
        ["catalog_item_update", "Soal sudah diperbaiki", "latihan", false, true],
        ["catalog_item_update", "Jalur sedang disusun ulang", "roadmap", true, false],
        ["catalog_item_update", "Soal sedang diperbaiki", "latihan", true, false],
      ],
    );
    assert.equal(logs[0].details.judul, "Judul kuis-dasar");
  });
});

describe("admin_dashboard_stats", () => {
  test("flagged_accounts menghitung akun dengan penandaan terbuka", async () => {
    const stats = async () => (await asAdmin(db, admin, "select admin_dashboard_stats(array[0, 100]) as s")).rows[0].s;
    assert.equal((await stats()).flagged_accounts, 0);

    const flag = (userId, reason, day, status = "terbuka") =>
      db.query("insert into moderation_flags (user_id, reason, flag_day, detail, status) values ($1, $2, $3, '{}', $4) returning id", [userId, reason, day, status]);
    await flag(sari, "lonjakan-xp", "2026-12-01");
    await flag(sari, "lesson-terlalu-cepat", "2026-12-01");
    await flag(budi, "lonjakan-xp", "2026-12-02", "diabaikan");
    assert.equal((await stats()).flagged_accounts, 1, "dua penandaan terbuka milik satu akun dihitung sekali");

    await assert.rejects(as(db, admin, "select admin_dashboard_stats(array[0])"), fails("bukan_admin"));
  });
});
