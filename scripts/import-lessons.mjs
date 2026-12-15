// Memindahkan isi lesson dari content/lessons ke tabel lesson_contents (PRD FR-15 "Peralihan ke
// database"). Aman dijalankan berulang: lesson dengan slug yang sama diperbarui, bukan diduplikasi,
// dan slug tidak pernah berubah. Lesson yang ada di database tetapi tidak punya file tidak dihapus,
// hanya dilaporkan.
//
// Jalankan setelah npm run check:lessons lulus (npm run import:lessons sudah menjalankannya):
//   npm run import:lessons                 -> memakai .env.local (DEV)
//   npm run import:lessons -- .env.uat.local
// Butuh NEXT_PUBLIC_SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY di file env tersebut. Halaman lesson
// memakai isi baru setelah build berikutnya.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { createClient } from "@supabase/supabase-js";
import matter from "gray-matter";

const CONTENT_DIR = "content/lessons";
const DEFAULT_AUTHOR = "Tim BelajarAutomation";
const envFile = process.argv[2] ?? ".env.local";

if (!existsSync(envFile)) {
  console.error(`File ${envFile} tidak ditemukan.`);
  process.exit(1);
}
process.loadEnvFile(envFile);

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceRoleKey) {
  console.error(`NEXT_PUBLIC_SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY wajib ada di ${envFile}.`);
  process.exit(1);
}

const rows = readdirSync(CONTENT_DIR)
  .filter((name) => statSync(path.join(CONTENT_DIR, name)).isDirectory())
  .flatMap((courseSlug) =>
    readdirSync(path.join(CONTENT_DIR, courseSlug))
      .filter((file) => file.endsWith(".mdx"))
      .map((file) => {
        const { data, content } = matter(readFileSync(path.join(CONTENT_DIR, courseSlug, file), "utf8"));
        return {
          course_slug: courseSlug,
          lesson_slug: path.basename(file, ".mdx"),
          status: data.status,
          author: data.author ?? DEFAULT_AUTHOR,
          sources: data.sources ?? [],
          body: content,
          updated_at: new Date().toISOString(),
        };
      })
  );

const client = createClient(url, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
console.log(`Mengimpor ${rows.length} lesson ke ${new URL(url).host} ...`);

const { error } = await client.from("lesson_contents").upsert(rows, { onConflict: "course_slug,lesson_slug" });
if (error) {
  console.error("Impor gagal:", error.message);
  process.exit(1);
}

const { data: stored, error: readError } = await client.from("lesson_contents").select("course_slug, lesson_slug, status");
if (readError) {
  console.error("Impor berhasil, tetapi hasilnya tidak terbaca:", readError.message);
  process.exit(1);
}

const fileKeys = new Set(rows.map((row) => `${row.course_slug}/${row.lesson_slug}`));
const orphans = stored.filter((row) => !fileKeys.has(`${row.course_slug}/${row.lesson_slug}`));
const publishedCount = stored.filter((row) => row.status === "published").length;
console.log(`Selesai: ${stored.length} lesson di database (${publishedCount} terbit).`);
if (orphans.length > 0) {
  console.warn(`Lesson di database tanpa file (tidak dihapus): ${orphans.map((row) => `${row.course_slug}/${row.lesson_slug}`).join(", ")}`);
}
