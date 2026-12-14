"use client";

import PrototypeNotice from "@/components/creator/studio/PrototypeNotice";
import { buildReport } from "@/lib/content/reports";
import { useUrlFilters } from "@/lib/useUrlFilters";

import ReportView from "./ReportView";
import { useAdminData } from "./useAdminData";

const FILTER_KEYS = ["dari", "sampai"] as const;

// Laporan (PRD FR-16 I) untuk akun demo DEV. Dihitung dari data dummy yang ada.
export default function ReportsPage() {
  const { data } = useAdminData();
  const { values, setFilters } = useUrlFilters(FILTER_KEYS);

  if (!data) return <p className="py-10 text-center text-sm text-muted-foreground">Memuat laporan...</p>;

  const report = buildReport({ users: data.users, transactions: data.transactions, contents: data.contents, events: data.events, now: data.loadedAt, from: values.dari, to: values.sampai });

  return (
    <ReportView
      report={report}
      description="Dihitung dari data dummy yang ada."
      filters={values}
      onFiltersChange={setFilters}
      notice={<PrototypeNotice />}
    />
  );
}
