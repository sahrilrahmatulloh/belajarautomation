// Status dibaca dan preferensi notifikasi di database (PRD 4.4): hanya milik sendiri yang terbaca,
// penulisan lewat fungsi yang memeriksa isian, dan baris lama dibersihkan.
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

describe("notification_reads", () => {
  test("menandai dibaca menyimpan id milik sendiri tanpa ganda", async () => {
    const { rows } = await as(db, sari, "select mark_notifications_read($1) as n", [["selamat-datang", "naik-rank-Explorer", "selamat-datang"]]);
    assert.equal(rows[0].n, 2);
    assert.equal((await as(db, sari, "select mark_notifications_read($1) as n", [["selamat-datang"]])).rows[0].n, 0);

    const own = await as(db, sari, "select notification_id from notification_reads order by notification_id");
    assert.deepEqual(own.rows.map((row) => row.notification_id), ["naik-rank-Explorer", "selamat-datang"]);
    assert.deepEqual((await as(db, budi, "select notification_id from notification_reads")).rows, []);
  });

  test("tidak bisa ditulis langsung, tamu ditolak, dan isian dibatasi", async () => {
    await assert.rejects(as(db, sari, "insert into notification_reads (user_id, notification_id) values ($1, 'x')", [sari]), /permission denied/);
    await assert.rejects(as(db, null, "select mark_notifications_read(array['x'])"), /permission denied/);
    await assert.rejects(as(db, sari, "select mark_notifications_read($1)", [[""]]), fails("isian_tidak_valid"));
    await assert.rejects(as(db, sari, "select mark_notifications_read($1)", [Array.from({ length: 501 }, (_, i) => `n-${i}`)]), fails("isian_tidak_valid"));
  });

  test("baris lebih dari 120 hari dibersihkan saat menandai dibaca", async () => {
    await db.query("insert into notification_reads (user_id, notification_id, read_at) values ($1, 'lama', now() - interval '130 days')", [budi]);
    await as(db, budi, "select mark_notifications_read(array['baru'])");
    assert.deepEqual((await as(db, budi, "select notification_id from notification_reads")).rows, [{ notification_id: "baru" }]);
  });
});

describe("notification_preferences", () => {
  test("preferensi tersimpan dan hanya terbaca pemiliknya", async () => {
    const saved = (await as(db, sari, "select save_notification_preferences($1, $2, $3) as p", [["role", "progress", "role"], true, { admin: ["moderasi"] }])).rows[0].p;
    assert.deepEqual(saved, { muted_groups: ["progress", "role"], email: true, role_muted: { admin: ["moderasi"] } });

    await as(db, sari, "select save_notification_preferences($1, $2, $3)", [[], false, {}]);
    const own = await as(db, sari, "select muted_groups, email, role_muted from notification_preferences");
    assert.deepEqual(own.rows, [{ muted_groups: [], email: false, role_muted: {} }]);
    assert.deepEqual((await as(db, budi, "select * from notification_preferences")).rows, []);
  });

  test("kelompok yang selalu aktif dan peran tak dikenal ditolak", async () => {
    const save = (muted, roles) => as(db, sari, "select save_notification_preferences($1, false, $2)", [muted, roles]);
    await assert.rejects(save(["transaction"], {}), fails("isian_tidak_valid"));
    await assert.rejects(save(["system"], {}), fails("isian_tidak_valid"));
    await assert.rejects(save([], { student: ["x"] }), fails("isian_tidak_valid"));
    await assert.rejects(save([], { admin: "moderasi" }), fails("isian_tidak_valid"));
    await assert.rejects(save([], { admin: [1] }), fails("isian_tidak_valid"));
    await assert.rejects(as(db, sari, "insert into notification_preferences (user_id) values ($1)", [sari]), /permission denied/);
  });
});
