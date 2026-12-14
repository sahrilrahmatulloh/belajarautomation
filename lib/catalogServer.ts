import "server-only";

import { unstable_cache } from "next/cache";

import { CatalogEntry, CatalogItemOverrides, catalogItemKey, CatalogOverrides, getCourses, setCatalogItemOverrides, setCatalogOverrides } from "@/lib/catalog";
import { createSupabasePublicClient } from "@/lib/supabase/public";
import { Course } from "@/types/Course";

// Status katalog dari tabel course_catalog (PRD FR-16 G). Dibaca sebagai tamu dan di-cache di
// server dengan tag "catalog", jadi pengunjung tidak memicu kueri database (PRD 8.2). Perubahan
// oleh Admin menyegarkannya lewat revalidateTag (app/admin/katalog/actions.ts).

export const CATALOG_CACHE_TAG = "catalog";
// Batas aman bila revalidasi terlewat, mis. Supabase sedang tidak bisa dihubungi saat build.
const REVALIDATE_SECONDS = 3600;

interface CatalogRow {
  course_slug: string;
  availability: CatalogEntry["availability"];
  content_status: CatalogEntry["contentStatus"];
  access: CatalogEntry["access"];
  released_at: string | null;
}

export function toOverrides(rows: CatalogRow[]): CatalogOverrides {
  return Object.fromEntries(
    rows.map((row) => [
      row.course_slug,
      { availability: row.availability, contentStatus: row.content_status, access: row.access, releasedAt: row.released_at },
    ])
  );
}

// Tanpa cache, untuk Admin yang akan mengubah katalog.
export async function readCatalogOverrides(): Promise<CatalogOverrides | null> {
  const client = createSupabasePublicClient();
  if (!client) return {};
  const { data, error } = await client.from("course_catalog").select("course_slug, availability, content_status, access, released_at");
  if (error || !data) {
    console.error("Katalog database tidak terbaca:", error?.message);
    return null;
  }
  return toOverrides(data as CatalogRow[]);
}

// Katalog tetap tampil dari file bila database tidak bisa dihubungi.
export const getCatalogOverrides = unstable_cache(async () => (await readCatalogOverrides()) ?? {}, ["course-catalog"], {
  tags: [CATALOG_CACHE_TAG],
  revalidate: REVALIDATE_SECONDS,
});

// Status roadmap dan latihan (tabel catalog_items), tanpa cache, untuk Admin yang akan mengubahnya.
export async function readCatalogItemOverrides(): Promise<CatalogItemOverrides | null> {
  const client = createSupabasePublicClient();
  if (!client) return {};
  const { data, error } = await client.from("catalog_items").select("kind, item_id, active");
  if (error || !data) {
    console.error("Status roadmap dan latihan tidak terbaca:", error?.message);
    return null;
  }
  return Object.fromEntries((data as { kind: "roadmap" | "latihan"; item_id: string; active: boolean }[]).map((row) => [catalogItemKey(row.kind, row.item_id), row.active]));
}

// Tag cache sama dengan katalog course, jadi satu revalidasi menyegarkan keduanya.
export const getCatalogItemOverrides = unstable_cache(async () => (await readCatalogItemOverrides()) ?? {}, ["catalog-items"], {
  tags: [CATALOG_CACHE_TAG],
  revalidate: REVALIDATE_SECONDS,
});

// Dipanggil di awal halaman server yang memakai status course, sebelum komponen di bawahnya
// dirender, agar getCourses(), getRoadmaps(), dan getChallenges() di halaman itu memakai status
// dari database.
export async function loadCatalog(): Promise<Course[]> {
  const [overrides, items] = await Promise.all([getCatalogOverrides(), getCatalogItemOverrides()]);
  setCatalogOverrides(overrides);
  setCatalogItemOverrides(items);
  return getCourses();
}
