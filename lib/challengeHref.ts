import { CHALLENGES } from "@/data/challenges";
import { COURSES } from "@/data/courses";
import { Challenge } from "@/types/Challenge";

// Alamat latihan di dalam course (PRD FR-04 A v2.70). Alamat lama /playground/<slug> dialihkan ke sini.
export function challengeHref(challenge: Pick<Challenge, "courseSlug" | "slug">) {
  return `/learn/${challenge.courseSlug}/latihan/${challenge.slug}`;
}

// Dari slug saja, mis. draf latihan yang terpotong maintenance. Slug yang tidak dikenal memakai
// alamat lama, yang menampilkan halaman tidak ditemukan.
export function latihanHref(slug: string) {
  const challenge = CHALLENGES.find((item) => item.slug === slug);
  return challenge ? challengeHref(challenge) : `/playground/${slug}`;
}

// Keterangan latihan di daftar Admin, mis. "Kuis Modul · Git & GitHub" atau "Side quest · Playwright".
export function challengeDetailLabel(challenge: Challenge) {
  const course = COURSES.find((item) => item.slug === challenge.courseSlug)?.title ?? challenge.courseSlug;
  return `${challenge.type === "quiz" ? "Kuis Modul" : "Side quest"} · ${course}`;
}
