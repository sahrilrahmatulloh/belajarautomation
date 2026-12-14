import { FilePlus2 } from "lucide-react";

import CreatorGuidePage from "@/components/creator/CreatorGuidePage";
import ContentTypePage from "@/components/creator/studio/ContentTypePage";
import DashboardLayout from "@/components/layout/DashboardLayout";
import RealAccountSwitch from "@/components/roles/RealAccountSwitch";
import { isDev } from "@/lib/env";

// Akun sungguhan memakai database di semua lingkungan. Akun demo: data dummy hanya di DEV, di luar
// DEV halaman informasi (PRD FR-15).
export default function Page() {
  return (
    <DashboardLayout>
      <RealAccountSwitch real={<ContentTypePage />}>
        {isDev ? (
          <ContentTypePage />
        ) : (
          <CreatorGuidePage
            title="Buat Konten"
            description="Tulis artikel baru di Google Docs memakai template resmi."
            icon={FilePlus2}
          />
        )}
      </RealAccountSwitch>
    </DashboardLayout>
  );
}
