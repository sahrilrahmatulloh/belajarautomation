// Pengumuman Admin di database (PRD FR-16 H): hanya Admin aal2 yang mengelola, jadwal dianggap
// terkirim saat waktunya tiba, pembatalan sebelum terkirim, dan pengguna hanya menerima pengumuman
// terkirim yang sesuai targetnya.
import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { as, asAdmin, createDatabase, createUser, fails } from "./setup.mjs";

let db;
let admin;
let sari;
let budi;

const SAVE = "select admin_save_announcement($1, $2, $3, $4, $5, $6, $7, $8, $9) as row";

const save = (actor, input, mode, { id = null, scheduledAt = null } = {}) =>
  asAdmin(db, actor, SAVE, [
    id,
    input.title ?? "Judul",
    input.body ?? "Isi pengumuman",
    input.href ?? "",
    input.group ?? "system",
    input.targetType ?? "semua",
    input.targetValue ?? null,
    mode,
    scheduledAt,
  ]).then(({ rows }) => rows[0].row);

const mine = (userId) => as(db, userId, "select my_announcements() as list").then(({ rows }) => rows[0].list);

before(async () => {
  db = await createDatabase();
  // Akun dibuat sedikit di masa lalu agar pengumuman yang terkirim sesudahnya ikut diterima.
  admin = await createUser(db, "Admin Utama", ["admin"]);
  sari = await createUser(db, "Sari", ["creator"]);
  budi = await createUser(db, "Budi");
  await db.query("update public.profiles set created_at = now() - interval '1 day'");
  await db.query("insert into public.membership_grants (user_id, tier, source, reason) values ($1, 'pro', 'manual', 'Uji membership')", [budi]);
});

describe("announcements", () => {
  test("hanya Admin dengan sesi aal2 yang bisa mengelola, tabel tidak terbaca langsung", async () => {
    const args = [null, "Judul", "Isi", "", "system", "semua", null, "kirim", null];
    await assert.rejects(as(db, admin, SAVE, args), fails("bukan_admin"));
    await assert.rejects(asAdmin(db, sari, SAVE, args), fails("bukan_admin"));
    await assert.rejects(as(db, null, SAVE, args), /permission denied/);
    await assert.rejects(as(db, sari, "select admin_announcements()"), fails("bukan_admin"));
    await assert.rejects(as(db, sari, "select * from announcements"), /permission denied/);
    await assert.rejects(as(db, null, "select my_announcements()"), /permission denied/);
  });

  test("isian divalidasi", async () => {
    await assert.rejects(save(admin, { title: "  " }, "draf"), fails("judul_wajib"));
    await assert.rejects(save(admin, { body: "" }, "kirim"), fails("isi_wajib"));
    await assert.rejects(save(admin, { title: "x".repeat(121) }, "draf"), fails("teks_terlalu_panjang"));
    await assert.rejects(save(admin, { href: "https://contoh.com" }, "kirim"), fails("tautan_tidak_valid"));
    await assert.rejects(save(admin, { href: "//contoh.com" }, "kirim"), fails("tautan_tidak_valid"));
    await assert.rejects(save(admin, { targetType: "membership", targetValue: "gold" }, "kirim"), fails("target_tidak_valid"));
    await assert.rejects(save(admin, { targetType: "semua", targetValue: "pro" }, "kirim"), fails("target_tidak_valid"));
    await assert.rejects(save(admin, {}, "jadwal"), fails("jadwal_wajib"));
    await assert.rejects(save(admin, {}, "jadwal", { scheduledAt: new Date(Date.now() - 60_000).toISOString() }), fails("jadwal_lewat"));
    await assert.rejects(save(admin, {}, "publikasikan"), fails("isian_tidak_valid"));
  });

  test("draf bisa diubah lalu dikirim; selain draf tidak bisa diubah", async () => {
    const draft = await save(admin, { title: "Draf awal", body: "" }, "draf");
    assert.equal(draft.status, "draf");
    assert.equal(draft.created_by_name, "Admin Utama");

    const sent = await save(admin, { title: "Kebijakan baru", body: "Baca kebijakan privasi terbaru.", href: "/privacy" }, "kirim", { id: draft.id });
    assert.equal(sent.id, draft.id);
    assert.equal(sent.status, "terkirim");
    assert.ok(sent.sent_at);

    await assert.rejects(save(admin, {}, "kirim", { id: draft.id }), fails("bukan_draf"));
    await assert.rejects(save(admin, {}, "kirim", { id: "00000000-0000-0000-0000-000000000000" }), fails("pengumuman_tidak_ditemukan"));

    const logs = await db.query("select action, details from admin_audit_logs where details ->> 'announcement_id' = $1 order by id", [draft.id]);
    assert.deepEqual(logs.rows.map((row) => row.action), ["announcement_draft", "announcement_send"]);
    assert.equal(logs.rows[1].details.judul, "Kebijakan baru");
    assert.equal(logs.rows[1].details.edited_draft, true);
  });

  test("pengguna hanya menerima pengumuman terkirim sesuai target", async () => {
    await save(admin, { title: "Untuk Pro", targetType: "membership", targetValue: "pro" }, "kirim");
    await save(admin, { title: "Untuk Creator", targetType: "peran", targetValue: "creator", group: "content" }, "kirim");
    await save(admin, { title: "Masih draf" }, "draf");

    const sariTitles = (await mine(sari)).map((item) => item.title);
    const budiTitles = (await mine(budi)).map((item) => item.title);
    assert.ok(sariTitles.includes("Kebijakan baru") && sariTitles.includes("Untuk Creator"));
    assert.ok(!sariTitles.includes("Untuk Pro") && !sariTitles.includes("Masih draf"));
    assert.ok(budiTitles.includes("Kebijakan baru") && budiTitles.includes("Untuk Pro"));
    assert.ok(!budiTitles.includes("Untuk Creator"));

    const item = (await mine(sari)).find((entry) => entry.title === "Kebijakan baru");
    assert.deepEqual(Object.keys(item).sort(), ["body", "group", "href", "id", "sent_at", "title"]);
    assert.equal(item.href, "/privacy");
  });

  test("pengguna baru tidak menerima pengumuman yang terkirim sebelum akunnya dibuat", async () => {
    const baru = await createUser(db, "Baru");
    assert.deepEqual(await mine(baru), []);
  });

  test("jadwal terkirim saat waktunya tiba dan bisa dibatalkan sebelum itu", async () => {
    const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const scheduled = await save(admin, { title: "Terjadwal nanti" }, "jadwal", { scheduledAt: future });
    assert.equal(scheduled.status, "terjadwal");
    assert.ok(!(await mine(budi)).some((item) => item.title === "Terjadwal nanti"));

    const cancelled = await asAdmin(db, admin, "select admin_cancel_announcement($1) as row", [scheduled.id]);
    assert.equal(cancelled.rows[0].row.status, "dibatalkan");
    await assert.rejects(asAdmin(db, admin, "select admin_cancel_announcement($1)", [scheduled.id]), fails("bukan_terjadwal"));

    // Jadwal yang waktunya sudah lewat dianggap terkirim pada waktu jadwalnya.
    const due = await save(admin, { title: "Jadwal tiba" }, "jadwal", { scheduledAt: future });
    await db.query("update announcements set scheduled_at = now() - interval '1 minute' where id = $1", [due.id]);
    const received = (await mine(budi)).find((item) => item.title === "Jadwal tiba");
    assert.ok(received);
    await assert.rejects(asAdmin(db, admin, "select admin_cancel_announcement($1)", [due.id]), fails("sudah_terkirim"));

    const { rows } = await asAdmin(db, admin, "select admin_announcements() as data");
    const listed = rows[0].data.rows.find((item) => item.id === due.id);
    assert.equal(listed.status, "terkirim");
    assert.equal(listed.sent_at, listed.scheduled_at);

    const actions = await db.query("select action from admin_audit_logs where details ->> 'announcement_id' = $1 order by id", [scheduled.id]);
    assert.deepEqual(actions.rows.map((row) => row.action), ["announcement_schedule", "announcement_cancel"]);
  });

  test("Admin melihat riwayat dan perkiraan penerima per target", async () => {
    const { rows } = await asAdmin(db, admin, "select admin_announcements() as data");
    const { audience, rows: history } = rows[0].data;
    assert.equal(audience.semua, 4);
    assert.equal(audience.pro, 1);
    assert.equal(audience.basic, 3);
    assert.equal(audience.creator, 1);
    assert.equal(audience.admin, 1);
    assert.equal(audience.student, 4);
    assert.ok(history.length >= 6);
    assert.ok(history.every((item) => ["draf", "terjadwal", "terkirim", "dibatalkan"].includes(item.status)));
  });
});
