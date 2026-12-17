import { Inbox } from "lucide-react";

import DashboardLayout from "@/components/layout/DashboardLayout";
import ReviewQueuePage from "@/components/reviewer/ReviewQueuePage";
import RealAccountSwitch from "@/components/roles/RealAccountSwitch";
import RoleGuidePage from "@/components/roles/RoleGuidePage";
import { isDev } from "@/lib/env";

// Akun sungguhan memakai database di semua lingkungan. Akun demo: data dummy hanya di DEV, di luar
// DEV halaman informasi (PRD FR-15).
// ?tab=belum membuka tab Belum ditugaskan, mis. dari angka di Dashboard Reviewer.
export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  const queue = <ReviewQueuePage key={tab ?? ""} initialTab={tab === "belum" ? "belum" : "ditugaskan"} />;

  return (
    <DashboardLayout>
      <RealAccountSwitch real={queue}>
        {isDev ? (
          queue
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
