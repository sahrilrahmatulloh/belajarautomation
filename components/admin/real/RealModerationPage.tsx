"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CircleSlash, Eye, EyeOff, LucideIcon, SlidersHorizontal } from "lucide-react";

import ConfirmDialog from "@/components/common/ConfirmDialog";
import {
  AdminModerationData,
  AdminModerationFlag,
  adminApi,
  MODERATION_REASON_LABEL,
  moderationDetail,
  ModerationReason,
  ModerationStatus,
} from "@/lib/adminApi";
import { formatNumber } from "@/lib/format";
import { notify } from "@/lib/notify";
import { useCatalogFilters } from "@/lib/useUrlFilters";

import AdminList, { AdminColumn } from "../AdminList";
import ReasonDialog from "../ReasonDialog";

const FILTER_KEYS = ["status", "alasan"] as const;
const selectClass = "h-11 w-full rounded-lg border border-input bg-background px-3 text-sm font-medium dark:bg-card";
const fieldClass = "mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-normal dark:bg-card";

const STATUS_LABELS: Record<ModerationStatus, string> = { terbuka: "Perlu ditinjau", diabaikan: "Diabaikan", ditangani: "Ditangani" };

function formatDay(day: string) {
  return new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
}

// Tombol aksi berteks agar aksi sensitif tidak salah klik; nama aksesibel menyebut akunnya.
function ModerationButton({ label, icon: Icon, isDestructive = false, onClick, children }: { label: string; icon: LucideIcon; isDestructive?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={`inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
        isDestructive ? "border-destructive/40 text-destructive hover:bg-destructive/10" : "border-border hover:bg-accent"
      }`}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {children}
    </button>
  );
}

type Pending = { kind: "abaikan" | "koreksi" | "sembunyikan" | "tampilkan"; flag: AdminModerationFlag } | null;

// Moderasi untuk akun sungguhan (PRD FR-16 D): penandaan otomatis dari database, tindakan Admin
// dengan sesi aal2. Koreksi XP dicatat sebagai transaksi koreksi; semua tindakan tercatat di log.
export default function RealModerationPage() {
  const { values, setFilters } = useCatalogFilters(FILTER_KEYS);
  const [data, setData] = useState<AdminModerationData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [pending, setPending] = useState<Pending>(null);
  const [error, setError] = useState("");
  const [amount, setAmount] = useState("");

  useEffect(() => {
    let active = true;
    (async () => {
      const result = await adminApi.moderation();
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
  if (!data) return <p className="py-10 text-center text-sm text-muted-foreground">Memuat moderasi...</p>;

  const { thresholds, flags } = data;
  const filtered = flags.filter((flag) => (!values.status || flag.status === values.status) && (!values.alasan || flag.reason === values.alasan));
  const nameOf = (flag: AdminModerationFlag) => flag.user_name ?? "Akun dihapus";

  const open = (kind: NonNullable<Pending>["kind"], flag: AdminModerationFlag) => {
    setError("");
    setAmount("");
    setPending({ kind, flag });
  };

  const finish = (result: { ok: true } | { ok: false; message: string }, message: string) => {
    if (!result.ok) return setError(result.message);
    notify.success(message);
    setPending(null);
    setVersion((value) => value + 1);
  };

  const ignore = async () => {
    if (pending) finish(await adminApi.ignoreFlag(pending.flag.id), "Penandaan diabaikan.");
  };

  const correct = async (reason: string) => {
    if (!pending) return;
    const value = Number(amount);
    if (!Number.isInteger(value) || value === 0 || Math.abs(value) > 100_000) return setError("Jumlah XP harus berupa angka selain 0, maksimal 100.000.");
    const result = await adminApi.correctFlagXp(pending.flag.id, value, reason);
    finish(result, result.ok ? `XP dikoreksi. Total sekarang ${formatNumber(result.data)} XP.` : "");
  };

  const setVisibility = async (reason: string) => {
    if (!pending) return;
    const hide = pending.kind === "sembunyikan";
    finish(
      await adminApi.setLeaderboardHidden(pending.flag.user_id, hide, reason, pending.flag.id),
      hide ? "Akun disembunyikan dari leaderboard." : "Akun tampil kembali di leaderboard."
    );
  };

  const columns: AdminColumn<AdminModerationFlag>[] = [
    {
      header: "Akun",
      cell: (flag) => (
        <Link href={`/admin/pengguna/${flag.user_id}`} className="text-primary-accent underline-offset-2 hover:underline">{nameOf(flag)}</Link>
      ),
    },
    { header: "Alasan", cell: (flag) => MODERATION_REASON_LABEL[flag.reason] },
    { header: "Detail", cell: (flag) => moderationDetail(flag.reason, flag.detail, thresholds) },
    { header: "XP", cell: (flag) => formatNumber(flag.total_xp) },
    { header: "Tanggal", cell: (flag) => <span className="whitespace-nowrap">{formatDay(flag.flag_day)}</span> },
    { header: "Status", cell: (flag) => STATUS_LABELS[flag.status] + (flag.hidden_from_leaderboard ? " · Disembunyikan" : "") },
    {
      header: "Aksi",
      cell: (flag) => {
        const name = nameOf(flag);
        return (
          <span className="flex flex-wrap items-center gap-1.5">
            {flag.status === "terbuka" && (
              <ModerationButton label={`Abaikan ${name}`} icon={CircleSlash} onClick={() => open("abaikan", flag)}>
                Abaikan
              </ModerationButton>
            )}
            <ModerationButton label={`Koreksi XP ${name}`} icon={SlidersHorizontal} onClick={() => open("koreksi", flag)}>
              Koreksi XP
            </ModerationButton>
            {flag.hidden_from_leaderboard ? (
              <ModerationButton label={`Tampilkan kembali ${name}`} icon={Eye} onClick={() => open("tampilkan", flag)}>
                Tampilkan kembali
              </ModerationButton>
            ) : (
              <ModerationButton label={`Sembunyikan dari leaderboard: ${name}`} icon={EyeOff} isDestructive onClick={() => open("sembunyikan", flag)}>
                Sembunyikan
              </ModerationButton>
            )}
          </span>
        );
      },
    },
  ];

  const pendingName = pending ? nameOf(pending.flag) : "";

  return (
    <div className="mx-auto w-full max-w-7xl space-y-5">
      <header>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Moderasi</h1>
        <p className="mt-1 text-muted-foreground">Akun yang ditandai otomatis karena pola XP tidak wajar.</p>
      </header>

      <p role="note" className="rounded-lg border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
        Ditandai bila mendapat lebih dari {formatNumber(thresholds.daily_xp)} XP dalam satu hari (WIB), atau {thresholds.fast_lessons} lesson berturut-turut selesai dengan jarak kurang dari {thresholds.lesson_gap_seconds} detik.
      </p>

      <div className="grid gap-3 sm:grid-cols-2">
        <select aria-label="Filter status" value={values.status} onChange={(event) => setFilters({ status: event.target.value })} className={selectClass}>
          <option value="">Semua status</option>
          {(Object.keys(STATUS_LABELS) as ModerationStatus[]).map((status) => <option key={status} value={status}>{STATUS_LABELS[status]}</option>)}
        </select>
        <select aria-label="Filter alasan" value={values.alasan} onChange={(event) => setFilters({ alasan: event.target.value })} className={selectClass}>
          <option value="">Semua alasan</option>
          {(Object.keys(MODERATION_REASON_LABEL) as ModerationReason[]).map((reason) => <option key={reason} value={reason}>{MODERATION_REASON_LABEL[reason]}</option>)}
        </select>
      </div>

      {filtered.length > 0 ? (
        <AdminList label="akun ditandai" rows={filtered} columns={columns} rowKey={(flag) => String(flag.id)} />
      ) : (
        <p className="rounded-2xl border border-dashed border-border bg-card px-6 py-10 text-center text-sm text-muted-foreground">
          {flags.length === 0 ? "Belum ada akun yang ditandai." : "Tidak ada akun yang cocok."}
        </p>
      )}

      {pending?.kind === "abaikan" && (
        <ConfirmDialog
          title="Abaikan penandaan ini?"
          description={`Penandaan ${pendingName} ditutup tanpa tindakan, dan tetap tercatat di riwayat.`}
          confirmLabel="Abaikan"
          error={error}
          onConfirm={() => void ignore()}
          onClose={() => setPending(null)}
        />
      )}
      {pending?.kind === "koreksi" && (
        <ReasonDialog
          title={`Koreksi XP ${pendingName}`}
          description={`Total sekarang ${formatNumber(pending.flag.total_xp)} XP. Koreksi dicatat sebagai transaksi baru; riwayat XP tidak diubah.`}
          confirmLabel="Simpan koreksi"
          error={error}
          onConfirm={(reason) => void correct(reason)}
          onClose={() => setPending(null)}
        >
          <label className="mt-3 block text-sm font-medium">
            Jumlah XP
            <input type="number" inputMode="numeric" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="-500" className={fieldClass} />
            <span className="mt-1 block text-xs font-normal text-muted-foreground">Negatif mengurangi, positif menambah. Maksimal 100.000.</span>
          </label>
        </ReasonDialog>
      )}
      {(pending?.kind === "sembunyikan" || pending?.kind === "tampilkan") && (
        <ReasonDialog
          title={pending.kind === "sembunyikan" ? "Sembunyikan dari leaderboard?" : "Tampilkan kembali di leaderboard?"}
          description={pending.kind === "sembunyikan" ? `${pendingName} tidak tampil dan tidak dihitung di leaderboard. XP-nya tidak berubah.` : `${pendingName} tampil kembali di leaderboard.`}
          confirmLabel={pending.kind === "sembunyikan" ? "Sembunyikan" : "Tampilkan kembali"}
          error={error}
          onConfirm={(reason) => void setVisibility(reason)}
          onClose={() => setPending(null)}
        />
      )}
    </div>
  );
}
