import { findActiveChallenge, getCourses, getRoadmaps } from "@/lib/catalog";
import { challengeHref } from "@/lib/challengeHref";
import { ArticleCta } from "@/types/Article";

export interface ResolvedArticleCta {
  href: string;
  title: string;
  description: string;
  image?: string;
  action: string;
}

// Mengubah tujuan ajakan menjadi isi kotak ajakan. Tujuan tidak valid (undefined)
// sudah digagalkan oleh npm run check:blog sebelum build.
export function resolveArticleCta(cta: ArticleCta): ResolvedArticleCta | undefined {
  if (cta.type === "course") {
    const course = getCourses().find((item) => item.slug === cta.slug && item.availability === "available");
    return (
      course && {
        href: `/learn/${course.slug}`,
        title: `Pelajari lebih lanjut di course ${course.title}`,
        description: course.description,
        image: course.cover,
        action: "Lihat Course",
      }
    );
  }

  if (cta.type === "practice") {
    // Latihan yang dinonaktifkan Admin tidak diajak (PRD FR-16 G).
    const challenge = findActiveChallenge(cta.slug);
    if (!challenge) return undefined;
    return {
      href: challengeHref(challenge),
      title: `Coba latihan ${challenge.title}`,
      description: challenge.description,
      image: challenge.cover ?? getCourses().find((item) => item.slug === challenge.courseSlug)?.cover,
      action: "Mulai Latihan",
    };
  }

  if (!cta.slug) {
    return {
      href: "/roadmap",
      title: "Lihat roadmap belajar",
      description: "Pilih jalur belajar yang sesuai dengan tujuan kariermu di bidang QA.",
      action: "Lihat Roadmap",
    };
  }

  // Roadmap yang dinonaktifkan Admin tidak diajak karena halamannya tidak bisa dibuka.
  const roadmap = getRoadmaps().find((item) => item.id === cta.slug && item.status === "active");
  return (
    roadmap && {
      href: `/roadmap/${roadmap.id}`,
      title: `Ikuti roadmap ${roadmap.title}`,
      description: roadmap.description,
      image: roadmap.cover,
      action: "Lihat Roadmap",
    }
  );
}
