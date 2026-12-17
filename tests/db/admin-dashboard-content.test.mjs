// Angka konten di Dashboard Admin akun sungguhan (PRD FR-16 A): jumlah per status, Menunggu Review
// tanpa Reviewer, dan yang menunggu lebih dari 3 hari. Versi yang sudah digantikan tidak dihitung.
import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { as, asAdmin, createDatabase, createUser, fails } from "./setup.mjs";

let db;
let admin;
let creator;
let reviewer;

const DAY_MS = 86_400_000;
const ago = (ms) => new Date(Date.now() - ms).toISOString();

function add(fields) {
  const columns = Object.keys(fields);
  const placeholders = columns.map((_, index) => "$" + (index + 2));
  return db.query(
    "insert into content_items (author_id, " + columns.join(", ") + ") values ($1, " + placeholders.join(", ") + ")",
    [creator, ...Object.values(fields)],
  );
}

before(async () => {
  db = await createDatabase();
  admin = await createUser(db, "Admin Utama", ["admin"]);
  creator = await createUser(db, "Citra", ["creator"]);
  reviewer = await createUser(db, "Rina", ["reviewer"]);
});

describe("admin_dashboard_stats konten", () => {
  test("menghitung konten per status, belum ditugaskan, dan menunggu lama", async () => {
    const stats = async () => (await asAdmin(db, admin, "select admin_dashboard_stats(array[0]) as s")).rows[0].s;
    assert.deepEqual((await stats()).content_by_status, { draf: 0, "menunggu-review": 0, "perlu-revisi": 0, disetujui: 0, terbit: 0 });

    await add({ status: "draf" });
    await add({ status: "draf" });
    await add({ status: "menunggu-review", submitted_at: ago(60_000) });
    await add({ status: "menunggu-review", submitted_at: ago(4 * DAY_MS + 60_000) });
    await add({ status: "menunggu-review", reviewer_id: reviewer, submitted_at: ago(3 * DAY_MS + 60_000) });
    await add({ status: "perlu-revisi" });
    await add({ status: "disetujui" });
    await add({ status: "terbit", slug: "artikel-baru" });
    await add({ status: "terbit", slug: "artikel-lama", superseded_at: ago(0) });

    const result = await stats();
    assert.deepEqual(result.content_by_status, { draf: 2, "menunggu-review": 3, "perlu-revisi": 1, disetujui: 1, terbit: 1 });
    assert.equal(result.unassigned_review, 2);
    assert.equal(result.long_waiting_review, 1, "3 hari lebih sedikit belum dihitung; 4 hari penuh dihitung");

    await assert.rejects(as(db, creator, "select admin_dashboard_stats(array[0])"), fails("bukan_admin"));
  });
});
