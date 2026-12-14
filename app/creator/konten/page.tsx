import { Suspense } from "react";
import { FileText } from "lucide-react";

import CreatorGuidePage from "@/components/creator/CreatorGuidePage";
import ContentsPage from "@/components/creator/studio/ContentsPage";
import DashboardLayout from "@/components/layout/DashboardLayout";
import RealAccountSwitch from "@/components/roles/RealAccountSwitch";
import { isDev } from "@/lib/env";

// Akun sungguhan memakai database di semua lingkungan. Akun demo: data dummy hanya di DEV, di luar
// DEV halaman informasi (PRD FR-15).
export default function Page() {
  // Filter status dibaca dari alamat (useSearchParams), jadi butuh Suspense saat prerender.
  const contents = (
    <Suspense fallback={<p className="text-sm text-muted-foreground">Memuat konten...</p>}>
      <ContentsPage />
    </Suspense>
  );

  return (
    <DashboardLayout>
      <RealAccountSwitch real={contents}>
        {isDev ? (
          contents
        ) : (
          <CreatorGuidePage
            title="Konten Saya"
            description="Simpan dan pantau tulisanmu di dokumen Google Docs milikmu."
            icon={FileText}
          />
        )}
      </RealAccountSwitch>
    </DashboardLayout>
  );
}
