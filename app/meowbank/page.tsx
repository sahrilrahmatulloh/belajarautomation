import type { Metadata } from "next";

import DashboardLayout from "@/components/layout/DashboardLayout";
import MeowBankPage from "@/components/meowbank/MeowBankPage";

export const metadata: Metadata = {
  title: "MeowBank (demo) | belajarautomation.com",
  description: "Bank digital tiruan untuk latihan test manual, automation UI, dan API testing.",
};

export default function Page() {
  return (
    <DashboardLayout>
      <MeowBankPage />
    </DashboardLayout>
  );
}
