"use client";

import { useSyncExternalStore } from "react";

import { AccountPreferences, loadedAccountState, saveAccountPreferences, subscribeAccountNotificationState } from "@/lib/notificationState";

// Pilihan notifikasi per peran di Pengaturan Creator, Reviewer, dan Admin (PRD FR-15, FR-16 L).
// Id pilihan sama dengan `kind` pada notifikasi peran, sehingga notifikasi yang dimatikan tidak
// ditampilkan. Akun sungguhan menyimpannya di database (lib/notificationState.ts); akun demo di
// localStorage browser.

export type SettingsRole = "admin" | "reviewer" | "creator";

export interface RoleNotificationOption {
  id: string;
  label: string;
  detail: string;
}

export const ROLE_NOTIFICATION_OPTIONS: Record<SettingsRole, RoleNotificationOption[]> = {
  admin: [
    { id: "menunggu-review", label: "Konten baru menunggu review", detail: "Creator mengirim konten yang perlu ditugaskan ke Reviewer." },
    { id: "siap-terbit", label: "Konten siap diterbitkan", detail: "Reviewer menyetujui konten dan menunggu diterbitkan." },
    { id: "review-lama", label: "Review menunggu lebih dari 3 hari", detail: "Konten Menunggu Review yang belum diproses." },
    { id: "moderasi", label: "Akun ditandai Moderasi", detail: "Pola XP tidak wajar yang perlu ditinjau." },
    { id: "menunggu-pembayaran", label: "Transaksi menunggu pembayaran", detail: "Transaksi yang belum ada kabar dari payment gateway." },
  ],
  reviewer: [
    { id: "ditugaskan", label: "Konten baru ditugaskan kepadaku", detail: "Konten Menunggu Review yang ditugaskan Admin kepadamu." },
    { id: "kiriman-ulang", label: "Kiriman ulang dari Creator", detail: "Konten yang pernah kamu review dikirim ulang setelah diperbaiki." },
    { id: "belum-ditugaskan", label: "Antrean belum ditugaskan", detail: "Ada konten baru yang bisa diambil untuk review." },
  ],
  creator: [
    { id: "diminta-revisi", label: "Konten diminta revisi", detail: "Reviewer memberi catatan yang perlu kamu perbaiki." },
    { id: "disetujui", label: "Konten disetujui", detail: "Konten lolos review dan menunggu diterbitkan Admin." },
    { id: "diterbitkan", label: "Konten diterbitkan", detail: "Konten sudah tayang di website." },
    { id: "ditarik", label: "Konten ditarik dari website", detail: "Admin menarik konten terbit, beserta alasannya." },
  ],
};

const storageKey = (role: SettingsRole) => `belajarautomation-${role}-notifikasi`;
const EMPTY: Record<string, boolean> = {};

const cache = new Map<SettingsRole, Record<string, boolean>>();
const listeners = new Set<() => void>();

// Hanya pilihan yang dimatikan yang berarti; yang tidak tercatat dianggap aktif.
function readLocal(role: SettingsRole): Record<string, boolean> {
  const cached = cache.get(role);
  if (cached) return cached;
  let value: Record<string, boolean> = {};
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(storageKey(role)) ?? "null");
    if (parsed && typeof parsed === "object") value = parsed as Record<string, boolean>;
  } catch {
    // Penyimpanan tidak tersedia; semua pilihan aktif.
  }
  cache.set(role, value);
  return value;
}

const accountCache = new Map<SettingsRole, Record<string, boolean>>();
let accountSource: AccountPreferences | null = null;

function read(role: SettingsRole): Record<string, boolean> {
  const account = loadedAccountState();
  if (!account) return readLocal(role);
  if (account.preferences !== accountSource) {
    accountSource = account.preferences;
    accountCache.clear();
  }
  const cached = accountCache.get(role);
  if (cached) return cached;
  const value = Object.fromEntries((account.preferences?.roleMuted[role] ?? []).map((id) => [id, false]));
  accountCache.set(role, value);
  return value;
}

// Pilihan peran yang dimatikan di browser, dipindahkan ke database saat akun sungguhan pertama
// kali disinkronkan.
export function getLocalRoleMuted(): Record<string, string[]> {
  return Object.fromEntries(
    (["admin", "reviewer", "creator"] as const)
      .map((role) => [role, Object.entries(readLocal(role)).filter(([, enabled]) => enabled === false).map(([id]) => id)] as const)
      .filter(([, ids]) => ids.length > 0)
  );
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const unsubscribeAccount = subscribeAccountNotificationState(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key?.startsWith("belajarautomation-") && event.key.endsWith("-notifikasi")) {
      cache.clear();
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    unsubscribeAccount();
    window.removeEventListener("storage", onStorage);
  };
}

export function isSettingsRole(role: string): role is SettingsRole {
  return role === "admin" || role === "reviewer" || role === "creator";
}

// Pilihan notifikasi satu peran: id -> aktif. Yang tidak tercatat dianggap aktif.
export function useRoleNotificationPreferences(role: string): Record<string, boolean> {
  return useSyncExternalStore(subscribe, () => (isSettingsRole(role) ? read(role) : EMPTY), () => EMPTY);
}

export function setRoleNotificationEnabled(role: SettingsRole, id: string, enabled: boolean) {
  const handled = saveAccountPreferences(
    (current) => {
      const others = (current.roleMuted[role] ?? []).filter((item) => item !== id);
      return { ...current, roleMuted: { ...current.roleMuted, [role]: enabled ? others : [...others, id] } };
    },
    { mutedGroups: [], email: false, roleMuted: {} }
  );
  if (handled) return;
  const next = { ...readLocal(role), [id]: enabled };
  try {
    window.localStorage.setItem(storageKey(role), JSON.stringify(next));
  } catch {
    // Penyimpanan tidak tersedia; pilihan hanya berlaku sampai halaman dimuat ulang.
  }
  cache.set(role, next);
  listeners.forEach((listener) => listener());
}
