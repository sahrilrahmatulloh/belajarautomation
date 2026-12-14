import type { Metadata } from "next";
import { notFound } from "next/navigation";

import ArticleDetailPage from "@/components/blog/ArticleDetailPage";
import { loadCatalog } from "@/lib/catalogServer";
import { getArticleBySlug, getArticleHeadings, getArticles, getBodyHeadings, getRelatedArticles } from "@/lib/blog";

interface ArticlePageProps {
  params: Promise<{
    slug: string;
  }>;
}

// Artikel database yang terbit setelah build dirender saat pertama kali dibuka, lalu di-cache.
export async function generateStaticParams() {
  return (await getArticles()).map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }: ArticlePageProps): Promise<Metadata> {
  const { slug } = await params;
  const entry = await getArticleBySlug(slug);
  if (!entry) return {};

  const { article } = entry;
  const title = `${article.title} | belajarautomation.com`;
  const url = `/blog/${article.slug}`;

  return {
    title,
    description: article.excerpt,
    alternates: { canonical: url },
    openGraph: {
      title,
      description: article.excerpt,
      url,
      type: "article",
      publishedTime: article.publishedAt,
      ...(article.updatedAt && { modifiedTime: article.updatedAt }),
      authors: [article.author],
      ...(article.cover && { images: [article.cover] }),
    },
  };
}

export default async function ArticlePage({ params }: ArticlePageProps) {
  const { slug } = await params;
  // Ajakan ke course hanya untuk course yang tersedia di katalog (PRD FR-16 G).
  await loadCatalog();
  const entry = await getArticleBySlug(slug);

  if (!entry) {
    notFound();
  }

  const related = await getRelatedArticles(entry.article);
  return entry.body ? (
    <ArticleDetailPage article={entry.article} body={entry.body} headings={getBodyHeadings(entry.body)} related={related} />
  ) : (
    <ArticleDetailPage article={entry.article} content={entry.content} headings={getArticleHeadings(entry.content)} related={related} />
  );
}
