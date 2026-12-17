import { BOOKS } from "@/data/books";
import { COURSES } from "@/data/courses";
import { getChallenges } from "@/lib/catalog";
import { Notification } from "@/types/Notification";

export const UNAVAILABLE_PARAM = "pesan";
export const UNAVAILABLE_VALUE = "tidak-tersedia";
const UNAVAILABLE_HREF = `/notifications?${UNAVAILABLE_PARAM}=${UNAVAILABLE_VALUE}`;

const STATIC_ROUTES = new Set([
  "/",
  "/admin",
  "/blog",
  "/creator",
  "/ebooks",
  "/leaderboard",
  "/learn",
  "/meowbank",
  "/membership",
  "/notifications",
  "/playground",
  "/profile",
  "/projects",
  "/rank",
  "/reviewer",
  "/roadmap",
  "/settings",
]);

// Halaman detail yang isinya bergantung pada data.
// Latihan yang dinonaktifkan Admin tidak lagi menjadi tujuan yang tersedia (PRD FR-16 G). Alamat lama
// /playground/<id> tetap tersedia karena dialihkan ke halaman latihan di course.
const DETAIL_ROUTES: Record<string, () => { slug: string }[]> = {
  learn: () => COURSES,
  playground: getChallenges,
  ebooks: () => BOOKS,
};

// Halaman peran: keberadaan kontennya diperiksa oleh halaman itu sendiri.
const ROLE_ROUTE = /^\/(creator|reviewer|admin)\//;

export function isAvailableHref(href: string) {
  const path = href.split(/[?#]/)[0];
  if (STATIC_ROUTES.has(path) || ROLE_ROUTE.test(path)) return true;

  const [, section, slug, ...rest] = path.split("/");
  // Latihan di dalam course (PRD FR-04 A v2.70).
  if (section === "learn" && rest.length === 2 && rest[0] === "latihan") {
    return getChallenges().some((item) => item.courseSlug === slug && item.slug === rest[1]);
  }
  return rest.length === 0 && Boolean(DETAIL_ROUTES[section]?.().some((item) => item.slug === slug));
}

// Tujuan klik notifikasi. Halaman yang sudah tidak ada diarahkan ke halaman notifikasi
// beserta pesan (PRD 4.4). Notifikasi tanpa href dibuka di modal, jadi tidak punya tujuan.
export function resolveNotificationHref({ href }: Notification) {
  if (!href) return undefined;
  return isAvailableHref(href) ? href : UNAVAILABLE_HREF;
}
