import { Inbox } from "lucide-react";

import DashboardLayout from "@/components/layout/DashboardLayout";
import ReviewPage from "@/components/reviewer/ReviewPage";
import RealAccountSwitch from "@/components/roles/RealAccountSwitch";
import RoleGuidePage from "@/components/roles/RoleGuidePage";
import { isDev } from "@/lib/env";

// Akun sungguhan memakai database di semua lingkungan. Akun demo: data dummy hanya di DEV, di luar
// DEV halaman informasi (PRD FR-15).
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const review = <ReviewPage contentId={id} />;

  return (
    <DashboardLayout>
      <RealAccountSwitch real={review}>
        {isDev ? (
          review
        ) : (
          <RoleGuidePage
            role="reviewer"
            title="Antrean Review"
            description="Konten yang menunggu review adalah dokumen Google Docs yang dibagikan Creator kepadamu."
            icon={Inbox}
          />
        )}
      </RealAccountSwitch>
    </DashboardLayout>
  );
}
