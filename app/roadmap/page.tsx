import DashboardLayout from "@/components/layout/DashboardLayout";
import RoadmapPage from "@/components/roadmap/RoadmapPage";
import { loadCatalog } from "@/lib/catalogServer";

export default async function Page() {
  // Jumlah course tersedia per roadmap dan status roadmap mengikuti katalog di database (PRD FR-16 G).
  await loadCatalog();
  return (
    <DashboardLayout>
      <RoadmapPage />
    </DashboardLayout>
  );
}