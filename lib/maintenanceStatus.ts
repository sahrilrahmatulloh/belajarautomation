"use client";

import { useEffect, useSyncExternalStore } from "react";

import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { MaintenanceWindow } from "@/types/Maintenance";

// Status maintenance dari database (fungsi publik maintenance_status, PRD FR-16 K), dibaca
// sekali untuk seluruh halaman lalu dimuat ulang berkala dan saat tab kembali dibuka. Tahap
// dihitung dari waktu di browser (lib/maintenanceRules), jadi hitung mundur tetap berjalan.

interface StatusRow {
  current: { id: string; start_at: string; estimated_end_at: string; prep_minutes: number; message: string } | null;
  last_ended: { id: string; start_at: string; ended_at: string } | null;
}

export interface MaintenanceStatusSnapshot {
  isLoaded: boolean;
  current: MaintenanceWindow | null;
  lastEnded: MaintenanceWindow | null;
}

const REFRESH_MS = 60_000;
const EMPTY: MaintenanceStatusSnapshot = { isLoaded: false, current: null, lastEnded: null };
const UNAVAILABLE: MaintenanceStatusSnapshot = { isLoaded: true, current: null, lastEnded: null };

let snapshot: MaintenanceStatusSnapshot = EMPTY;
const listeners = new Set<() => void>();

function toWindow(row: StatusRow["current"]): MaintenanceWindow | null {
  if (!row) return null;
  return {
    id: row.id,
    startAt: row.start_at,
    estimatedEndAt: row.estimated_end_at,
    prepMinutes: row.prep_minutes,
    message: row.message,
    status: "terjadwal",
    createdBy: "",
    createdAt: row.start_at,
    endedAt: null,
    endedBy: null,
  };
}

function publish(next: MaintenanceStatusSnapshot) {
  snapshot = next;
  listeners.forEach((listener) => listener());
}

// Memuat ulang status, mis. setelah Admin mengubah jadwal.
export async function refreshMaintenanceStatus() {
  const client = getSupabaseBrowserClient();
  if (!client) return publish(UNAVAILABLE);
  const { data, error } = await client.rpc("maintenance_status");
  // Gagal membaca: status terakhir tetap dipakai; server tetap menutup situs bila perlu.
  if (error || !data) return publish({ ...snapshot, isLoaded: true });
  const row = data as StatusRow;
  publish({
    isLoaded: true,
    current: toWindow(row.current),
    lastEnded: row.last_ended
      ? { ...toWindow({ id: row.last_ended.id, start_at: row.last_ended.start_at, estimated_end_at: row.last_ended.ended_at, prep_minutes: 0, message: "" })!, status: "selesai", endedAt: row.last_ended.ended_at }
      : null,
  });
}

// Jadwal yang sedang Aktif saat ini, dibaca ulang dari database bila belum dimuat. Dipakai saat
// login: selama Aktif hanya Admin yang boleh masuk (PRD FR-16 K).
export async function getActiveMaintenanceWindow(): Promise<MaintenanceWindow | null> {
  if (!snapshot.isLoaded) await refreshMaintenanceStatus();
  const current = snapshot.current;
  return current && Date.parse(current.startAt) <= Date.now() ? current : null;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

let started = false;

function start() {
  if (started) return;
  started = true;
  void refreshMaintenanceStatus();
  window.setInterval(() => void refreshMaintenanceStatus(), REFRESH_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void refreshMaintenanceStatus();
  });
}

export function useMaintenanceStatus(): MaintenanceStatusSnapshot {
  useEffect(start, []);
  return useSyncExternalStore(subscribe, () => snapshot, () => EMPTY);
}
