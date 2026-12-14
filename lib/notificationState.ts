"use client";

import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { NotificationGroup } from "@/types/Notification";

// Status dibaca dan preferensi notifikasi akun sungguhan, dari database (PRD 4.4), agar sama di
// semua perangkat. Akun demo dan tamu tetap memakai localStorage (lib/notifications.ts,
// lib/notificationPreferences.ts, lib/roleNotificationPreferences.ts), yang membaca store ini
// selama akun sungguhan aktif.
//
// Akun diisi NotificationStateSync (components/providers) dari sesi. Selama data belum termuat,
// modul pemakai tetap memakai nilai di browser agar tampilan tidak berkedip.

export interface AccountPreferences {
  mutedGroups: NotificationGroup[];
  email: boolean;
  // Id pilihan peran yang dimatikan, per peran.
  roleMuted: Record<string, string[]>;
}

interface AccountState {
  userId: string;
  loaded: boolean;
  reads: string[];
  // null: belum pernah disimpan di database.
  preferences: AccountPreferences | null;
}

// Nilai browser yang dipindahkan ke database saat akun pertama kali disinkronkan.
export interface LocalNotificationState {
  reads: string[];
  preferences: AccountPreferences;
}

const MAX_IDS_PER_CALL = 500;

let state: AccountState | null = null;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

export function subscribeAccountNotificationState(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// Akun sungguhan yang datanya sudah termuat; null untuk akun demo, tamu, atau saat memuat.
export function loadedAccountState(): AccountState | null {
  return state?.loaded ? state : null;
}

function rpc(fn: string, args: Record<string, unknown>) {
  const client = getSupabaseBrowserClient();
  if (!client) return Promise.resolve();
  return client.rpc(fn, args).then(({ error }) => {
    if (error) console.error(`Notifikasi: ${fn} gagal:`, error.message);
  });
}

async function sendReads(ids: string[]) {
  for (let index = 0; index < ids.length; index += MAX_IDS_PER_CALL) {
    await rpc("mark_notifications_read", { p_ids: ids.slice(index, index + MAX_IDS_PER_CALL) });
  }
}

function toRow(preferences: AccountPreferences) {
  return { p_muted_groups: preferences.mutedGroups, p_email: preferences.email, p_role_muted: preferences.roleMuted };
}

// Dipanggil saat sesi berubah. getLocal membaca nilai browser untuk dipindahkan sekali ke database.
export async function setNotificationAccount(userId: string | null, getLocal: () => LocalNotificationState) {
  if (state?.userId === userId) return;
  state = userId ? { userId, loaded: false, reads: [], preferences: null } : null;
  emit();
  const client = getSupabaseBrowserClient();
  if (!userId || !client) return;

  const [reads, preferences] = await Promise.all([
    client.from("notification_reads").select("notification_id"),
    client.from("notification_preferences").select("muted_groups, email, role_muted").maybeSingle(),
  ]);
  if (state?.userId !== userId) return;
  if (reads.error || preferences.error) {
    // Database belum bisa dibaca (mis. migrasi belum terpasang): tetap memakai nilai browser.
    console.error("Notifikasi: status tidak terbaca:", reads.error?.message ?? preferences.error?.message);
    return;
  }

  const savedReads = (reads.data ?? []).map((row) => (row as { notification_id: string }).notification_id);
  const row = preferences.data as { muted_groups: NotificationGroup[]; email: boolean; role_muted: Record<string, string[]> } | null;
  const local = getLocal();

  // Pertama kali di perangkat ini: status dibaca dan preferensi browser ikut disimpan.
  const known = new Set(savedReads);
  const newReads = local.reads.filter((id) => !known.has(id)).slice(0, MAX_IDS_PER_CALL * 2);
  const nextPreferences = row ? { mutedGroups: row.muted_groups, email: row.email, roleMuted: row.role_muted } : local.preferences;

  state = { userId, loaded: true, reads: [...savedReads, ...newReads], preferences: nextPreferences };
  emit();
  if (newReads.length > 0) void sendReads(newReads);
  if (!row && hasChoices(local.preferences)) void rpc("save_notification_preferences", toRow(local.preferences));
}

function hasChoices(preferences: AccountPreferences) {
  return preferences.mutedGroups.length > 0 || preferences.email || Object.values(preferences.roleMuted).some((ids) => ids.length > 0);
}

export function markAccountRead(ids: string[]) {
  if (!state?.loaded) return false;
  const known = new Set(state.reads);
  const added = [...new Set(ids)].filter((id) => !known.has(id));
  if (added.length === 0) return true;
  state = { ...state, reads: [...state.reads, ...added] };
  emit();
  void sendReads(added);
  return true;
}

export function saveAccountPreferences(update: (current: AccountPreferences) => AccountPreferences, fallback: AccountPreferences) {
  if (!state?.loaded) return false;
  const next = update(state.preferences ?? fallback);
  state = { ...state, preferences: next };
  emit();
  void rpc("save_notification_preferences", toRow(next));
  return true;
}
