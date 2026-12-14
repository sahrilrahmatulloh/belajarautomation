import { FileText } from "lucide-react";

import CreatorGuidePage from "@/components/creator/CreatorGuidePage";
import ContentDetailPage from "@/components/creator/studio/ContentDetailPage";
import DashboardLayout from "@/components/layout/DashboardLayout";
import RealAccountSwitch from "@/components/roles/RealAccountSwitch";
import { isDev } from "@/lib/env";

// Akun sungguhan memakai database di semua lingkungan. Akun demo: data dummy hanya di DEV, di luar
// DEV halaman informasi (PRD FR-15).
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const detail = <ContentDetailPage contentId={id} />;

  return (
    <DashboardLayout>
      <RealAccountSwitch real={detail}>
        {isDev ? detail : <CreatorGuidePage title="Konten Saya" description="Simpan dan pantau tulisanmu di dokumen Google Docs milikmu." icon={FileText} />}
      </RealAccountSwitch>
    </DashboardLayout>
  );
}
