import { Suspense } from "react";
import { LibraryBig } from "lucide-react";

import CatalogPage from "@/components/admin/CatalogPage";
import AdminRealSwitch from "@/components/admin/real/AdminRealSwitch";
import RealCatalogPage from "@/components/admin/real/RealCatalogPage";
import DashboardLayout from "@/components/layout/DashboardLayout";
import RoleGuidePage from "@/components/roles/RoleGuidePage";
import { isDev } from "@/lib/env";

// Katalog Belajar (PRD FR-16 G).
// - Akun sungguhan: status course di database, diubah lewat Server Action yang memeriksa sesi
//   Admin (verifikasi dua langkah) dan aturan katalog.
// - Akun demo: data dummy hanya di DEV, di luar DEV halaman informasi.
export default function Page() {
  return (
    <DashboardLayout>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Memuat katalog...</p>}>
        <AdminRealSwitch real={<RealCatalogPage />}>
          {isDev ? (
            <CatalogPage />
          ) : (
            <RoleGuidePage
              role="admin"
              title="Katalog Belajar"
              description="Status course dikelola Admin setelah masuk dengan akun sungguhan."
              icon={LibraryBig}
            />
          )}
        </AdminRealSwitch>
      </Suspense>
    </DashboardLayout>
  );
}
