"use client";

import { useEffect, useState } from "react";
import { Pencil, X } from "lucide-react";

import ConfirmDialog from "@/components/common/ConfirmDialog";
import IconAction from "@/components/common/IconAction";
import { NotificationPreviewRow } from "@/components/notifications/NotificationItem";
import { NOTIFICATION_GROUPS } from "@/data/notificationGroups";
import {
  AdminAnnouncement,
  AdminAnnouncementsData,
  adminApi,
  AnnouncementDraft,
  AnnouncementMode,
  AnnouncementTargetType,
  announcementTargetLabel,
  TIER_LABEL,
} from "@/lib/adminApi";
import { isAvailableHref } from "@/lib/notificationTarget";
import { notify } from "@/lib/notify";
import { useUrlFilters } from "@/lib/useUrlFilters";
import { MembershipTier } from "@/types/Membership";

import AdminList, { AdminColumn } from "../AdminList";
import { formatDateTime } from "../useAdminData";

const FILTER_KEYS = ["status"] as const;
const fieldClass = "mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-normal dark:bg-card";
const selectClass = "h-11 w-full rounded-lg border border-input bg-background px-3 text-sm font-medium dark:bg-card";

type Status = AdminAnnouncement["status"];
const STATUS_LABELS: Record<Status, string> = { draf: "Draf", terjadwal: "Terjadwal", terkirim: "Terkirim", dibatalkan: "Dibatalkan" };
const TIERS: MembershipTier[] = ["basic", "pro", "premium"];
// Semua akun berperan pelajar, jadi target peran hanya untuk peran tambahan.
const ROLES = [
  { value: "creator", label: "Creator" },
  { value: "reviewer", label: "Reviewer" },
  { value: "admin", label: "Admin" },
] as const;

// scheduledAt memakai nilai input datetime-local yang dibaca sebagai WIB (PRD FR-16 Prinsip).
type Form = Omit<AnnouncementDraft, "scheduledAt"> & { scheduledAt: string };
const EMPTY_FORM: Form = { title: "", body: "", href: "", group: "content", targetType: "semua", targetValue: null, scheduledAt: "" };

function wibToIso(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const time = Date.parse(`${value}:00+07:00`);
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

// Pemeriksaan di browser agar pesan muncul sebelum memanggil database; database tetap menegakkan
// aturan yang sama (kecuali keberadaan halaman tujuan, yang hanya diketahui aplikasi).
function validate(form: Form, mode: AnnouncementMode): string | null {
  if (!form.title.trim()) return "Judul pengumuman wajib diisi.";
  if (mode !== "draf" && !form.body.trim()) return "Isi pengumuman wajib diisi.";
  const href = form.href.trim();
  if (href && (!href.startsWith("/") || href.startsWith("//") || !isAvailableHref(href))) return "Tautan tujuan harus halaman internal yang tersedia, mis. /learn.";
  if (mode === "jadwal") {
    const iso = wibToIso(form.scheduledAt);
    if (!iso) return "Waktu kirim wajib diisi.";
    if (Date.parse(iso) <= Date.now()) return "Waktu kirim harus di masa depan.";
  }
  return null;
}

// Pengumuman untuk akun sungguhan (PRD FR-16 H): data dari database, hanya Admin dengan sesi aal2.
// Jadwal dianggap terkirim begitu waktunya tiba; sebelum itu dapat dibatalkan.
export default function RealAnnouncementsPage() {
  const { values, setFilters } = useUrlFilters(FILTER_KEYS);
  const [data, setData] = useState<AdminAnnouncementsData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [form, setForm] = useState<Form>(EMPTY_FORM);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [isSchedule, setIsSchedule] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [cancelling, setCancelling] = useState<AdminAnnouncement | null>(null);
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [previewAt] = useState(() => new Date().toISOString());

  // Dinaikkan setelah menyimpan atau membatalkan agar riwayat dimuat ulang dari database.
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    (async () => {
      const result = await adminApi.announcements();
      if (!active) return;
      if (result.ok) {
        setData(result.data);
        setLoadError(null);
      } else {
        setLoadError(result.message);
      }
    })();
    return () => {
      active = false;
    };
  }, [version]);

  if (loadError && !data) return <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{loadError}</p>;
  if (!data) return <p className="py-10 text-center text-sm text-muted-foreground">Memuat pengumuman...</p>;

  const recipients = form.targetType === "semua" ? data.audience.semua : data.audience[(form.targetValue ?? "") as keyof typeof data.audience] ?? 0;
  const target = announcementTargetLabel(form.targetType, form.targetValue);
  const history = data.rows.filter((item) => !values.status || item.status === values.status);
  const update = <K extends keyof Form>(key: K, value: Form[K]) => setForm((current) => ({ ...current, [key]: value }));

  const changeTargetType = (type: AnnouncementTargetType) =>
    setForm((current) => ({ ...current, targetType: type, targetValue: type === "membership" ? "pro" : type === "peran" ? "creator" : null }));

  const tryConfirm = () => {
    const problem = validate(form, "kirim");
    setError(problem ?? "");
    if (!problem) setIsConfirming(true);
  };

  const save = async (mode: AnnouncementMode) => {
    const problem = validate(form, mode);
    if (problem) {
      setIsConfirming(false);
      return setError(problem);
    }
    setIsSaving(true);
    const draft: AnnouncementDraft = { ...form, title: form.title.trim(), body: form.body.trim(), href: form.href.trim(), scheduledAt: mode === "jadwal" ? wibToIso(form.scheduledAt) : null };
    const result = await adminApi.saveAnnouncement(draftId, draft, mode);
    setIsSaving(false);
    setIsConfirming(false);
    if (!result.ok) return setError(result.message);
    setError("");
    notify.success(mode === "draf" ? "Draf tersimpan." : mode === "kirim" ? "Pengumuman terkirim." : "Pengumuman dijadwalkan.");
    setForm(EMPTY_FORM);
    setDraftId(null);
    setIsSchedule(false);
    setVersion((value) => value + 1);
  };

  const edit = (item: AdminAnnouncement) => {
    setForm({ title: item.title, body: item.body, href: item.href, group: item.group, targetType: item.target_type, targetValue: item.target_value, scheduledAt: "" });
    setDraftId(item.id);
    setIsSchedule(false);
    setError("");
  };

  const resetForm = () => {
    setForm(EMPTY_FORM);
    setDraftId(null);
    setIsSchedule(false);
    setError("");
  };

  const cancel = async () => {
    if (!cancelling) return;
    const result = await adminApi.cancelAnnouncement(cancelling.id);
    setCancelling(null);
    if (!result.ok) {
      notify.error(result.message);
    } else {
      notify.success("Pengumuman dibatalkan.");
    }
    setVersion((value) => value + 1);
  };

  const columns: AdminColumn<AdminAnnouncement>[] = [
    { header: "Judul", cell: (item) => item.title },
    { header: "Target", cell: (item) => announcementTargetLabel(item.target_type, item.target_value) },
    { header: "Grup", cell: (item) => NOTIFICATION_GROUPS[item.group].label },
    { header: "Status", cell: (item) => STATUS_LABELS[item.status] },
    { header: "Waktu (WIB)", cell: (item) => <span className="whitespace-nowrap">{formatDateTime(item.sent_at ?? item.scheduled_at ?? item.created_at)}</span> },
    { header: "Pembuat", cell: (item) => item.created_by_name ?? "Akun dihapus" },
    {
      header: "Aksi",
      cell: (item) => (
        <span className="flex flex-wrap items-center gap-1">
          {item.status === "draf" && <IconAction label={`Ubah ${item.title}`} tooltip="Ubah draf" icon={Pencil} onClick={() => edit(item)} />}
          {item.status === "terjadwal" && <IconAction label={`Batalkan ${item.title}`} tooltip="Batalkan jadwal" icon={X} tone="destructive" onClick={() => setCancelling(item)} />}
          {item.status !== "draf" && item.status !== "terjadwal" && "-"}
        </span>
      ),
    },
  ];

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <header>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Pengumuman</h1>
        <p className="mt-1 text-muted-foreground">Kirim notifikasi ke pengguna, mengikuti preferensi notifikasi mereka.</p>
      </header>

      {error && <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section aria-labelledby="buat-pengumuman" className="space-y-3 rounded-2xl border border-border bg-card p-5">
          <h2 id="buat-pengumuman" className="font-bold">{draftId ? "Ubah Draf" : "Buat Pengumuman"}</h2>
          <label className="block text-sm font-medium">
            Judul
            <input value={form.title} maxLength={120} onChange={(event) => update("title", event.target.value)} className={fieldClass} />
          </label>
          <label className="block text-sm font-medium">
            Isi
            <textarea rows={3} value={form.body} maxLength={1000} onChange={(event) => update("body", event.target.value)} className={fieldClass} />
          </label>
          <label className="block text-sm font-medium">
            Tautan tujuan (opsional)
            <input value={form.href} onChange={(event) => update("href", event.target.value)} placeholder="/learn" className={fieldClass} />
            <span className="mt-1 block text-xs font-normal text-muted-foreground">Hanya tautan internal, diawali garis miring. Kosongkan agar pengumuman dibuka di modal.</span>
          </label>
          <label className="block text-sm font-medium">
            Grup notifikasi
            <select value={form.group} onChange={(event) => update("group", event.target.value as Form["group"])} className={fieldClass}>
              <option value="content">Konten baru</option>
              <option value="system">Akun dan sistem</option>
            </select>
          </label>
          <label className="block text-sm font-medium">
            Target
            <select value={form.targetType} onChange={(event) => changeTargetType(event.target.value as AnnouncementTargetType)} className={fieldClass}>
              <option value="semua">Semua pengguna</option>
              <option value="membership">Membership tertentu</option>
              <option value="peran">Peran tertentu</option>
            </select>
          </label>
          {form.targetType === "membership" && (
            <label className="block text-sm font-medium">
              Membership
              <select value={form.targetValue ?? "pro"} onChange={(event) => update("targetValue", event.target.value)} className={fieldClass}>
                {TIERS.map((tier) => <option key={tier} value={tier}>{TIER_LABEL[tier]}</option>)}
              </select>
            </label>
          )}
          {form.targetType === "peran" && (
            <label className="block text-sm font-medium">
              Peran
              <select value={form.targetValue ?? "creator"} onChange={(event) => update("targetValue", event.target.value)} className={fieldClass}>
                {ROLES.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}
              </select>
            </label>
          )}
          <p className="text-sm text-muted-foreground">Sekitar {recipients} akun aktif sesuai target.</p>
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={isSchedule} onChange={(event) => setIsSchedule(event.target.checked)} className="h-4 w-4 accent-primary" />
            Jadwalkan
          </label>
          {isSchedule && (
            <label className="block text-sm font-medium">
              Waktu kirim (WIB)
              <input type="datetime-local" value={form.scheduledAt} onChange={(event) => update("scheduledAt", event.target.value)} className={fieldClass} />
            </label>
          )}
          <div className="flex flex-wrap gap-2 pt-1">
            <button type="button" disabled={isSaving} onClick={() => void save("draf")} className="min-h-10 rounded-xl border border-border px-4 text-sm font-semibold transition-colors hover:bg-accent disabled:opacity-60">
              Simpan Draf
            </button>
            {isSchedule ? (
              <button type="button" disabled={isSaving} onClick={() => void save("jadwal")} className="min-h-10 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover disabled:opacity-60">
                Jadwalkan Pengumuman
              </button>
            ) : (
              <button type="button" disabled={isSaving} onClick={tryConfirm} className="min-h-10 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover disabled:opacity-60">
                Kirim Sekarang
              </button>
            )}
            {draftId && (
              <button type="button" onClick={resetForm} className="min-h-10 rounded-xl px-4 text-sm font-semibold text-muted-foreground transition-colors hover:bg-accent">
                Batal ubah
              </button>
            )}
          </div>
        </section>

        <section aria-labelledby="pratinjau-notifikasi" className="self-start rounded-2xl border border-border bg-card p-5">
          <h2 id="pratinjau-notifikasi" className="font-bold">Pratinjau Notifikasi</h2>
          <div className="mt-3 overflow-hidden rounded-xl border border-border">
            <NotificationPreviewRow group={form.group} title={form.title || "Judul pengumuman"} body={form.body || "Isi pengumuman"} createdAt={previewAt} />
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Grup {NOTIFICATION_GROUPS[form.group].label} · {target} · {form.href.trim() ? `Membuka ${form.href.trim()}` : "Dibuka di modal"}
          </p>
        </section>
      </div>

      <section aria-labelledby="riwayat-pengumuman" className="space-y-3">
        <h2 id="riwayat-pengumuman" className="text-lg font-bold">Riwayat Pengumuman</h2>
        <select aria-label="Filter status" value={values.status} onChange={(event) => setFilters({ status: event.target.value })} className={`${selectClass} sm:max-w-xs`}>
          <option value="">Semua status</option>
          {(Object.keys(STATUS_LABELS) as Status[]).map((status) => <option key={status} value={status}>{STATUS_LABELS[status]}</option>)}
        </select>
        {history.length > 0 ? (
          <AdminList label="pengumuman" rows={history} columns={columns} rowKey={(item) => item.id} />
        ) : (
          <p className="rounded-2xl border border-dashed border-border bg-card px-6 py-10 text-center text-sm text-muted-foreground">Belum ada pengumuman.</p>
        )}
      </section>

      {isConfirming && (
        <ConfirmDialog
          title="Kirim pengumuman ini?"
          description={`Dikirim ke ${target}, sekitar ${recipients} akun aktif. Pengumuman yang terkirim tidak bisa ditarik.`}
          confirmLabel="Kirim"
          onConfirm={() => void save("kirim")}
          onClose={() => setIsConfirming(false)}
        />
      )}
      {cancelling && (
        <ConfirmDialog
          title="Batalkan pengumuman ini?"
          description={`"${cancelling.title}" tidak akan terkirim. Catatannya tetap ada di riwayat.`}
          confirmLabel="Batalkan pengumuman"
          isDestructive
          onConfirm={() => void cancel()}
          onClose={() => setCancelling(null)}
        />
      )}
    </div>
  );
}
