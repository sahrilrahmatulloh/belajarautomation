// Status katalog course di database (PRD FR-16 G): dibaca semua orang, diubah hanya lewat
// admin_set_course_catalog oleh service role (Server Action), dan tercatat di log Admin.
import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { as, asAdmin, createDatabase, createUser, fails } from "./setup.mjs";

let db;
let admin;
let sari;

const asService = (sql, params = []) =>
  db.transaction(async (tx) => {
    await tx.exec("set local role service_role");
    return tx.query(sql, params);
  });

const FREE_COMING = { availability: "coming-soon", content_status: "draft", access: "free" };

const setCatalog = (adminId, slug, before, after, reason = "Uji perubahan katalog") =>
  asService("select admin_set_course_catalog($1, $2, $3, $4, $5, $6, $7, $8) as row", [
    adminId,
    slug,
    `Judul ${slug}`,
    before,
    after.availability,
    after.content_status,
    after.access,
    reason,
  ]);

before(async () => {
  db = await createDatabase();
  admin = await createUser(db, "Admin Utama", ["admin"]);
  sari = await createUser(db, "Sari");
});

describe("course_catalog", () => {
  test("hanya service role yang bisa mengubah; pengguna dan Admin tidak bisa langsung", async () => {
    const args = [admin, "cucumber", "Cucumber", FREE_COMING, "coming-soon", "ready", "free", "Uji perubahan katalog"];
    const call = "select admin_set_course_catalog($1, $2, $3, $4, $5, $6, $7, $8)";
    await assert.rejects(asAdmin(db, admin, call, args), /permission denied/);
    await assert.rejects(as(db, null, call, args), /permission denied/);
    await assert.rejects(asAdmin(db, admin, "insert into course_catalog (course_slug, availability, content_status, access) values ('x', 'available', 'ready', 'free')"), /permission denied/);
  });

  test("pemanggil harus Admin aktif dan alasan wajib", async () => {
    await assert.rejects(setCatalog(sari, "cucumber", FREE_COMING, { ...FREE_COMING, content_status: "ready" }), fails("bukan_admin"));
    await assert.rejects(setCatalog(admin, "cucumber", FREE_COMING, { ...FREE_COMING, content_status: "ready" }, "abc"), fails("alasan_wajib"));
    await assert.rejects(setCatalog(admin, "Bukan Slug", FREE_COMING, FREE_COMING), fails("isian_tidak_valid"));
    await assert.rejects(setCatalog(admin, "cucumber", FREE_COMING, { ...FREE_COMING, access: "gratis" }), fails("isian_tidak_valid"));
  });

  test("perubahan tersimpan, terbaca tamu, dan tercatat di log Admin", async () => {
    const { rows } = await setCatalog(admin, "cucumber", FREE_COMING, { availability: "available", content_status: "ready", access: "free" }, "Materi sudah lengkap");
    const today = (await db.query("select (now() at time zone 'Asia/Jakarta')::date::text as d")).rows[0].d;
    assert.deepEqual(rows[0].row, { course_slug: "cucumber", availability: "available", content_status: "ready", access: "free", released_at: today });

    const read = await as(db, null, "select course_slug, availability, access from course_catalog");
    assert.deepEqual(read.rows, [{ course_slug: "cucumber", availability: "available", access: "free" }]);

    const log = (await asAdmin(db, admin, "select admin_audit_log() as data")).rows[0].data.rows[0];
    assert.equal(log.action, "catalog_course_update");
    assert.equal(log.reason, "Materi sudah lengkap");
    assert.equal(log.target_user, null);
    assert.deepEqual(log.details, {
      course_slug: "cucumber",
      judul: "Judul cucumber",
      before: FREE_COMING,
      after: { availability: "available", content_status: "ready", access: "free" },
    });
  });

  test("tanggal tersedia dipertahankan selama tetap tersedia, dan dikosongkan saat ditutup", async () => {
    const available = { availability: "available", content_status: "ready", access: "free" };
    await db.query("update course_catalog set released_at = '2026-01-02' where course_slug = 'cucumber'");
    let { rows } = await setCatalog(admin, "cucumber", available, { ...available, content_status: "draft" });
    assert.equal(rows[0].row.released_at, "2026-01-02");
    ({ rows } = await setCatalog(admin, "cucumber", available, { ...available, availability: "coming-soon" }));
    assert.equal(rows[0].row.released_at, null);
  });

  test("course gratis tidak bisa dijadikan premium setelah ada yang mempelajarinya", async () => {
    const free = { availability: "available", content_status: "ready", access: "free" };
    await setCatalog(admin, "selenium", free, { ...free, access: "premium" });

    await db.query("insert into lesson_progress (user_id, course_slug, lesson_slug) values ($1, 'playwright', 'pengenalan')", [sari]);
    await assert.rejects(setCatalog(admin, "playwright", free, { ...free, access: "premium" }), fails("course_sudah_dipelajari"));
    // Premium ke gratis tetap boleh.
    await setCatalog(admin, "selenium", { ...free, access: "premium" }, free);
  });
});
