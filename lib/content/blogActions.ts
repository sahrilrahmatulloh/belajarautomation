"use server";

import { revalidateTag } from "next/cache";

import { getFileArticleSlugs } from "@/lib/blog";
import { BLOG_CACHE_TAG } from "@/lib/blogDatabase";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// Server Action untuk Terbitkan dan Tarik dari website (Panduan Backend Konten B5). Perubahan
// status tetap lewat fungsi database dari browser (sesi Admin aal2); di sini hanya bagian yang
// butuh server: slug yang tidak bentrok dengan artikel file, dan penyegaran cache blog.

const MAX_BASE_LENGTH = 100;

// Slug dari judul: huruf kecil, tanpa aksen, dipisah tanda hubung (sesuai aturan slug di database).
function slugify(title: string) {
  return title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_BASE_LENGTH)
    .replace(/-+$/g, "");
}

// Kandidat slug ke-attempt (1, 2, 3, ...) yang tidak dipakai artikel file mana pun, termasuk draf.
// Bentrok dengan artikel database ditolak admin_publish (slug_sudah_dipakai), lalu aplikasi
// mencoba kandidat berikutnya.
export async function blogSlugCandidate(title: string, attempt: number) {
  const base = slugify(title) || "artikel";
  const reserved = new Set(getFileArticleSlugs());
  let index = Math.max(1, Math.floor(attempt));
  let candidate = index === 1 ? base : `${base}-${index}`;
  while (reserved.has(candidate)) {
    index += 1;
    candidate = `${base}-${index}`;
  }
  return candidate;
}

// Menyegarkan blog setelah artikel database terbit atau ditarik. Hanya untuk Admin dengan sesi
// verifikasi dua langkah, agar cache tidak bisa dikosongkan sembarang orang. Langsung kedaluwarsa
// (bukan "max"), karena artikel yang ditarik tidak boleh tampil lagi ke pengunjung berikutnya.
export async function revalidateBlog() {
  const client = await createSupabaseServerClient();
  if (!client) return false;
  const { data, error } = await client.rpc("has_role", { required_role: "admin" });
  if (error || data !== true) return false;
  revalidateTag(BLOG_CACHE_TAG, { expire: 0 });
  return true;
}
