"use server";

import { revalidateTag } from "next/cache";

import { CHALLENGES } from "@/data/challenges";
import { COURSES } from "@/data/courses";
import { ROADMAPS } from "@/data/roadmap";
import { applyCatalog, canBeAvailable, CatalogItemKind, catalogItemKey, CatalogItemOverrides, CatalogOverrides, inactiveChallengeSlugs } from "@/lib/catalog";
import { CATALOG_CACHE_TAG, readCatalogItemOverrides, readCatalogOverrides } from "@/lib/catalogServer";
import { freeXpTotal, isRequiredFree, MASTER_XP, modulesWithoutQuiz, modulesWithoutQuizMessage } from "@/lib/content/catalogRules";
import { isDev } from "@/lib/env";
import { formatNumber } from "@/lib/format";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { CourseCatalogState } from "@/types/AdminPlatform";

// Mengubah status katalog course (PRD FR-16 G). Aturan yang butuh data di repository (course
// fondasi, XP materi gratis, daftar lesson, status ready di UAT dan Production) diperiksa di
// sini; aturan yang butuh data pengguna (course gratis yang sudah dipelajari) dan pencatatan log
// ditegakkan fungsi database admin_set_course_catalog, yang hanya bisa dijalankan service role.

export type CatalogActionResult = { ok: true; overrides: CatalogOverrides } | { ok: false; message: string };

const MESSAGES: Record<string, string> = {
  bukan_admin: "Sesi Admin belum terverifikasi. Muat ulang halaman lalu masukkan kode authenticator.",
  alasan_wajib: "Alasan wajib diisi, minimal 5 karakter.",
  isian_tidak_valid: "Isian tidak valid. Muat ulang halaman lalu coba lagi.",
  course_sudah_dipelajari: "Course gratis tidak bisa dijadikan premium karena sudah ada pengguna yang mempelajarinya.",
  status_sama: "Status sudah berubah. Muat ulang halaman lalu coba lagi.",
};
const FALLBACK = "Perubahan belum tersimpan. Coba lagi beberapa saat lagi.";

const AVAILABILITY = ["available", "coming-soon"];
const CONTENT = ["ready", "draft"];
const ACCESS = ["free", "premium"];

// Id Admin yang sedang masuk, hanya bila sesinya sudah verifikasi dua langkah (has_role memeriksa aal2).
async function verifiedAdminId() {
  const client = await createSupabaseServerClient();
  if (!client) return null;
  const { data: userData } = await client.auth.getUser();
  const userId = userData.user?.id;
  if (!userId) return null;
  const { data, error } = await client.rpc("has_role", { required_role: "admin" });
  return !error && data === true ? userId : null;
}

// Menolak perubahan yang melanggar aturan katalog; null bila boleh.
function ruleViolation(slug: string, current: CourseCatalogState, change: CourseCatalogState, overrides: CatalogOverrides, inactiveChallenges: ReadonlySet<string>) {
  const course = COURSES.find((item) => item.slug === slug);
  if (!course) return "Course tidak ditemukan.";

  if (change.availability === "available" && !canBeAvailable(course)) {
    return "Course belum punya daftar lesson, jadi belum bisa dijadikan Tersedia.";
  }
  const isVisibilityChanged = current.availability !== change.availability || current.contentStatus !== change.contentStatus;
  if (!isDev && isVisibilityChanged && change.availability === "available" && change.contentStatus !== "ready") {
    return "Course tidak bisa dijadikan Tersedia selama kontennya belum Siap.";
  }
  const missingQuizzes = modulesWithoutQuiz(slug, inactiveChallenges);
  if (isVisibilityChanged && change.availability === "available" && change.contentStatus === "ready" && missingQuizzes > 0) {
    return modulesWithoutQuizMessage(missingQuizzes);
  }
  if (current.access === "free" && change.access === "premium") {
    if (isRequiredFree(slug)) return "Course fondasi wajib gratis.";
    const ruleOverrides = Object.fromEntries(Object.entries(overrides).map(([key, entry]) => [key, { availability: entry.availability, contentStatus: entry.contentStatus, access: entry.access }]));
    const afterChange = freeXpTotal({ ...ruleOverrides, [slug]: change }, inactiveChallenges);
    if (afterChange < MASTER_XP) {
      return `Perubahan ditolak: XP dari materi gratis menjadi ${formatNumber(afterChange)}, kurang dari batas rank Master (${formatNumber(MASTER_XP)}).`;
    }
  }
  return null;
}

export async function updateCourseCatalogAction(slug: string, change: CourseCatalogState, reason: string): Promise<CatalogActionResult> {
  if (
    typeof slug !== "string" ||
    !change ||
    !AVAILABILITY.includes(change.availability) ||
    !CONTENT.includes(change.contentStatus) ||
    !ACCESS.includes(change.access) ||
    typeof reason !== "string"
  ) {
    return { ok: false, message: MESSAGES.isian_tidak_valid };
  }

  const adminId = await verifiedAdminId();
  if (!adminId) return { ok: false, message: MESSAGES.bukan_admin };
  const service = getSupabaseAdminClient();
  if (!service) return { ok: false, message: FALLBACK };

  const [overrides, items] = await Promise.all([readCatalogOverrides(), readCatalogItemOverrides()]);
  if (!overrides || !items) return { ok: false, message: FALLBACK };
  const course = applyCatalog(overrides).find((item) => item.slug === slug);
  if (!course) return { ok: false, message: "Course tidak ditemukan." };
  const current: CourseCatalogState = { availability: course.availability, contentStatus: course.contentStatus, access: course.access };

  const violation = ruleViolation(slug, current, change, overrides, inactiveChallengeSlugs(items));
  if (violation) return { ok: false, message: violation };

  const { data, error } = await service.rpc("admin_set_course_catalog", {
    p_admin: adminId,
    p_slug: slug,
    p_title: course.title,
    p_before: { availability: current.availability, content_status: current.contentStatus, access: current.access },
    p_availability: change.availability,
    p_content_status: change.contentStatus,
    p_access: change.access,
    p_reason: reason,
  });
  if (error || !data) return { ok: false, message: (error && MESSAGES[error.message]) ?? FALLBACK };

  const saved = data as { availability: CourseCatalogState["availability"]; content_status: CourseCatalogState["contentStatus"]; access: CourseCatalogState["access"]; released_at: string | null };
  // Langsung kedaluwarsa: halaman berikutnya yang dibuka sudah memakai status baru.
  revalidateTag(CATALOG_CACHE_TAG, { expire: 0 });
  return {
    ok: true,
    overrides: { ...overrides, [slug]: { availability: saved.availability, contentStatus: saved.content_status, access: saved.access, releasedAt: saved.released_at } },
  };
}

export type CatalogItemActionResult = { ok: true; items: CatalogItemOverrides } | { ok: false; message: string };

// Mengaktifkan atau menonaktifkan roadmap dan latihan (PRD FR-16 G). Roadmap nonaktif
// menjadi "Segera hadir"; latihan nonaktif disembunyikan dan jawabannya tidak dinilai. Roadmap yang
// belum aktif di repository tidak bisa diaktifkan, dan latihan tidak bisa dinonaktifkan bila XP
// materi gratis yang sudah mencapai batas rank Master menjadi kurang dari batas itu.
export async function updateCatalogItemAction(kind: CatalogItemKind, id: string, active: boolean, reason: string): Promise<CatalogItemActionResult> {
  if ((kind !== "roadmap" && kind !== "latihan") || typeof id !== "string" || typeof active !== "boolean" || typeof reason !== "string") {
    return { ok: false, message: MESSAGES.isian_tidak_valid };
  }
  const roadmap = kind === "roadmap" ? ROADMAPS.find((item) => item.id === id) : undefined;
  const challenge = kind === "latihan" ? CHALLENGES.find((item) => item.slug === id) : undefined;
  const title = roadmap?.title ?? challenge?.title;
  if (!title) return { ok: false, message: kind === "roadmap" ? "Roadmap tidak ditemukan." : "Latihan tidak ditemukan." };
  if (roadmap && roadmap.status !== "active" && active) return { ok: false, message: "Roadmap belum siap di repository, jadi belum bisa diaktifkan." };

  const adminId = await verifiedAdminId();
  if (!adminId) return { ok: false, message: MESSAGES.bukan_admin };
  const service = getSupabaseAdminClient();
  if (!service) return { ok: false, message: FALLBACK };

  const [overrides, items] = await Promise.all([readCatalogOverrides(), readCatalogItemOverrides()]);
  if (!overrides || !items) return { ok: false, message: FALLBACK };
  const key = catalogItemKey(kind, id);
  const before = items[key] ?? (roadmap ? roadmap.status === "active" : true);
  // Status di database sudah sesuai (tampilan Admin memakai cache lama): segarkan cache saja.
  if (before === active) {
    revalidateTag(CATALOG_CACHE_TAG, { expire: 0 });
    return { ok: true, items };
  }

  if (challenge && !active) {
    // Kuis Modul course yang Tersedia dan Siap tidak bisa dinonaktifkan (PRD FR-16 G v2.70).
    const course = applyCatalog(overrides).find((item) => item.slug === challenge.courseSlug);
    if (challenge.type === "quiz" && course?.availability === "available" && course.contentStatus === "ready") {
      return { ok: false, message: "Kuis Modul ini tidak bisa dinonaktifkan selama course-nya Tersedia dan Siap. Ubah status konten course ke Draf lebih dulu." };
    }
    const ruleOverrides = Object.fromEntries(applyCatalog(overrides).map((course) => [course.slug, { availability: course.availability, contentStatus: course.contentStatus, access: course.access }]));
    const beforeChange = freeXpTotal(ruleOverrides, inactiveChallengeSlugs(items));
    const afterChange = freeXpTotal(ruleOverrides, inactiveChallengeSlugs({ ...items, [key]: false }));
    // Hanya mencegah XP materi gratis turun melewati batas; selama masih di bawah batas, latihan
    // yang bermasalah tetap bisa dinonaktifkan.
    if (beforeChange >= MASTER_XP && afterChange < MASTER_XP) {
      return { ok: false, message: `Perubahan ditolak: XP dari materi gratis menjadi ${formatNumber(afterChange)}, kurang dari batas rank Master (${formatNumber(MASTER_XP)}).` };
    }
  }

  const { error } = await service.rpc("admin_set_catalog_item", {
    p_admin: adminId,
    p_kind: kind,
    p_id: id,
    p_title: title,
    p_before: before,
    p_active: active,
    p_reason: reason,
  });
  if (error) return { ok: false, message: MESSAGES[error.message] ?? FALLBACK };

  revalidateTag(CATALOG_CACHE_TAG, { expire: 0 });
  return { ok: true, items: { ...items, [key]: active } };
}
