import "server-only";

import { unstable_cache } from "next/cache";

import { createSupabasePublicClient } from "@/lib/supabase/public";
import { countWords, readingMinutes } from "@/lib/content/document";
import { Article, ArticleCategory } from "@/types/Article";
import { ContentCta, ContentNode, ContentSource } from "@/types/ContentWorkflow";

// Artikel terbit dari database (view published_articles), untuk blog publik (Panduan Backend
// Konten B5). Dibaca sebagai tamu dan di-cache di server dengan tag "blog": pembaca tidak memicu
// kueri database (PRD 8.2), dan Terbitkan atau Tarik dari website menyegarkannya lewat
// revalidateBlog (lib/content/blogActions.ts).

export const BLOG_CACHE_TAG = "blog";
const CONTENT_IMAGE_BUCKET = "content-images";
const DEFAULT_AUTHOR = "Tim BelajarAutomation";
// Batas aman bila revalidasi terlewat, mis. Supabase sedang tidak bisa dihubungi saat build.
const REVALIDATE_SECONDS = 3600;

interface PublishedRow {
  slug: string;
  judul: string;
  ringkasan: string;
  kategori: string;
  sampul_path: string;
  ajakan: ContentCta | null;
  sumber: ContentSource[] | null;
  body: ContentNode;
  author_name: string | null;
  published_at: string;
  updated_at: string;
}

export interface DatabaseArticle {
  article: Article;
  body: ContentNode;
}

const COLUMNS = "slug, judul, ringkasan, kategori, sampul_path, ajakan, sumber, body, author_name, published_at, updated_at";

function toArticle(row: PublishedRow, coverUrl: (path: string) => string): DatabaseArticle {
  const publishedAt = row.published_at.slice(0, 10);
  const updatedAt = row.updated_at.slice(0, 10);
  return {
    article: {
      slug: row.slug,
      title: row.judul,
      excerpt: row.ringkasan,
      category: row.kategori as ArticleCategory,
      author: row.author_name || DEFAULT_AUTHOR,
      publishedAt,
      ...(updatedAt > publishedAt && { updatedAt }),
      cover: row.sampul_path ? coverUrl(row.sampul_path) : "",
      status: "published",
      featured: false,
      cta: row.ajakan ? [row.ajakan] : [],
      sources: row.sumber ?? [],
      readingMinutes: readingMinutes(countWords(row.body)),
    },
    body: row.body,
  };
}

async function query(slug: string | null): Promise<DatabaseArticle[]> {
  const client = createSupabasePublicClient();
  if (!client) return [];
  let request = client.from("published_articles").select(COLUMNS).order("published_at", { ascending: false });
  if (slug) request = request.eq("slug", slug);
  const { data, error } = await request;
  // Blog tetap tampil dengan artikel file bila database tidak bisa dihubungi.
  if (error || !data) {
    console.error("Artikel database tidak terbaca:", error?.message);
    return [];
  }
  const coverUrl = (path: string) => client.storage.from(CONTENT_IMAGE_BUCKET).getPublicUrl(path).data.publicUrl;
  return (data as PublishedRow[]).map((row) => toArticle(row, coverUrl));
}

export const getDatabaseArticles = unstable_cache(() => query(null), ["blog-database-articles"], {
  tags: [BLOG_CACHE_TAG],
  revalidate: REVALIDATE_SECONDS,
});

export const getDatabaseArticle = unstable_cache(async (slug: string) => (await query(slug))[0] ?? null, ["blog-database-article"], {
  tags: [BLOG_CACHE_TAG],
  revalidate: REVALIDATE_SECONDS,
});
