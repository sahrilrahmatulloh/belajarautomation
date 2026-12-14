// Mode Maintenance di database (PRD FR-16 K): status dibaca semua orang, jadwal dikelola Admin aal2
// dengan alasan, satu jadwal berjalan, pengumuman otomatis ke semua pengguna, dan log Admin.
import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { as, asAdmin, createDatabase, createUser, fails } from "./setup.mjs";

let db;
let admin;
let sari;

const SAVE = "select admin_save_maintenance($1, $2, $3, $4, $5, $6, $7, $8) as row";
const inMinutes = (minutes) => new Date(Date.now() + minutes * 60_000).toISOString();

const save = (actor, { id = null, start = inMinutes(40), end = inMinutes(100), prep = 30, message = "Perbaikan database.", reason = "Pembaruan server" } = {}) =>
  asAdmin(db, actor, SAVE, [id, start, end, prep, message, reason, "Jadwal maintenance", `Situs tidak dapat diakses. ${message}`]).then(({ rows }) => rows[0].row);

const status = (userId = null) => as(db, userId, "select maintenance_status() as s").then(({ rows }) => rows[0].s);

before(async () => {
  db = await createDatabase();
  admin = await createUser(db, "Admin Utama", ["admin"]);
  sari = await createUser(db, "Sari");
});

describe("maintenance_windows", () => {
  test("tabel tidak terbaca langsung; status terbaca tamu; fungsi Admin butuh aal2", async () => {
    await assert.rejects(as(db, sari, "select * from maintenance_windows"), /permission denied/);
    assert.deepEqual(await status(), { current: null, last_ended: null });
    await assert.rejects(as(db, admin, "select admin_maintenance_windows()"), fails("bukan_admin"));
    await assert.rejects(as(db, null, "select maintenance_bypass()"), /permission denied/);
  });

  test("maintenance_bypass hanya untuk Admin aktif, tanpa syarat aal2", async () => {
    const bypass = async (userId) => (await as(db, userId, "select maintenance_bypass() as b")).rows[0].b;
    assert.equal(await bypass(admin), true);
    assert.equal(await bypass(sari), false);
  });

  test("isian divalidasi", async () => {
    await assert.rejects(save(admin, { prep: 15 }), fails("persiapan_tidak_valid"));
    await assert.rejects(save(admin, { start: inMinutes(10), prep: 30 }), fails("mulai_terlalu_cepat"));
    await assert.rejects(save(admin, { end: inMinutes(30) }), fails("selesai_tidak_valid"));
    await assert.rejects(save(admin, { message: "  " }), fails("pesan_wajib"));
    await assert.rejects(save(admin, { reason: "abc" }), fails("alasan_wajib"));
    await assert.rejects(save(sari), fails("bukan_admin"));
  });

  test("menjadwalkan mengirim pengumuman, mencatat log, dan hanya satu jadwal berjalan", async () => {
    const saved = await save(admin);
    assert.equal(saved.status, "terjadwal");
    assert.equal(saved.created_by_name, "Admin Utama");

    const current = (await status()).current;
    assert.equal(current.id, saved.id);
    assert.equal(current.message, "Perbaikan database.");
    assert.equal(current.created_by, undefined);

    await assert.rejects(save(admin), fails("maintenance_sudah_dijadwalkan"));

    const notices = await db.query("select title, notif_group, target_type, status from announcements");
    assert.deepEqual(notices.rows, [{ title: "Jadwal maintenance", notif_group: "system", target_type: "semua", status: "terkirim" }]);
    const log = await db.query("select action, reason from admin_audit_logs where details ->> 'maintenance_id' = $1", [saved.id]);
    assert.deepEqual(log.rows, [{ action: "maintenance_schedule", reason: "Pembaruan server" }]);
  });

  test("jadwal diubah dan dibatalkan sebelum Aktif, masing-masing dengan pengumuman", async () => {
    const current = (await status()).current;
    const updated = await save(admin, { id: current.id, start: inMinutes(70), end: inMinutes(130), prep: 60, message: "Jadwal digeser." });
    assert.equal(updated.prep_minutes, 60);
    await assert.rejects(asAdmin(db, admin, "select admin_end_maintenance($1, $2)", [current.id, "Belum aktif tapi diakhiri"]), fails("maintenance_belum_aktif"));

    const cancelled = await asAdmin(db, admin, "select admin_cancel_maintenance($1, $2, $3, $4) as row", [current.id, "Tidak jadi diperbaiki", "Maintenance dibatalkan", "Situs tetap dapat digunakan."]);
    assert.equal(cancelled.rows[0].row.status, "dibatalkan");
    assert.equal((await status()).current, null);

    const actions = await db.query("select action from admin_audit_logs where details ->> 'maintenance_id' = $1 order by id", [current.id]);
    assert.deepEqual(actions.rows.map((row) => row.action), ["maintenance_schedule", "maintenance_update", "maintenance_cancel"]);
    assert.equal((await db.query("select count(*)::int as n from announcements")).rows[0].n, 3);
  });

  test("maintenance Aktif tidak bisa diubah atau dibatalkan, hanya diakhiri", async () => {
    const saved = await save(admin, { message: "Migrasi data." });
    await db.query("update maintenance_windows set start_at = now() - interval '1 minute' where id = $1", [saved.id]);

    await assert.rejects(save(admin, { id: saved.id }), fails("maintenance_aktif"));
    await assert.rejects(asAdmin(db, admin, "select admin_cancel_maintenance($1, $2, $3, $4)", [saved.id, "Batal saat aktif", "Judul", "Isi"]), fails("maintenance_aktif"));

    const ended = await asAdmin(db, admin, "select admin_end_maintenance($1, $2) as row", [saved.id, "Perbaikan selesai diperiksa"]);
    assert.equal(ended.rows[0].row.status, "selesai");
    assert.equal(ended.rows[0].row.ended_by_name, "Admin Utama");

    const after = await status();
    assert.equal(after.current, null);
    assert.equal(after.last_ended.id, saved.id);
    await assert.rejects(asAdmin(db, admin, "select admin_end_maintenance($1, $2)", [saved.id, "Diakhiri dua kali"]), fails("maintenance_belum_aktif"));

    const history = (await asAdmin(db, admin, "select admin_maintenance_windows() as list")).rows[0].list;
    assert.deepEqual(history.map((item) => item.status), ["selesai", "dibatalkan"]);
  });
});
