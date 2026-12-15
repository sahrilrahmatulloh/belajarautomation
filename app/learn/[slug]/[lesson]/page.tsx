import { notFound } from "next/navigation";

import ArticleContent from "@/components/blog/mdx/ArticleContent";
import DashboardLayout from "@/components/layout/DashboardLayout";
import LessonPage from "@/components/learn/LessonPage";
import { loadCatalog } from "@/lib/catalogServer";
import { getLessonPageData, getLessonParams } from "@/lib/courseLessons";
import { getLessonContent } from "@/lib/lessons";

interface LessonRouteProps {
  params: Promise<{
    slug: string;
    lesson: string;
  }>;
}

// Disiapkan saat build dan disajikan dari CDN, bukan dirender ulang di server setiap kali dibuka.
export function generateStaticParams() {
  return getLessonParams();
}

export default async function Page({ params }: LessonRouteProps) {
  const { slug, lesson } = await params;
  // Status course dari katalog di database (PRD FR-16 G).
  await loadCatalog();
  const data = getLessonPageData(slug, lesson);

  if (!data) {
    notFound();
  }

  const lessonContent = await getLessonContent(slug, lesson);

  return (
    <DashboardLayout>
      <LessonPage
        {...data}
        lessonContent={lessonContent}
        body={lessonContent && <ArticleContent content={lessonContent.content} />}
      />
    </DashboardLayout>
  );
}
