import { COURSE_DETAILS } from "@/data/courseDetails";
import { COURSES } from "@/data/courses";
import { Course, CourseAccess, CourseAvailability, CourseContentStatus } from "@/types/Course";

// Status katalog course (PRD FR-16 G). Sumber kebenarannya tabel course_catalog di database;
// file data/courses.ts menjadi data awal untuk course yang belum pernah diubah Admin, dan
// cadangan bila database tidak bisa dihubungi.
//
// Cara membaca:
// - Komponen browser dan pustaka yang dipanggilnya: getCourses() atau findCourse(). Nilainya
//   diisi CatalogProvider di root layout sebelum komponen lain dirender.
// - Halaman server: panggil `await loadCatalog()` (lib/catalogServer.ts) di awal halaman,
//   sebelum menghitung apa pun dari status course.

export interface CatalogEntry {
  availability: CourseAvailability;
  contentStatus: CourseContentStatus;
  access: CourseAccess;
  // Tanggal course mulai tersedia (YYYY-MM-DD), diisi database saat course dibuka.
  releasedAt: string | null;
}

export type CatalogOverrides = Record<string, CatalogEntry>;

// Jumlah lesson course dari daftar modul, untuk course "Segera hadir" yang dibuka Admin.
function lessonCount(slug: string) {
  const detail = COURSE_DETAILS.find((item) => item.courseSlug === slug);
  return detail ? detail.modules.reduce((total, module) => total + module.lessons.length, 0) : 0;
}

// Course hanya bisa "Tersedia" bila sudah punya daftar lesson (aturan yang sama ditegakkan saat
// Admin menyimpan); bila tidak, status file dipertahankan.
export function canBeAvailable(course: Course) {
  return course.availability === "available" || lessonCount(course.slug) > 0;
}

function applyEntry(course: Course, entry: CatalogEntry | undefined): Course {
  if (!entry) return course;
  const base = { ...course, contentStatus: entry.contentStatus, access: entry.access };
  if (entry.availability === "coming-soon") return { ...base, availability: "coming-soon" };
  if (!canBeAvailable(course)) return base;
  return {
    ...base,
    availability: "available",
    lessons: course.lessons ?? lessonCount(course.slug),
    estimatedDuration: course.estimatedDuration ?? "-",
    ...(entry.releasedAt ? { releasedAt: entry.releasedAt } : {}),
  } as Course;
}

export function applyCatalog(overrides: CatalogOverrides): Course[] {
  return COURSES.map((course) => applyEntry(course, overrides[course.slug]));
}

let currentKey = "{}";
let currentOverrides: CatalogOverrides = {};
let currentCourses: Course[] = COURSES;

// Diisi CatalogProvider (browser) dan loadCatalog (server). Data katalog sama untuk semua
// pengguna, jadi aman disimpan di tingkat modul.
export function setCatalogOverrides(overrides: CatalogOverrides) {
  const key = JSON.stringify(overrides);
  if (key === currentKey) return;
  currentKey = key;
  currentOverrides = overrides;
  currentCourses = applyCatalog(overrides);
}

// Perubahan katalog dari database (hanya course yang pernah diubah Admin).
export function getCatalogOverridesSnapshot(): CatalogOverrides {
  return currentOverrides;
}

export function getCourses(): Course[] {
  return currentCourses;
}

export function findCourse(slug: string): Course | undefined {
  return currentCourses.find((course) => course.slug === slug);
}
