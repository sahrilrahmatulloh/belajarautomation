import { notFound } from "next/navigation";

import DashboardLayout from "@/components/layout/DashboardLayout";
import RoadmapDetailPage from "@/components/roadmap/RoadmapDetailPage";

import { ROADMAPS } from "@/data/roadmap";
import { getRoadmaps } from "@/lib/catalog";
import { loadCatalog } from "@/lib/catalogServer";

interface RoadmapPageProps {
  params: Promise<{
    slug: string;
  }>;
}

export function generateStaticParams() {
  return ROADMAPS.filter(
    (roadmap) => roadmap.status === "active"
  ).map((roadmap) => ({ slug: roadmap.id }));
}

export default async function RoadmapPage({
  params,
}: RoadmapPageProps) {
  const { slug } = await params;
  // Status course di roadmap dan status roadmap mengikuti katalog di database (PRD FR-16 G).
  // Roadmap yang dinonaktifkan Admin menjadi "Segera hadir" dan tidak bisa dibuka.
  await loadCatalog();

  const roadmap = getRoadmaps().find(
    (item) => item.id === slug && item.status === "active"
  );

  if (!roadmap) {
    notFound();
  }

  return (
    <DashboardLayout>
      <RoadmapDetailPage roadmap={roadmap} />
    </DashboardLayout>
  );
}
