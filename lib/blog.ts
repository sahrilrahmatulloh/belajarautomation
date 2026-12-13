import "server-only";

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import GithubSlugger from "github-slugger";
import matter from "gray-matter";

import { getDatabaseArticle, getDatabaseArticles } from "@/lib/blogDatabase";
import { listHeadings } from "@/lib/content/document";
import { isDev } from "@/lib/env";
import { Article, ArticleHeading } from "@/types/Article";
import { ContentNode } from "@/types/ContentWorkflow";

const CONTENT_DIR = path.join(process.cwd(), "content", "blog");
const DEFAULT_AUTHOR = "Tim BelajarAutomation";
const WORDS_PER_MINUTE = 200;
const RELATED_LIMIT = 3;

export interface ArticleWithContent {
  article: Article;
  content: string;
}

// Artikel dari file berisi MDX (content); artikel dari database berisi dokumen editor (body).
export type ArticleEntry = { article: Article; content: string; body?: never } | { article: Article; body: ContentNode; content?: never };

// Tanggal YAML tanpa tanda kutip terbaca sebagai Date.
function toDateString(value: unknown) {
  return value instanceof Date ? value.toISOString().slice(0, 10) : (value as string);
}

function countReadingMinutes(content: string) {
  const words = content
    .replace(/<[^>]+>/g, " ")
    .split(/\s+/)
    .filter((word) => /[\p{L}\p{N}]/u.test(word));
  return Math.max(1, Math.ceil(words.length / WORDS_PER_MINUTE));
}

// Keabsahan frontmatter dijamin oleh npm run check:blog sebelum build.
function readArticle(file: string): ArticleWithContent {
  const { data, content } = matter(readFileSync(path.join(CONTENT_DIR, file), "utf8"));

  return {
    article: {
      slug: data.slug,
      title: data.title,
      excerpt: data.excerpt,
      category: data.category,
      author: data.author ?? DEFAULT_AUTHOR,
      publishedAt: toDateString(data.publishedAt),
      ...(data.updatedAt && { updatedAt: toDateString(data.updatedAt) }),
      cover: data.cover,
      status: data.status,
      featured: data.featured === true,
      cta: data.cta ?? [],
      sources: data.sources ?? [],
      readingMinutes: countReadingMinutes(content),
    },
    content,
  };
}

let cache: ArticleWithContent[] | null = null;

// Artikel yang boleh tampil di lingkungan ini, terbaru lebih dulu. Draf hanya tampil
// di DEV; UAT dan Production hanya menampilkan yang sudah terbit (PRD FR-07).
function readVisibleArticles() {
  cache ??= readdirSync(CONTENT_DIR)
    .filter((file) => file.endsWith(".mdx"))
    .map(readArticle)
    .filter(({ article }) => isDev || article.status === "published")
    .sort((a, b) => b.article.publishedAt.localeCompare(a.article.publishedAt));
  return cache;
}

// Slug semua file artikel, termasuk draf: slug artikel database tidak boleh memakainya.
export function getFileArticleSlugs() {
  return readdirSync(CONTENT_DIR)
    .filter((file) => file.endsWith(".mdx"))
    .map((file) => String(matter(readFileSync(path.join(CONTENT_DIR, file), "utf8")).data.slug));
}

function getFileArticles() {
  return readVisibleArticles().map(({ article }) => article);
}

// Artikel file dan artikel database yang sudah terbit, terbaru lebih dulu. Bila slug sama,
// artikel file yang dipakai.
export async function getArticles() {
  const files = getFileArticles();
  const fileSlugs = new Set(files.map((article) => article.slug));
  const database = (await getDatabaseArticles()).map(({ article }) => article).filter((article) => !fileSlugs.has(article.slug));
  return [...files, ...database].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}

export async function getArticleBySlug(slug: string): Promise<ArticleEntry | undefined> {
  const file = readVisibleArticles().find(({ article }) => article.slug === slug);
  if (file) return file;
  return (await getDatabaseArticle(slug)) ?? undefined;
}

// Daftar isi artikel database dari heading level 2 dokumen editor.
export function getBodyHeadings(body: ContentNode): ArticleHeading[] {
  return listHeadings(body)
    .filter((heading) => heading.level === 2)
    .map((heading) => ({ id: heading.id, title: heading.text }));
}

// Artikel terkait: kategori yang sama lebih dulu, lalu yang terbaru.
export async function getRelatedArticles(current: Article) {
  const others = (await getArticles()).filter((article) => article.slug !== current.slug);
  return [
    ...others.filter((article) => article.category === current.category),
    ...others.filter((article) => article.category !== current.category),
  ].slice(0, RELATED_LIMIT);
}

// Daftar isi dari heading level 2. Heading level 3 ikut dihitung karena memakai slugger
// yang sama dengan rehype-slug (components/blog/mdx/ArticleContent.tsx), sehingga id
// heading kembar tetap cocok dengan yang ada di halaman.
export function getArticleHeadings(content: string): ArticleHeading[] {
  const slugger = new GithubSlugger();
  const withoutCode = content.replace(/^```[\s\S]*?^```/gm, "");
  const headings: ArticleHeading[] = [];

  for (const [, level, raw] of withoutCode.matchAll(/^(#{1,6})[ \t]+(.+?)[ \t]*\r?$/gm)) {
    const title = raw.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[`*_]/g, "");
    const id = slugger.slug(title);
    if (level.length === 2) headings.push({ id, title });
  }

  return headings;
}
