// Detail pengguna untuk Admin: peran dan kesepakatan Creator (Panduan Backend Konten B, PR 2).
import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { as, asAdmin, createDatabase, createUser, fails } from "./setup.mjs";

let db;
let admin;
let sari;

const detail = async (userId) => (await asAdmin(db, admin, "select admin_get_user($1) as data", [userId])).rows[0].data;

before(async () => {
  db = await createDatabase();
  admin = await createUser(db, "Admin Utama", ["admin"]);
  sari = await createUser(db, "Sari");
});

describe("admin_get_user: peran dan kesepakatan", () => {
  test("hanya Admin dengan sesi aal2 yang bisa membaca detail", async () => {
    await assert.rejects(as(db, admin, "select admin_get_user($1)", [sari]), fails("bukan_admin"));
    await assert.rejects(as(db, sari, "select admin_get_user($1)", [sari], { aal: "aal2" }), fails("bukan_admin"));
  });

  test("riwayat peran mencatat tambah dan cabut, terbaru di atas, beserta nama Admin", async () => {
    assert.deepEqual((await detail(sari)).role_history, []);

    await asAdmin(db, admin, "select admin_set_role($1, 'creator', 'tambah', 'Penulis tamu')", [sari]);
    await asAdmin(db, admin, "select admin_set_role($1, 'reviewer', 'tambah', 'Bantu review')", [sari]);
    await asAdmin(db, admin, "select admin_set_role($1, 'reviewer', 'cabut', 'Masa bantu selesai')", [sari]);

    const data = await detail(sari);
    assert.deepEqual(data.roles, ["student", "creator"]);
    assert.deepEqual(
      data.role_history.map((item) => [item.action, item.role, item.reason, item.admin_name]),
      [
        ["cabut", "reviewer", "Masa bantu selesai", "Admin Utama"],
        ["tambah", "reviewer", "Bantu review", "Admin Utama"],
        ["tambah", "creator", "Penulis tamu", "Admin Utama"],
      ],
    );
  });

  test("riwayat kesepakatan terbaru di atas, beserta pencatat", async () => {
    await asAdmin(db, admin, "select admin_record_agreement($1, current_date - 3, 'Kesepakatan v1')", [sari]);
    await asAdmin(db, admin, "select admin_record_agreement($1, current_date, 'Kesepakatan v2')", [sari]);

    const { agreements } = await detail(sari);
    assert.deepEqual(agreements.map((item) => [item.document, item.recorded_by_name]), [
      ["Kesepakatan v2", "Admin Utama"],
      ["Kesepakatan v1", "Admin Utama"],
    ]);
  });
});
