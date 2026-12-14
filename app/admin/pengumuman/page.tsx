import { Suspense } from "react";
import { Megaphone } from "lucide-react";

import AnnouncementsPage from "@/components/admin/AnnouncementsPage";
import AdminRealSwitch from "@/components/admin/real/AdminRealSwitch";
import RealAnnouncementsPage from "@/components/admin/real/RealAnnouncementsPage";
import DashboardLayout from "@/components/layout/DashboardLayout";
import RoleGuidePage from "@/components/roles/RoleGuidePage";
import { isDev } from "@/lib/env";

// Pengumuman (PRD FR-16 H).
// - Akun sungguhan: data di database, dijaga peran Admin dan verifikasi dua langkah (aal2).
// - Akun demo: data dummy hanya di DEV, di luar DEV halaman informasi.
export default function Page() {
  return (
    <DashboardLayout>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Memuat pengumuman...</p>}>
        <AdminRealSwitch real={<RealAnnouncementsPage />}>
          {isDev ? (
            <AnnouncementsPage />
          ) : (
            <RoleGuidePage
              role="admin"
              title="Pengumuman"
              description="Pengumuman dikirim Admin setelah masuk dengan akun sungguhan."
              icon={Megaphone}
            />
          )}
        </AdminRealSwitch>
      </Suspense>
    </DashboardLayout>
  );
}
