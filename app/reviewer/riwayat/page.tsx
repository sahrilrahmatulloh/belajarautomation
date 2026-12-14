import { History } from "lucide-react";

import DashboardLayout from "@/components/layout/DashboardLayout";
import ReviewQueuePage from "@/components/reviewer/ReviewQueuePage";
import RealAccountSwitch from "@/components/roles/RealAccountSwitch";
import RoleGuidePage from "@/components/roles/RoleGuidePage";
import { isDev } from "@/lib/env";

// Akun sungguhan memakai database di semua lingkungan. Akun demo: data dummy hanya di DEV, di luar
// DEV halaman informasi (PRD FR-15).
export default function Page() {
  return (
    <DashboardLayout>
      <RealAccountSwitch real={<ReviewQueuePage initialTab="riwayat" />}>
        {isDev ? (
          <ReviewQueuePage initialTab="riwayat" />
        ) : (
          <RoleGuidePage
            role="reviewer"
            title="Riwayat Review"
            description="Riwayat review tersimpan di komentar pada setiap dokumen."
            icon={History}
          />
        )}
      </RealAccountSwitch>
    </DashboardLayout>
  );
}
