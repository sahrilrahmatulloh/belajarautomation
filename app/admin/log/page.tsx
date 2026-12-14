import { Suspense } from "react";
import { ScrollText } from "lucide-react";

import AuditLogPage from "@/components/admin/AuditLogPage";
import AdminRealSwitch from "@/components/admin/real/AdminRealSwitch";
import RealAuditLogPage from "@/components/admin/real/RealAuditLogPage";
import DashboardLayout from "@/components/layout/DashboardLayout";
import RoleGuidePage from "@/components/roles/RoleGuidePage";
import { isDev } from "@/lib/env";

// Log Aktivitas Admin (PRD FR-16 J).
// - Akun sungguhan: data dari database, dijaga peran Admin dan verifikasi dua langkah di database (PRD 8.3).
// - Akun demo: data dummy hanya di DEV, di luar DEV halaman informasi.
export default function Page() {
  return (
    <DashboardLayout>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Memuat log...</p>}>
        <AdminRealSwitch real={<RealAuditLogPage />}>
          {isDev ? (
            <AuditLogPage />
          ) : (
            <RoleGuidePage
              role="admin"
              title="Log Aktivitas Admin"
              description="Log aktivitas tersedia setelah backend siap."
              icon={ScrollText}
            />
          )}
        </AdminRealSwitch>
      </Suspense>
    </DashboardLayout>
  );
}
