// Log Aktivitas Admin (PRD FR-16 J): daftar, filter, hak akses, dan log yang tidak dapat diubah.
import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { as, asAdmin, createDatabase, createUser, fails } from "./setup.mjs";

let db;
let admin;
let admin2;
let sari;
let budi;

const list = async (args = {}, userId = admin) => {
  const { query = "", adminId = null, action = null, from = null, to = null, page = 1 } = args;
  const { rows } = await asAdmin(db, userId, "select admin_audit_log($1, $2, $3, $4, $5, $6) as data", [query, adminId, action, from, to, page]);
  return rows[0].data;
};

before(async () => {
  db = await createDatabase();
  admin = await createUser(db, "Admin Utama", ["admin"]);
  admin2 = await createUser(db, "Admin Kedua", ["admin"]);
  sari = await createUser(db, "Sari");
  budi = await createUser(db, "Budi");

  await asAdmin(db, admin, "select admin_adjust_xp($1, 500, 'Kompensasi bug kuis')", [sari]);
  await asAdmin(db, admin, "select admin_grant_membership($1, 'premium', 30, 'Hadiah penguji UAT')", [sari]);
  await asAdmin(db, admin2, "select admin_set_role($1, 'creator', 'tambah', 'Penulis tamu')", [budi]);
});

describe("admin_audit_log", () => {
  test("hanya Admin dengan sesi aal2", async () => {
    await assert.rejects(as(db, admin, "select admin_audit_log()"), fails("bukan_admin"));
    await assert.rejects(as(db, sari, "select admin_audit_log()", [], { aal: "aal2" }), fails("bukan_admin"));
    await assert.rejects(as(db, null, "select admin_audit_log()"), /permission denied/);
  });

  test("seluruh aksi terbaru di atas, beserta nama Admin dan target", async () => {
    const data = await list();
    assert.equal(data.total, 3);
    assert.equal(data.page_size, 20);
    assert.deepEqual(
      data.rows.map((row) => [row.action, row.admin_name, row.target_name, row.reason]),
      [
        ["role_add", "Admin Kedua", "Budi", "Penulis tamu"],
        ["membership_grant", "Admin Utama", "Sari", "Hadiah penguji UAT"],
        ["xp_correction", "Admin Utama", "Sari", "Kompensasi bug kuis"],
      ],
    );
    assert.deepEqual(data.rows[2].details, { amount: 500, total_after: 500 });
    assert.deepEqual(data.admins.map((item) => item.name), ["Admin Kedua", "Admin Utama"]);
  });

  test("pencarian, filter Admin, jenis aksi, dan tanggal WIB", async () => {
    assert.deepEqual((await list({ query: "HADIAH" })).rows.map((row) => row.action), ["membership_grant"]);
    assert.deepEqual((await list({ query: "budi" })).rows.map((row) => row.action), ["role_add"]);
    assert.deepEqual((await list({ adminId: admin2 })).rows.map((row) => row.action), ["role_add"]);
    assert.deepEqual((await list({ action: "xp_correction" })).rows.map((row) => row.reason), ["Kompensasi bug kuis"]);

    const today = (await db.query("select (now() at time zone 'Asia/Jakarta')::date::text as d")).rows[0].d;
    assert.equal((await list({ from: today, to: today })).total, 3);
    assert.equal((await list({ to: "2000-01-01" })).total, 0);
  });

  test("halaman berikutnya memuat 20 baris berikutnya", async () => {
    for (let index = 0; index < 20; index += 1) {
      await asAdmin(db, admin, "select admin_adjust_xp($1, 1, 'Koreksi berulang')", [budi]);
    }
    const first = await list();
    const second = await list({ page: 2 });
    assert.equal(first.total, 23);
    assert.equal(first.rows.length, 20);
    assert.equal(second.rows.length, 3);
    assert.equal(second.rows.at(-1).reason, "Kompensasi bug kuis");
  });
});

describe("log tidak dapat diubah atau dihapus", () => {
  test("pengguna login tidak bisa menulis langsung", async () => {
    await assert.rejects(asAdmin(db, admin, "update admin_audit_logs set reason = 'ubah'"), /permission denied/);
    await assert.rejects(asAdmin(db, admin, "delete from admin_audit_logs"), /permission denied/);
  });

  test("pemilik database pun ditolak mengubah, menghapus, atau mengosongkan log", async () => {
    await assert.rejects(db.query("update public.admin_audit_logs set reason = 'ubah'"), fails("log_tidak_dapat_diubah"));
    await assert.rejects(db.query("delete from public.admin_audit_logs"), fails("log_tidak_dapat_diubah"));
    await assert.rejects(db.query("truncate public.admin_audit_logs"), fails("log_tidak_dapat_diubah"));
  });

  test("akun yang dihapus hanya mengosongkan rujukan, isi log tetap", async () => {
    const before = (await db.query("select count(*)::int as n from public.admin_audit_logs where target_user = $1", [budi])).rows[0].n;
    await db.query("delete from auth.users where id = $1", [budi]);
    const after = await db.query("select count(*)::int as n from public.admin_audit_logs where target_user is null and reason in ('Penulis tamu', 'Koreksi berulang')");
    assert.equal(after.rows[0].n, before);
  });
});
