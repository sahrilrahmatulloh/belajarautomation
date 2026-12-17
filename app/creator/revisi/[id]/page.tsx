import { MessageSquareText } from "lucide-react";

import CreatorGuidePage from "@/components/creator/CreatorGuidePage";
import RevisionDetailPage from "@/components/creator/studio/RevisionDetailPage";
import DashboardLayout from "@/components/layout/DashboardLayout";
import RealAccountSwitch from "@/components/roles/RealAccountSwitch";
import { isDev } from "@/lib/env";

// Akun sungguhan memakai database di semua lingkungan. Akun demo: data dummy hanya di DEV, di luar
// DEV halaman informasi (PRD FR-15).
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const detail = <RevisionDetailPage contentId={id} />;

  return (
    <DashboardLayout>
      <RealAccountSwitch real={detail}>
        {isDev ? detail : <CreatorGuidePage title="Catatan Revisi" description="Catatan dari Reviewer ada di komentar pada dokumen Google Docs milikmu." icon={MessageSquareText} />}
      </RealAccountSwitch>
    </DashboardLayout>
  );
}
