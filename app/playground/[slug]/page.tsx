import { notFound, permanentRedirect } from "next/navigation";

import { CHALLENGES } from "@/data/challenges";
import { challengeHref } from "@/lib/challengeHref";

interface OldChallengePageProps {
  params: Promise<{
    slug: string;
  }>;
}

export function generateStaticParams() {
  return CHALLENGES.map((challenge) => ({ slug: challenge.slug }));
}

// Latihan pindah ke dalam course (PRD FR-04 A v2.70). Alamat lama tetap berfungsi, termasuk ajakan
// di artikel, dengan pengalihan permanen ke /learn/<course>/latihan/<slug>.
export default async function OldChallengePage({ params }: OldChallengePageProps) {
  const { slug } = await params;
  const challenge = CHALLENGES.find((item) => item.slug === slug);
  if (!challenge) notFound();
  permanentRedirect(challengeHref(challenge));
}
