"use client";

import { useEffect, useState } from "react";

import { COURSES } from "@/data/courses";
import { AdminReportData, adminApi } from "@/lib/adminApi";
import { Report } from "@/lib/content/reports";
import { useUrlFilters } from "@/lib/useUrlFilters";

import ReportView from "../ReportView";

const FILTER_KEYS = ["dari", "sampai"] as const;

const courseTitle = (slug: string) => COURSES.find((course) => course.slug === slug)?.title ?? slug;

function toReport(data: AdminReportData): Report {
  return {
    newUsers: data.new_users,
    active7: data.active_7d,
    active30: data.active_30d,
    sales: [],
    courses: data.courses.map((item) => ({ title: courseTitle(item.course_slug), started: item.started, completed: item.completed })),
    published: data.published.map((item) => ({ id: String(item.id), title: item.title ?? "(Tanpa judul)", at: item.published_at })),
  };
}

// Laporan akun sungguhan (PRD FR-16 I) dari database, dijaga peran Admin dan sesi aal2.
// Penjualan belum tercatat sampai pembayaran tersambung (Fase 5).
export default function RealReportsPage() {
  const { values, setFilters } = useUrlFilters(FILTER_KEYS);
  const [result, setResult] = useState<{ key: string; report: Report } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const key = `${values.dari}|${values.sampai}`;

  useEffect(() => {
    let active = true;
    (async () => {
      const response = await adminApi.report(values.dari, values.sampai);
      if (!active) return;
      if (response.ok) {
        setResult({ key: `${values.dari}|${values.sampai}`, report: toReport(response.data) });
        setError(null);
      } else {
        setError(response.message);
      }
    })();
    return () => {
      active = false;
    };
  }, [values.dari, values.sampai]);

  if (error && !result) return <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{error}</p>;

  return (
    <ReportView
      report={result?.key === key ? result.report : null}
      description="Dihitung dari data database. Tanggal memakai WIB."
      filters={values}
      onFiltersChange={setFilters}
      salesNote="Penjualan tercatat setelah pembayaran tersambung."
    />
  );
}
