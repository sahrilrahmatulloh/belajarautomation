"use client";

import { useEffect, useState } from "react";

import { useMaintenance } from "@/components/maintenance/useMaintenance";
import { AdminMaintenanceWindow, adminApi, MaintenanceDraft } from "@/lib/adminApi";
import {
  DEFAULT_PREP_MINUTES,
  earliestStartTime,
  formatMaintenanceTime,
  maintenanceCancelNotice,
  maintenancePhase,
  maintenanceScheduleNotice,
  PREP_OPTIONS,
  prepStartTime,
} from "@/lib/maintenanceRules";
import { refreshMaintenanceStatus } from "@/lib/maintenanceStatus";
import { notify } from "@/lib/notify";
import { toWibInput, wibInputToIso } from "@/lib/wibInput";
import { MaintenancePhase, MaintenanceWindow } from "@/types/Maintenance";

import AdminList, { AdminColumn } from "../AdminList";
import ReasonDialog from "../ReasonDialog";

const fieldClass = "mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-normal dark:bg-card";
const secondaryButton = "min-h-10 rounded-xl border border-border px-4 text-sm font-semibold transition-colors hover:bg-accent";
const primaryButton = "min-h-10 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover";

const PHASE_LABELS: Record<MaintenancePhase, string> = { terjadwal: "Terjadwal", persiapan: "Persiapan", aktif: "Aktif" };
const HOUR_MS = 3_600_000;

interface Form {
  // Isian datetime-local, dibaca sebagai WIB.
  startAt: string;
  estimatedEndAt: string;
  prepMinutes: number;
  message: string;
}

const EMPTY_FORM: Form = { startAt: "", estimatedEndAt: "", prepMinutes: DEFAULT_PREP_MINUTES, message: "" };

// Bentuk yang dipakai aturan tahap di lib/maintenanceRules.
function toWindow(item: AdminMaintenanceWindow): MaintenanceWindow {
  return {
    id: item.id,
    startAt: item.start_at,
    estimatedEndAt: item.estimated_end_at,
    prepMinutes: item.prep_minutes,
    message: item.message,
    status: item.status,
    createdBy: item.created_by ?? "",
    createdAt: item.created_at,
    endedAt: item.ended_at,
    endedBy: null,
  };
}

function statusLabel(item: AdminMaintenanceWindow, now: number) {
  if (item.status === "selesai") return "Selesai";
  if (item.status === "dibatalkan") return "Dibatalkan";
  return PHASE_LABELS[maintenancePhase(toWindow(item), now) ?? "terjadwal"];
}

// Pemeriksaan di browser agar pesan jelas sebelum memanggil database; database menegakkan aturan
// yang sama.
function validate(form: Form): { draft: MaintenanceDraft } | { error: string } {
  const startAt = wibInputToIso(form.startAt);
  if (!startAt) return { error: "Waktu mulai wajib diisi." };
  const earliest = earliestStartTime(Date.now(), form.prepMinutes);
  // Toleransi satu menit karena isian waktu hanya sampai menit.
  if (Date.parse(startAt) < earliest - 60_000) {
    return { error: `Waktu mulai paling cepat ${formatMaintenanceTime(new Date(earliest).toISOString())}, yaitu saat ini ditambah Persiapan ${form.prepMinutes} menit.` };
  }
  const estimatedEndAt = wibInputToIso(form.estimatedEndAt);
  if (!estimatedEndAt) return { error: "Perkiraan selesai wajib diisi." };
  if (Date.parse(estimatedEndAt) <= Date.parse(startAt)) return { error: "Perkiraan selesai harus setelah waktu mulai." };
  const message = form.message.trim();
  if (!message) return { error: "Pesan untuk pengguna wajib diisi." };
  return { draft: { startAt, estimatedEndAt, prepMinutes: form.prepMinutes, message } };
}

type PendingAction = { kind: "simpan" } | { kind: "batalkan" | "akhiri"; window: AdminMaintenanceWindow };

// Mode Maintenance untuk akun sungguhan (PRD FR-16 K): jadwal di database, dijaga peran Admin
// dan verifikasi dua langkah. Selama Aktif, server menutup situs untuk selain Admin (kode 503).
export default function RealMaintenancePage() {
  const { now } = useMaintenance();
  const [rows, setRows] = useState<AdminMaintenanceWindow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [form, setForm] = useState<Form>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [dialogError, setDialogError] = useState("");
  // Jam halaman ini; ikut berdetak selama ada jadwal berjalan di status situs.
  const [clock, setClock] = useState(() => Date.now());

  useEffect(() => {
    let active = true;
    (async () => {
      const result = await adminApi.maintenanceWindows();
      if (!active) return;
      if (result.ok) {
        setRows(result.data);
        setLoadError(null);
      } else {
        setLoadError(result.message);
      }
    })();
    return () => {
      active = false;
    };
  }, [version]);

  // Tahap dihitung ulang setiap detik selama ada jadwal berjalan.
  const current = rows?.find((item) => item.status === "terjadwal") ?? null;
  useEffect(() => {
    if (!current) return;
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [current]);

  if (loadError && !rows) return <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{loadError}</p>;
  if (!rows) return <p className="py-10 text-center text-sm text-muted-foreground">Memuat maintenance...</p>;

  const at = Math.max(now, clock);
  const phase = current ? maintenancePhase(toWindow(current), at) : null;
  const showForm = !current || isFormOpen;
  const update = <K extends keyof Form>(key: K, value: Form[K]) => setForm((previous) => ({ ...previous, [key]: value }));

  const fillEarliest = () => {
    const start = earliestStartTime(Date.now(), form.prepMinutes);
    setForm((value) => ({ ...value, startAt: toWibInput(start), estimatedEndAt: value.estimatedEndAt || toWibInput(start + HOUR_MS) }));
  };

  const edit = (item: AdminMaintenanceWindow) => {
    setForm({ startAt: toWibInput(Date.parse(item.start_at)), estimatedEndAt: toWibInput(Date.parse(item.estimated_end_at)), prepMinutes: item.prep_minutes, message: item.message });
    setEditingId(item.id);
    setIsFormOpen(true);
  };

  const closeForm = () => {
    setForm(EMPTY_FORM);
    setEditingId(null);
    setIsFormOpen(false);
  };

  const confirm = async (reason: string) => {
    if (!pending) return;
    let result;
    if (pending.kind === "simpan") {
      const checked = validate(form);
      if ("error" in checked) return setDialogError(checked.error);
      const notice = maintenanceScheduleNotice(checked.draft, editingId !== null);
      result = await adminApi.saveMaintenance(editingId, checked.draft, reason, notice);
    } else if (pending.kind === "batalkan") {
      result = await adminApi.cancelMaintenance(pending.window.id, reason, maintenanceCancelNotice({ startAt: pending.window.start_at }));
    } else {
      result = await adminApi.endMaintenance(pending.window.id, reason);
    }
    if (!result.ok) return setDialogError(result.message);

    notify.success(
      pending.kind === "simpan"
        ? editingId
          ? "Jadwal maintenance diubah. Pengumuman perubahan terkirim ke semua pengguna."
          : "Maintenance dijadwalkan. Pengumuman terkirim ke semua pengguna."
        : pending.kind === "batalkan"
          ? "Maintenance dibatalkan. Pengumuman pembatalan terkirim ke semua pengguna."
          : "Maintenance diakhiri. Situs kembali terbuka untuk semua pengguna."
    );
    if (pending.kind === "simpan") closeForm();
    setPending(null);
    setDialogError("");
    setVersion((value) => value + 1);
    void refreshMaintenanceStatus();
  };

  const columns: AdminColumn<AdminMaintenanceWindow>[] = [
    { header: "Mulai", cell: (item) => <span className="whitespace-nowrap">{formatMaintenanceTime(item.start_at)}</span> },
    { header: "Perkiraan selesai", cell: (item) => <span className="whitespace-nowrap">{formatMaintenanceTime(item.estimated_end_at)}</span> },
    { header: "Persiapan", cell: (item) => `${item.prep_minutes} menit` },
    { header: "Status", cell: (item) => statusLabel(item, at) },
    { header: "Pembuat", cell: (item) => item.created_by_name ?? "Akun dihapus" },
    { header: "Diakhiri", cell: (item) => (item.ended_at ? <span className="whitespace-nowrap">{formatMaintenanceTime(item.ended_at)}</span> : "-") },
  ];

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <header>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Mode Maintenance</h1>
        <p className="mt-1 text-muted-foreground">Tutup situs sementara untuk perbaikan. Selama Aktif, hanya Admin yang dapat masuk.</p>
      </header>

      {current && phase && (
        <section aria-labelledby="jadwal-berjalan" className="space-y-4 rounded-2xl border border-border bg-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="jadwal-berjalan" className="font-bold">Jadwal Berjalan</h2>
            <span className="rounded-full border border-amber-500/50 bg-amber-500/10 px-2.5 py-0.5 text-sm font-semibold">Tahap: {PHASE_LABELS[phase]}</span>
          </div>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">Mulai</dt>
              <dd className="font-medium">{formatMaintenanceTime(current.start_at)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Perkiraan selesai</dt>
              <dd className="font-medium">{formatMaintenanceTime(current.estimated_end_at)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Persiapan</dt>
              <dd className="font-medium">
                {current.prep_minutes} menit, mulai {formatMaintenanceTime(new Date(prepStartTime(toWindow(current))).toISOString())}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Pesan untuk pengguna</dt>
              <dd className="font-medium">{current.message}</dd>
            </div>
          </dl>
          <div className="flex flex-wrap gap-2">
            {phase === "aktif" ? (
              <button type="button" onClick={() => setPending({ kind: "akhiri", window: current })} className={primaryButton}>Akhiri Maintenance</button>
            ) : (
              <>
                <button type="button" onClick={() => edit(current)} className={secondaryButton}>Ubah Jadwal</button>
                <button type="button" onClick={() => setPending({ kind: "batalkan", window: current })} className="min-h-10 rounded-xl border border-destructive/40 px-4 text-sm font-semibold text-destructive transition-colors hover:bg-destructive/10">
                  Batalkan Maintenance
                </button>
              </>
            )}
          </div>
        </section>
      )}

      {showForm && (
        <section aria-labelledby="form-maintenance" className="space-y-3 rounded-2xl border border-border bg-card p-5">
          <h2 id="form-maintenance" className="font-bold">{editingId ? "Ubah Jadwal Maintenance" : "Jadwalkan Maintenance"}</h2>
          <label className="block text-sm font-medium">
            Lama Persiapan
            <select value={form.prepMinutes} onChange={(event) => update("prepMinutes", Number(event.target.value))} className={fieldClass}>
              {PREP_OPTIONS.map((minutes) => <option key={minutes} value={minutes}>{minutes} menit</option>)}
            </select>
            <span className="mt-1 block text-xs font-normal text-muted-foreground">Selama Persiapan, pengguna melihat hitung mundur dan tidak dapat memulai kuis atau latihan baru.</span>
          </label>
          <div>
            <label className="block text-sm font-medium">
              Waktu mulai (WIB)
              <input type="datetime-local" value={form.startAt} onChange={(event) => update("startAt", event.target.value)} className={fieldClass} />
            </label>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              <span>Paling cepat saat ini ditambah Persiapan {form.prepMinutes} menit.</span>
              <button type="button" onClick={fillEarliest} className="font-semibold text-primary-accent underline-offset-2 hover:underline">Isi waktu paling cepat</button>
            </div>
          </div>
          <label className="block text-sm font-medium">
            Perkiraan selesai (WIB)
            <input type="datetime-local" value={form.estimatedEndAt} onChange={(event) => update("estimatedEndAt", event.target.value)} className={fieldClass} />
            <span className="mt-1 block text-xs font-normal text-muted-foreground">Hanya informasi untuk pengguna. Maintenance berakhir saat Admin mengakhirinya.</span>
          </label>
          <label className="block text-sm font-medium">
            Pesan untuk pengguna
            <textarea rows={3} maxLength={500} value={form.message} onChange={(event) => update("message", event.target.value)} placeholder="Kami sedang memperbaiki fitur blog." className={fieldClass} />
          </label>
          <div className="flex flex-wrap gap-2 pt-1">
            <button type="button" onClick={() => setPending({ kind: "simpan" })} className={primaryButton}>{editingId ? "Simpan Perubahan" : "Jadwalkan Maintenance"}</button>
            {isFormOpen && <button type="button" onClick={closeForm} className={secondaryButton}>Batal</button>}
          </div>
        </section>
      )}

      <section aria-labelledby="riwayat-maintenance" className="space-y-3">
        <h2 id="riwayat-maintenance" className="text-lg font-bold">Riwayat Maintenance</h2>
        {rows.length > 0 ? (
          <AdminList label="maintenance" rows={rows} columns={columns} rowKey={(item) => item.id} />
        ) : (
          <p className="rounded-2xl border border-dashed border-border bg-card px-6 py-10 text-center text-sm text-muted-foreground">Belum ada maintenance.</p>
        )}
      </section>

      {pending && (
        <ReasonDialog
          title={pending.kind === "simpan" ? (editingId ? "Simpan perubahan jadwal?" : "Jadwalkan maintenance?") : pending.kind === "batalkan" ? "Batalkan maintenance?" : "Akhiri maintenance?"}
          description={
            pending.kind === "simpan"
              ? "Pengumuman jadwal terkirim ke semua pengguna. Selama Aktif, hanya Admin yang dapat masuk."
              : pending.kind === "batalkan"
                ? "Pengumuman pembatalan terkirim ke semua pengguna. Catatannya tetap ada di riwayat."
                : "Situs kembali terbuka untuk semua pengguna. Pastikan perbaikan sudah selesai diperiksa."
          }
          confirmLabel={pending.kind === "simpan" ? (editingId ? "Simpan" : "Jadwalkan") : pending.kind === "batalkan" ? "Batalkan maintenance" : "Akhiri maintenance"}
          isDestructive={pending.kind === "batalkan"}
          error={dialogError}
          onConfirm={(reason) => void confirm(reason)}
          onClose={() => {
            setPending(null);
            setDialogError("");
          }}
        />
      )}
    </div>
  );
}
