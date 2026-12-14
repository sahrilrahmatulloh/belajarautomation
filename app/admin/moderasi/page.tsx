import { Suspense } from "react";
import { ShieldAlert } from "lucide-react";

import ModerationPage from "@/components/admin/ModerationPage";
import AdminRealSwitch from "@/components/admin/real/AdminRealSwitch";
import RealModerationPage from "@/components/admin/real/RealModerationPage";
import DashboardLayout from "@/components/layout/DashboardLayout";
import RoleGuidePage from "@/components/roles/RoleGuidePage";
import { isDev } from "@/lib/env";

// Moderasi (PRD FR-16 D).
// - Akun sungguhan: penandaan otomatis dan tindakan di database, dijaga peran Admin dan
//   verifikasi dua langkah (aal2).
// - Akun demo: data dummy hanya di DEV, di luar DEV halaman informasi.
export default function Page() {
  return (
    <DashboardLayout>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Memuat moderasi...</p>}>
        <AdminRealSwitch real={<RealModerationPage />}>
          {isDev ? (
            <ModerationPage />
          ) : (
            <RoleGuidePage
              role="admin"
              title="Moderasi"
              description="Moderasi dikelola Admin setelah masuk dengan akun sungguhan."
              icon={ShieldAlert}
            />
          )}
        </AdminRealSwitch>
      </Suspense>
    </DashboardLayout>
  );
}
