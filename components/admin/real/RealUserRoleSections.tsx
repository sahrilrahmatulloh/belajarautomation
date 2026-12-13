"use client";

import { useState } from "react";
import { FileSignature, ShieldCheck } from "lucide-react";

import { ROLE_LABELS } from "@/data/navigation";
import { AdminCreatorAgreement, AdminRoleEvent, adminApi, ManagedRole, RoleChange } from "@/lib/adminApi";
import { notify } from "@/lib/notify";

import ReasonDialog from "../ReasonDialog";

// Peran dan kesepakatan Creator untuk akun sungguhan (PRD FR-16 C). Perubahan peran wajib
// beralasan dan tercatat di log Admin; kesepakatan Creator menjadi syarat konten diterbitkan.

const MANAGED_ROLES: ManagedRole[] = ["creator", "reviewer", "admin"];
const cardClass = "rounded-2xl border border-border bg-card p-5";
const fieldClass =
  "h-11 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 dark:bg-input/30";

function formatDate(iso: string, isDateOnly = false) {
  return new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric", ...(isDateOnly ? { timeZone: "UTC" } : {}) });
}

// Tanggal hari ini (zona waktu perangkat) dalam format input tanggal.
function today() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export function RolesSection({
  userId,
  name,
  roles,
  history,
  onSaved,
}: {
  userId: string;
  name: string;
  roles: string[];
  history: AdminRoleEvent[];
  onSaved: () => void;
}) {
  const [pending, setPending] = useState<{ role: ManagedRole; action: RoleChange } | null>(null);
  const [error, setError] = useState("");

  const open = (role: ManagedRole, action: RoleChange) => {
    setError("");
    setPending({ role, action });
  };

  const confirm = async (reason: string) => {
    if (!pending) return;
    const result = await adminApi.setRole(userId, pending.role, pending.action, reason.trim());
    if (!result.ok) return setError(result.message);
    notify.success(`Peran ${ROLE_LABELS[pending.role]} ${pending.action === "tambah" ? "ditambahkan" : "dicabut"}.`);
    setPending(null);
    onSaved();
  };

  return (
    <section aria-labelledby="peran-pengguna" className={cardClass}>
      <h2 id="peran-pengguna" className="flex items-center gap-2 font-semibold">
        <ShieldCheck className="h-4 w-4 text-primary-accent" aria-hidden="true" />
        Peran
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">Semua akun adalah Pelajar. Perubahan berlaku saat pengguna masuk kembali.</p>
      <ul aria-label="Peran pengguna" className="mt-3 divide-y divide-border text-sm">
        {MANAGED_ROLES.map((role) => {
          const owned = roles.includes(role);
          return (
            <li key={role} className="flex flex-wrap items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
              <span className="font-medium">
                {ROLE_LABELS[role]}
                <span className="ml-2 text-xs font-normal text-muted-foreground">{owned ? "Dimiliki" : "Tidak dimiliki"}</span>
              </span>
              <button
                type="button"
                onClick={() => open(role, owned ? "cabut" : "tambah")}
                className={`min-h-11 rounded-xl border px-3 font-medium transition-colors ${owned ? "border-destructive/50 text-destructive hover:bg-destructive/10" : "border-border hover:bg-accent"}`}
              >
                {owned ? "Cabut" : "Tambah"} {ROLE_LABELS[role]}
              </button>
            </li>
          );
        })}
      </ul>

      <h3 className="mt-5 text-sm font-semibold">Riwayat peran</h3>
      {history.length === 0 ? (
        <p className="mt-1 text-sm text-muted-foreground">Belum ada perubahan peran.</p>
      ) : (
        <ul aria-label="Riwayat peran" className="mt-2 divide-y divide-border">
          {history.map((event) => (
            <li key={`${event.created_at}-${event.role}-${event.action}`} className="py-2 text-sm">
              <span className="block font-medium">
                {event.action === "tambah" ? "Tambah" : "Cabut"} {ROLE_LABELS[event.role] ?? event.role}
              </span>
              <span className="block text-muted-foreground">
                {event.reason} · {event.admin_name ?? "Admin"} · {formatDate(event.created_at)}
              </span>
            </li>
          ))}
        </ul>
      )}

      {pending && (
        <ReasonDialog
          title={`${pending.action === "cabut" ? "Cabut" : "Tambah"} peran ${ROLE_LABELS[pending.role]}?`}
          description={
            pending.action === "cabut"
              ? `${name} tidak lagi memiliki peran ${ROLE_LABELS[pending.role]}.`
              : `${name} akan memiliki peran ${ROLE_LABELS[pending.role]}.`
          }
          confirmLabel={pending.action === "cabut" ? "Cabut peran" : "Tambah peran"}
          isDestructive={pending.action === "cabut"}
          error={error}
          onConfirm={(reason) => void confirm(reason)}
          onClose={() => setPending(null)}
        />
      )}
    </section>
  );
}

export function AgreementSection({ userId, agreements, onSaved }: { userId: string; agreements: AdminCreatorAgreement[]; onSaved: () => void }) {
  const [signedOn, setSignedOn] = useState("");
  const [document, setDocument] = useState("");
  const [isPending, setIsPending] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setIsPending(true);
    const result = await adminApi.recordAgreement(userId, signedOn, document.trim());
    setIsPending(false);
    if (!result.ok) return notify.error(result.message);
    notify.success("Kesepakatan Creator tercatat.");
    setSignedOn("");
    setDocument("");
    onSaved();
  };

  return (
    <section aria-labelledby="kesepakatan-creator" className={`${cardClass} lg:col-span-2`}>
      <h2 id="kesepakatan-creator" className="flex items-center gap-2 font-semibold">
        <FileSignature className="h-4 w-4 text-primary-accent" aria-hidden="true" />
        Kesepakatan Creator
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">Konten Creator baru bisa diterbitkan setelah kesepakatan tertulis tercatat.</p>

      {agreements.length === 0 ? (
        <p className="mt-3 text-sm font-medium text-destructive">Belum ada kesepakatan tercatat.</p>
      ) : (
        <ul aria-label="Riwayat kesepakatan" className="mt-3 space-y-2 text-sm">
          {agreements.map((item, index) => (
            <li key={item.id} className="rounded-xl border border-border p-3">
              <p className="font-medium [overflow-wrap:anywhere]">
                {item.document}
                {index === 0 && <span className="ml-2 rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">Berlaku</span>}
              </p>
              <p className="text-muted-foreground">
                Tanggal {formatDate(item.signed_on, true)} · Dicatat {item.recorded_by_name ?? "Admin"}, {formatDate(item.created_at)}
              </p>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={submit} aria-label="Catat kesepakatan" className="mt-4 space-y-3">
        <div className="grid gap-3 sm:grid-cols-[12rem_minmax(0,1fr)]">
          <div className="space-y-1.5">
            <label htmlFor="agreement-date" className="text-sm font-medium">Tanggal kesepakatan</label>
            <input id="agreement-date" type="date" max={today()} value={signedOn} onChange={(event) => setSignedOn(event.target.value)} className={fieldClass} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="agreement-document" className="text-sm font-medium">Tautan atau keterangan dokumen</label>
            <input id="agreement-document" maxLength={500} value={document} onChange={(event) => setDocument(event.target.value)} placeholder="Mis. tautan Google Drive dokumen bertanda tangan" className={fieldClass} />
          </div>
        </div>
        <button
          type="submit"
          disabled={!signedOn || !document.trim() || isPending}
          className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isPending ? "Menyimpan..." : agreements.length > 0 ? "Perbarui kesepakatan" : "Catat kesepakatan"}
        </button>
      </form>
    </section>
  );
}
