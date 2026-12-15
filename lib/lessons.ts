import "server-only";

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import matter from "gray-matter";
import { unstable_cache } from "next/cache";

import { showsDraftLearning } from "@/lib/env";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabasePublicClient } from "@/lib/supabase/public";
import { ArticleSource } from "@/types/Article";

const CONTENT_DIR = path.join(process.cwd(), "content", "lessons");
const DEFAULT_AUTHOR = "Tim BelajarAutomation";
export const LESSON_CACHE_TAG = "lessons";
// Batas aman bila revalidasi terlewat.
const REVALIDATE_SECONDS = 3600;

export interface LessonContent {
  content: string;
  status: "draft" | "published";
  author: string;
  sources: ArticleSource[];
}

interface LessonRow {
  status: "draft" | "published";
  author: string;
  sources: ArticleSource[] | null;
  body: string;
}

// Isi lesson dari tabel lesson_contents (PRD 6.3), diisi lewat npm run import:lessons. Draf hanya
// terbaca di DEV dan UAT: server memakai service role di sana, sedangkan di Production memakai
// akses tamu yang hanya melihat lesson terbit. undefined berarti database tidak bisa dipakai.
async function queryLesson(courseSlug: string, lessonSlug: string): Promise<LessonContent | null | undefined> {
  const client = showsDraftLearning ? getSupabaseAdminClient() : createSupabasePublicClient();
  if (!client) return undefined;
  const { data, error } = await client
    .from("lesson_contents")
    .select("status, author, body, sources")
    .eq("course_slug", courseSlug)
    .eq("lesson_slug", lessonSlug)
    .maybeSingle();
  if (error) {
    console.error("Isi lesson database tidak terbaca:", error.message);
    return undefined;
  }
  const row = data as LessonRow | null;
  if (!row || (row.status !== "published" && !showsDraftLearning)) return null;
  return { content: row.body, status: row.status, author: row.author || DEFAULT_AUTHOR, sources: row.sources ?? [] };
}

// Kunci cache memuat project Supabase dan mode draf, supaya cache build satu lingkungan (mis. DEV)
// tidak terbawa ke build lain yang memakai folder .next/cache yang sama (mis. build e2e).
const getDatabaseLesson = unstable_cache(
  queryLesson,
  ["lesson-content", process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", showsDraftLearning ? "draft" : "published"],
  { tags: [LESSON_CACHE_TAG], revalidate: REVALIDATE_SECONDS },
);

// Isi lesson dari content/lessons/<course>/<lesson>.mdx; keabsahan frontmatter dijamin oleh
// npm run check:lessons sebelum build.
function getFileLesson(courseSlug: string, lessonSlug: string): LessonContent | null {
  const file = path.join(CONTENT_DIR, courseSlug, `${lessonSlug}.mdx`);
  if (!existsSync(file)) return null;

  const { data, content } = matter(readFileSync(file, "utf8"));
  if (data.status !== "published" && !showsDraftLearning) return null;

  return { content, status: data.status, author: data.author ?? DEFAULT_AUTHOR, sources: data.sources ?? [] };
}

// Slug wajib sudah dicocokkan dengan data/courseDetails.ts oleh pemanggil. Database menjadi sumber
// isi lesson; selama masa peralihan, lesson yang belum diimpor (atau bila database tidak bisa
// dihubungi) masih dibaca dari file repo.
export async function getLessonContent(courseSlug: string, lessonSlug: string): Promise<LessonContent | null> {
  const stored = await getDatabaseLesson(courseSlug, lessonSlug);
  return stored ?? getFileLesson(courseSlug, lessonSlug);
}
