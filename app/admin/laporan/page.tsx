import { Suspense } from "react";
import { BarChart3 } from "lucide-react";

import AdminRealSwitch from "@/components/admin/real/AdminRealSwitch";
import RealReportsPage from "@/components/admin/real/RealReportsPage";
import ReportsPage from "@/components/admin/ReportsPage";
import DashboardLayout from "@/components/layout/DashboardLayout";
import RoleGuidePage from "@/components/roles/RoleGuidePage";
import { isDev } from "@/lib/env";

// Laporan (PRD FR-16 I).
// - Akun sungguhan: dihitung di database, dijaga peran Admin dan verifikasi dua langkah (aal2).
// - Akun demo: data dummy hanya di DEV, di luar DEV halaman informasi.
export default function Page() {
  return (
    <DashboardLayout>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Memuat laporan...</p>}>
        <AdminRealSwitch real={<RealReportsPage />}>
          {isDev ? (
            <ReportsPage />
          ) : (
            <RoleGuidePage
              role="admin"
              title="Laporan"
              description="Laporan dibaca Admin setelah masuk dengan akun sungguhan."
              icon={BarChart3}
            />
          )}
        </AdminRealSwitch>
      </Suspense>
    </DashboardLayout>
  );
}
