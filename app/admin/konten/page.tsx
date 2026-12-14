import { Suspense } from "react";
import { Files } from "lucide-react";

import AllContentsPage from "@/components/admin/AllContentsPage";
import DashboardLayout from "@/components/layout/DashboardLayout";
import RealAccountSwitch from "@/components/roles/RealAccountSwitch";
import RoleGuidePage from "@/components/roles/RoleGuidePage";
import { isDev } from "@/lib/env";

// Semua Konten (PRD FR-16). Akun sungguhan memakai database di semua lingkungan. Akun demo: data
// dummy hanya di DEV, di luar DEV halaman informasi (PRD FR-15).
export default function Page() {
  const contents = (
    <Suspense fallback={<p className="text-sm text-muted-foreground">Memuat konten...</p>}>
      <AllContentsPage />
    </Suspense>
  );

  return (
    <DashboardLayout>
      <RealAccountSwitch real={contents}>
        {isDev ? (
          contents
        ) : (
          <RoleGuidePage
            role="admin"
            title="Semua Konten"
            description="Terbitkan konten yang sudah disetujui Reviewer."
            icon={Files}
          />
        )}
      </RealAccountSwitch>
    </DashboardLayout>
  );
}
