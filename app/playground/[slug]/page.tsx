import { notFound } from "next/navigation";

import DashboardLayout from "@/components/layout/DashboardLayout";
import ChallengeWorkspace from "@/components/playground/workspace/ChallengeWorkspace";
import { CHALLENGES } from "@/data/challenges";
import { loadCatalog } from "@/lib/catalogServer";
import { canAccessChallengeCourse } from "@/lib/challengeAccess";
import { getPublicChallengeDetail } from "@/lib/challengePublic";

interface ChallengePageProps {
  params: Promise<{
    slug: string;
  }>;
}

// Disiapkan saat build dan disajikan dari CDN, bukan dirender ulang di server setiap kali dibuka.
export function generateStaticParams() {
  return CHALLENGES.map((challenge) => ({ slug: challenge.slug }));
}

export default async function ChallengePage({ params }: ChallengePageProps) {
  const { slug } = await params;
  // Tingkat akses course dari katalog di database (PRD FR-16 G).
  await loadCatalog();
  const challenge = CHALLENGES.find((item) => item.slug === slug);
  const detail = getPublicChallengeDetail(slug);

  if (!challenge || !detail) {
    notFound();
  }

  return (
    <DashboardLayout>
      <ChallengeWorkspace
        challenge={challenge}
        detail={detail}
        locked={!canAccessChallengeCourse(challenge.courseSlug)}
      />
    </DashboardLayout>
  );
}
