// Database uji untuk migrasi Supabase: PGlite (Postgres di Node, tanpa Docker) dengan tiruan
// auth dan storage, lalu seluruh migrasi di supabase/migrations dijalankan berurutan.
// Dipakai test di tests/db (npm run test:db).
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";

const MIGRATIONS_DIR = "supabase/migrations";

export async function createDatabase() {
  const db = new PGlite();
  await db.exec(readFileSync("tests/db/supabase-stubs.sql", "utf8"));
  const files = readdirSync(MIGRATIONS_DIR).filter((file) => file.endsWith(".sql")).sort();
  for (const file of files) {
    try {
      await db.exec(readFileSync(path.join(MIGRATIONS_DIR, file), "utf8"));
    } catch (error) {
      throw new Error(`Migrasi ${file} gagal: ${error.message}`);
    }
  }
  return db;
}

// Membuat akun (profil dan peran student dibuat trigger) beserta peran tambahan.
export async function createUser(db, name, roles = []) {
  const { rows } = await db.query(
    "insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id",
    [`${name}@contoh.test`, { full_name: name }],
  );
  const id = rows[0].id;
  for (const role of roles) {
    await db.query("insert into public.user_roles (user_id, role) values ($1, $2)", [id, role]);
  }
  return id;
}

// Menjalankan kueri sebagai pengguna login (role authenticated dengan klaim JWT), seperti
// permintaan dari aplikasi lewat PostgREST. userId null berarti tamu (anon).
// aal2 = sesi dengan verifikasi dua langkah, syarat peran Admin.
export async function as(db, userId, sql, params = [], { aal = "aal1" } = {}) {
  return db.transaction(async (tx) => {
    const claims = userId ? JSON.stringify({ sub: userId, role: "authenticated", aal }) : "{}";
    await tx.query("select set_config('request.jwt.claims', $1, true)", [claims]);
    await tx.exec(`set local role ${userId ? "authenticated" : "anon"}`);
    return tx.query(sql, params);
  });
}

export const asAdmin = (db, userId, sql, params = []) => as(db, userId, sql, params, { aal: "aal2" });

// Error database berupa kode (mis. 'bukan_pemilik'); dipakai assert.rejects.
export const fails = (code) => (error) => {
  if (!String(error.message).includes(code)) throw new Error(`Diharapkan error ${code}, didapat: ${error.message}`);
  return true;
};
