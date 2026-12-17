"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Eye } from "lucide-react";

import IconAction from "@/components/common/IconAction";
import ListPagination from "@/components/common/ListPagination";
import { EditorDialog } from "@/components/creator/studio/EditorDialogs";
import SearchField from "@/components/filters/SearchField";
import { ROLE_LABELS } from "@/data/navigation";
import { ADMIN_ACTION_LABEL, AdminAuditEntry, AdminAuditLogPage, adminApi, announcementTargetLabel, MODERATION_REASON_LABEL, ModerationReason } from "@/lib/adminApi";
import { formatNumber } from "@/lib/format";
import { useCatalogFilters } from "@/lib/useUrlFilters";

import AdminList, { AdminColumn } from "../AdminList";

const FILTER_KEYS = ["q", "admin", "aksi", "dari", "sampai"] as const;
const selectClass = "h-11 w-full rounded-lg border border-input bg-background px-3 text-sm font-medium dark:bg-card";

function formatDateTime(iso: string) {
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jakarta",
  }).format(new Date(iso));
}

const CATALOG_LABELS: Record<string, string> = {
  available: "Tersedia",
  "coming-soon": "Segera hadir",
  ready: "Konten siap",
  draft: "Konten draf",
  free: "Gratis",
  premium: "Premium",
};

const MAINTENANCE_STATUS: Record<string, string> = { terjadwal: "Terjadwal", selesai: "Selesai", dibatalkan: "Dibatalkan" };

const actionLabel = (action: string) => ADMIN_ACTION_LABEL[action] ?? action;
const roleLabel = (role: unknown) => ROLE_LABELS[role as keyof typeof ROLE_LABELS] ?? (role === "student" ? "Pelajar" : String(role));
const roleList = (roles: unknown) => (Array.isArray(roles) && roles.length > 0 ? roles.map(roleLabel).join(", ") : "-");
const tierLabel = (tier: unknown) => (tier === "premium" ? "Premium" : tier === "pro" ? "Pro" : String(tier ?? "-"));

// Target yang dibaca manusia. Akun yang sudah dihapus tetap tercatat, tanpa nama.
function targetLabel(entry: AdminAuditEntry) {
  const judul = typeof entry.details.judul === "string" ? entry.details.judul : null;
  const person = entry.target_name ?? (entry.target_user ? "-" : "Akun dihapus");
  if (entry.action === "content_assign_reviewer") return judul ? `${judul} (Reviewer: ${person})` : person;
  if (entry.action.startsWith("content_") || entry.action.startsWith("announcement_") || entry.action === "catalog_course_update" || entry.action === "catalog_item_update") return judul ?? person;
  if (entry.action.startsWith("maintenance_")) {
    const after = entry.details.after as { start_at?: string } | null;
    return after?.start_at ? `Maintenance ${formatDateTime(after.start_at)} WIB` : "Maintenance";
  }
  return person;
}

// Rincian perubahan per jenis aksi (PRD FR-16 J), dalam kalimat, bukan data mentah.
function detailLines(entry: AdminAuditEntry): [string, string][] {
  const d = entry.details;
  switch (entry.action) {
    case "xp_correction": {
      const amount = Number(d.amount ?? 0);
      return [
        ["Jumlah", `${amount > 0 ? "+" : ""}${formatNumber(amount)} XP`],
        ["Total sesudah", `${formatNumber(Number(d.total_after ?? 0))} XP`],
      ];
    }
    case "membership_grant":
      return [
        ["Paket", tierLabel(d.tier)],
        ["Durasi", d.days ? `${formatNumber(Number(d.days))} hari` : "Tanpa batas waktu"],
      ];
    case "membership_revoke":
      return [["Perubahan", "Membership manual yang berlaku dicabut"]];
    case "role_add":
    case "role_remove":
      return [
        ["Peran", roleLabel(d.role)],
        ["Peran sebelum", roleList(d.roles_before)],
        ["Peran sesudah", roleList(d.roles_after)],
      ];
    case "creator_agreement": {
      const before = d.before as { signed_on?: string; document?: string } | null;
      const after = d.after as { signed_on?: string; document?: string } | null;
      return [
        ["Sebelum", before ? `${before.document} (${before.signed_on})` : "Belum ada"],
        ["Sesudah", after ? `${after.document} (${after.signed_on})` : "-"],
      ];
    }
    case "content_assign_reviewer":
      return [
        ["Konten", String(d.judul ?? "-")],
        ["Reviewer", entry.target_name ?? "-"],
      ];
    case "content_publish":
    case "content_takedown":
      return [
        ["Konten", String(d.judul ?? "-")],
        ["Slug", String(d.slug ?? "-")],
      ];
    case "catalog_course_update": {
      const before = (d.before ?? {}) as Record<string, string>;
      const after = (d.after ?? {}) as Record<string, string>;
      const describe = (state: Record<string, string>) =>
        [CATALOG_LABELS[state.availability], CATALOG_LABELS[state.content_status], CATALOG_LABELS[state.access]].filter(Boolean).join(" · ") || "-";
      return [
        ["Course", String(d.judul ?? d.course_slug ?? "-")],
        ["Sebelum", describe(before)],
        ["Sesudah", describe(after)],
      ];
    }
    case "catalog_item_update": {
      const status = (active: unknown, kind: unknown) => (active === true ? "Aktif" : kind === "roadmap" ? "Nonaktif (Segera hadir)" : "Nonaktif");
      return [
        [d.kind === "roadmap" ? "Roadmap" : "Latihan", String(d.judul ?? d.item_id ?? "-")],
        ["Sebelum", status(d.before, d.kind)],
        ["Sesudah", status(d.after, d.kind)],
      ];
    }
    case "announcement_draft":
    case "announcement_send":
    case "announcement_schedule":
    case "announcement_cancel": {
      const lines: [string, string][] = [
        ["Pengumuman", String(d.judul ?? "-")],
        ["Target", announcementTargetLabel(String(d.target_type ?? "semua"), (d.target_value as string | null) ?? null)],
      ];
      if (typeof d.scheduled_at === "string") lines.push(["Jadwal kirim", `${formatDateTime(d.scheduled_at)} WIB`]);
      return lines;
    }
    case "moderation_ignore": {
      const detail = (d.detail ?? {}) as { xp?: number; lessons?: number; avg_seconds?: number; wpm?: number };
      const flagReason = String(d.flag_reason ?? "lonjakan-xp") as ModerationReason;
      const reason = MODERATION_REASON_LABEL[flagReason] ?? MODERATION_REASON_LABEL["lonjakan-xp"];
      const pattern =
        flagReason === "lesson-terlalu-cepat"
          ? `${detail.lessons ?? 0} lesson, rata-rata ${detail.avg_seconds ?? 0} detik`
          : flagReason === "meowtype-tidak-wajar"
            ? `MeowType ${formatNumber(detail.wpm ?? 0)} WPM`
            : `${formatNumber(detail.xp ?? 0)} XP dalam sehari`;
      return [
        ["Penandaan", reason],
        ["Pola", pattern],
        ["Tanggal", String(d.flag_day ?? "-")],
      ];
    }
    case "moderation_hide":
    case "moderation_show":
      return [["Perubahan", entry.action === "moderation_hide" ? "Tidak tampil dan tidak dihitung di leaderboard" : "Tampil kembali di leaderboard"]];
    case "maintenance_schedule":
    case "maintenance_update":
    case "maintenance_cancel":
    case "maintenance_end": {
      type Snapshot = { start_at?: string; estimated_end_at?: string; prep_minutes?: number; message?: string; status?: string } | null;
      const describe = (state: Snapshot) =>
        state?.start_at && state.estimated_end_at
          ? `${formatDateTime(state.start_at)} sampai sekitar ${formatDateTime(state.estimated_end_at)} WIB, Persiapan ${state.prep_minutes} menit · ${MAINTENANCE_STATUS[state.status ?? ""] ?? state.status}`
          : "-";
      const before = d.before as Snapshot;
      const after = d.after as Snapshot;
      const lines: [string, string][] = [];
      if (before) lines.push(["Sebelum", describe(before)]);
      lines.push([before ? "Sesudah" : "Jadwal", describe(after)]);
      if (after?.message) lines.push(["Pesan", after.message]);
      return lines;
    }
    default:
      return Object.entries(d).map(([key, value]) => [key, typeof value === "string" ? value : JSON.stringify(value)]);
  }
}

// Log Aktivitas Admin untuk akun sungguhan (PRD FR-16 J): data dari database, hanya bisa dibaca.
// Hak akses diperiksa di database (peran Admin dengan sesi aal2); filter dan halaman disimpan di alamat.
export default function RealAuditLogPage() {
  const { values, search, setSearch, setFilters } = useCatalogFilters(FILTER_KEYS);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AdminAuditLogPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<AdminAuditEntry | null>(null);

  // Pencarian ditunda sebentar agar tidak memanggil database di setiap ketikan.
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      const result = await adminApi.auditLog({
        query: values.q,
        adminId: values.admin,
        action: values.aksi,
        from: values.dari,
        to: values.sampai,
        page,
      });
      if (!active) return;
      if (result.ok) {
        setData(result.data);
        setError(null);
      } else {
        setError(result.message);
      }
    }, 300);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [values.q, values.admin, values.aksi, values.dari, values.sampai, page]);

  const updateFilter = (key: (typeof FILTER_KEYS)[number], value: string) => {
    setFilters({ [key]: value });
    setPage(1);
  };

  const columns: AdminColumn<AdminAuditEntry>[] = [
    { header: "Aksi Admin", cell: (entry) => actionLabel(entry.action) },
    { header: "Waktu", cell: (entry) => <span className="whitespace-nowrap">{formatDateTime(entry.created_at)}</span> },
    { header: "Admin", cell: (entry) => entry.admin_name ?? "Akun dihapus" },
    {
      header: "Target",
      cell: (entry) =>
        entry.target_user && !entry.action.startsWith("content_") ? (
          <Link href={`/admin/pengguna/${entry.target_user}`} className="font-medium text-primary-accent hover:underline">
            {targetLabel(entry)}
          </Link>
        ) : (
          targetLabel(entry)
        ),
    },
    { header: "Alasan", cell: (entry) => entry.reason ?? "-" },
    {
      header: "Aksi",
      cell: (entry) => (
        <IconAction
          label={`Lihat rincian ${actionLabel(entry.action)}: ${targetLabel(entry)}`}
          tooltip="Lihat rincian"
          icon={Eye}
          onClick={() => setSelected(entry)}
        />
      ),
    },
  ];

  const hasFilter = Boolean(values.q || values.admin || values.aksi || values.dari || values.sampai);

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5">
      <header>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Log Aktivitas Admin</h1>
        <p className="mt-1 text-muted-foreground">Seluruh aksi Admin. Log tidak dapat diubah atau dihapus.</p>
      </header>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <div className="sm:col-span-2 xl:col-span-5">
          <SearchField
            label="Cari log"
            value={search}
            placeholder="Cari nama, email, alasan, atau judul konten..."
            onChange={(value) => {
              setSearch(value);
              setPage(1);
            }}
          />
        </div>
        <select aria-label="Filter Admin" value={values.admin} onChange={(event) => updateFilter("admin", event.target.value)} className={selectClass}>
          <option value="">Semua Admin</option>
          {(data?.admins ?? []).map((admin) => (
            <option key={admin.id} value={admin.id}>
              {admin.name ?? "-"}
            </option>
          ))}
        </select>
        <select aria-label="Filter jenis aksi" value={values.aksi} onChange={(event) => updateFilter("aksi", event.target.value)} className={selectClass}>
          <option value="">Semua aksi</option>
          {Object.entries(ADMIN_ACTION_LABEL).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <label className="text-sm font-medium">
          Dari tanggal
          <input type="date" value={values.dari} onChange={(event) => updateFilter("dari", event.target.value)} className={`${selectClass} mt-1`} />
        </label>
        <label className="text-sm font-medium">
          Sampai tanggal
          <input type="date" value={values.sampai} onChange={(event) => updateFilter("sampai", event.target.value)} className={`${selectClass} mt-1`} />
        </label>
      </div>

      {error ? (
        <p role="alert" className="rounded-2xl border border-destructive/40 bg-destructive/5 px-6 py-4 text-sm text-destructive">
          {error}
        </p>
      ) : !data ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Memuat log...</p>
      ) : data.rows.length > 0 ? (
        <>
          <AdminList label="log aktivitas" rows={data.rows} columns={columns} rowKey={(entry) => String(entry.id)} />
          <ListPagination total={data.total} page={page} pageSize={data.page_size} itemLabel="log" onChange={setPage} />
        </>
      ) : (
        <p className="rounded-2xl border border-dashed border-border bg-card px-6 py-10 text-center text-sm text-muted-foreground">
          {hasFilter ? "Tidak ada log yang cocok." : "Belum ada aktivitas Admin."}
        </p>
      )}

      {selected && (
        <EditorDialog title={`${actionLabel(selected.action)}: ${targetLabel(selected)}`} onClose={() => setSelected(null)}>
          <dl className="mt-4 space-y-2 text-sm">
            {[
              ["Waktu", formatDateTime(selected.created_at)] as [string, string],
              ["Admin", selected.admin_name ?? "Akun dihapus"] as [string, string],
              ["Alasan", selected.reason ?? "-"] as [string, string],
              ...detailLines(selected),
            ].map(([label, value]) => (
              <div key={label} className="grid gap-1 sm:grid-cols-[10rem_1fr]">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="min-w-0 [overflow-wrap:anywhere]">{value}</dd>
              </div>
            ))}
          </dl>
        </EditorDialog>
      )}
    </div>
  );
}
