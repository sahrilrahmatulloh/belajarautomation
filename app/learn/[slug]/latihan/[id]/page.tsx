import { notFound } from "next/navigation";

import DashboardLayout from "@/components/layout/DashboardLayout";
import ChallengeWorkspace from "@/components/latihan/ChallengeWorkspace";
import { CHALLENGES } from "@/data/challenges";
import { COURSE_DETAILS } from "@/data/courseDetails";
import { findActiveChallenge, getCourses } from "@/lib/catalog";
import { loadCatalog } from "@/lib/catalogServer";
import { canAccessChallengeCourse } from "@/lib/challengeAccess";
import { getPublicChallengeDetail } from "@/lib/challengePublic";
import { getChallengeModule, getCourseModules } from "@/lib/xpRules";

interface LatihanPageProps {
  params: Promise<{
    slug: string;
    id: string;
  }>;
}

// Disiapkan saat build dan disajikan dari CDN, bukan dirender ulang di server setiap kali dibuka.
export function generateStaticParams() {
  return CHALLENGES.map((challenge) => ({ slug: challenge.courseSlug, id: challenge.slug }));
}

// Latihan di dalam modul course (PRD FR-04 A v2.70): Kuis Modul di akhir modul dan side quest.
export default async function LatihanPage({ params }: LatihanPageProps) {
  const { slug, id } = await params;
  // Tingkat akses course dan status latihan dari katalog di database (PRD FR-16 G). Latihan yang
  // dinonaktifkan Admin tidak bisa dibuka.
  await loadCatalog();
  const challenge = findActiveChallenge(id);
  const detail = getPublicChallengeDetail(id);
  const course = getCourses().find((item) => item.slug === slug);
  const lessonModule = challenge ? getChallengeModule(challenge) : undefined;

  if (!challenge || challenge.courseSlug !== slug || !detail || course?.availability !== "available" || !lessonModule) {
    notFound();
  }

  // Setelah Kuis Modul: lesson pertama modul berikutnya, atau halaman course bila modul terakhir.
  const modules = getCourseModules(slug);
  const nextModule = modules[modules.findIndex((item) => item.id === lessonModule.id) + 1];
  const nextLesson = nextModule && COURSE_DETAILS.find((item) => item.courseSlug === slug)?.modules.find((item) => item.id === nextModule.id)?.lessons[0];

  return (
    <DashboardLayout>
      <ChallengeWorkspace
        challenge={challenge}
        detail={detail}
        moduleTitle={lessonModule.title}
        moduleLessons={lessonModule.lessonSlugs}
        next={nextLesson ? { href: `/learn/${slug}/${nextLesson.slug}`, label: `Lanjut ke modul ${nextModule.title}` } : null}
        locked={!canAccessChallengeCourse(challenge.courseSlug)}
      />
    </DashboardLayout>
  );
}
