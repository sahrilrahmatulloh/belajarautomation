// Leaderboard dari snapshot berkala (PRD FR-06, 7.9): posisi Global dan per rank, akun yang
// memilih tidak tampil tetap melihat posisinya, dan hanya 50 teratas yang dikirim.
import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { as, createDatabase, createUser } from "./setup.mjs";

let db;
const users = {};

async function addUser(name, xp, { show = true } = {}) {
  const id = await createUser(db, name);
  await db.query("update profiles set username = $2, show_on_leaderboard = $3 where id = $1", [id, name.toLowerCase(), show]);
  await db.query("insert into user_xp_summary (user_id, total_xp) values ($1, $2) on conflict (user_id) do update set total_xp = excluded.total_xp", [id, xp]);
  users[name] = id;
  return id;
}

const setXp = (id, xp) => db.query("update user_xp_summary set total_xp = $2 where user_id = $1", [id, xp]);
const board = (user) => as(db, user, "select * from get_leaderboard()").then((result) => result.rows);
const own = async (user) => (await board(user)).find((row) => row.is_current_user);
const expire = () => db.query("update leaderboard_snapshot_meta set refreshed_at = now() - interval '6 minutes'");

before(async () => {
  db = await createDatabase();
  await addUser("Ayu", 5000);
  await addUser("Budi", 1000);
  await addUser("Citra", 950);
  await addUser("Dodi", 400);
  await addUser("Eka", 920, { show: false });
});

describe("leaderboard_snapshot", () => {
  test("posisi Global dan per rank dari snapshot, termasuk jumlah peserta lain", async () => {
    const rows = await board(users.Citra);
    assert.deepEqual(rows.filter((row) => !row.is_current_user).map((row) => row.username), ["ayu", "budi", "dodi"]);
    const me = rows.find((row) => row.is_current_user);
    // Practitioner: Budi 1000, Citra 950; Eka memilih tidak tampil sehingga tidak dihitung.
    assert.deepEqual(
      { global: me.global_position, rank: me.rank_position, globalTotal: me.global_total, rankTotal: me.rank_total },
      { global: 3, rank: 2, globalTotal: 3, rankTotal: 1 }
    );
  });

  test("akun yang memilih tidak tampil melihat posisinya tanpa tampil untuk orang lain", async () => {
    const me = await own(users.Eka);
    assert.equal(me.show_on_leaderboard, false);
    assert.deepEqual([me.global_position, me.rank_position], [4, 3]);
    assert.ok(!(await board(users.Ayu)).some((row) => row.username === "eka"));
  });

  test("XP pemanggil terbaru langsung dihitung, XP orang lain menunggu snapshot berikutnya", async () => {
    await setXp(users.Dodi, 1200);
    await setXp(users.Budi, 100);
    const me = await own(users.Dodi);
    assert.equal(me.total_xp, 1200);
    // Terhadap snapshot: Ayu 5000 di atas; Budi masih 1000 di snapshot.
    assert.deepEqual([me.global_position, me.rank_position], [2, 1]);
    assert.equal((await board(users.Ayu)).find((row) => row.username === "budi").total_xp, 1000);

    await expire();
    const rows = await board(users.Ayu);
    assert.equal(rows.find((row) => row.username === "budi").total_xp, 100);
    assert.deepEqual((await own(users.Dodi)).global_position, 2);
  });

  test("nama dan status disembunyikan langsung berlaku tanpa menunggu snapshot", async () => {
    await db.query("update profiles set display_name = 'Citra Baru' where id = $1", [users.Citra]);
    await db.query("update profiles set hidden_from_leaderboard = true where id = $1", [users.Budi]);
    const rows = await board(users.Ayu);
    assert.equal(rows.find((row) => row.username === "citra").display_name, "Citra Baru");
    assert.ok(!rows.some((row) => row.username === "budi"));
    assert.equal(await own(users.Budi), undefined);
    await db.query("update profiles set hidden_from_leaderboard = false where id = $1", [users.Budi]);
  });

  test("hanya 50 teratas Global dan 50 teratas rank pemanggil yang dikirim", async () => {
    for (let index = 0; index < 60; index += 1) await addUser(`Atas${index}`, 6000 + index);
    await expire();
    const rows = await board(users.Dodi);
    const others = rows.filter((row) => !row.is_current_user);
    // 51 teratas Global (cadangan satu baris untuk pemanggil) ditambah peserta rank Practitioner.
    assert.equal(others.filter((row) => row.total_xp >= 6000).length, 51);
    assert.ok(others.some((row) => row.username === "citra"), "peserta rank yang sama tetap dikirim");
    const me = rows.find((row) => row.is_current_user);
    assert.equal(me.global_position, 62);
    assert.equal(me.global_total, 63);
  });
});
