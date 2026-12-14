import { Suspense } from "react";
import { Wrench } from "lucide-react";

import MaintenancePage from "@/components/admin/MaintenancePage";
import AdminRealSwitch from "@/components/admin/real/AdminRealSwitch";
import RealMaintenancePage from "@/components/admin/real/RealMaintenancePage";
import DashboardLayout from "@/components/layout/DashboardLayout";
import RoleGuidePage from "@/components/roles/RoleGuidePage";
import { isDev } from "@/lib/env";

// Mode Maintenance (PRD FR-16 K).
// - Akun sungguhan: jadwal di database, dijaga peran Admin dan verifikasi dua langkah (aal2);
//   penutupan situs selama Aktif ditegakkan di server (proxy.ts).
// - Akun demo: simulasi per browser hanya di DEV, di luar DEV halaman informasi.
export default function Page() {
  return (
    <DashboardLayout>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Memuat maintenance...</p>}>
        <AdminRealSwitch real={<RealMaintenancePage />}>
          {isDev ? (
            <MaintenancePage />
          ) : (
            <RoleGuidePage
              role="admin"
              title="Mode Maintenance"
              description="Mode Maintenance dikelola Admin setelah masuk dengan akun sungguhan."
              icon={Wrench}
            />
          )}
        </AdminRealSwitch>
      </Suspense>
    </DashboardLayout>
  );
}
