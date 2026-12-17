import type { Metadata } from "next";

import DashboardLayout from "@/components/layout/DashboardLayout";
import MeowTypePage from "@/components/meowtype/MeowTypePage";

export const metadata: Metadata = { title: "MeowType | belajarautomation.com" };

// Tamu boleh bermain tanpa XP (PRD FR-04 B), jadi halaman ini tidak mewajibkan login.
export default function Page() {
  return (
    <DashboardLayout publicAccess>
      <MeowTypePage />
    </DashboardLayout>
  );
}
