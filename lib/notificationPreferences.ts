"use client";

import { useSyncExternalStore } from "react";

import { AccountPreferences, loadedAccountState, saveAccountPreferences, subscribeAccountNotificationState } from "@/lib/notificationState";
import { NotificationGroup } from "@/types/Notification";

// Kelompok yang dapat dimatikan. Transaksi serta Akun dan sistem selalu aktif (PRD 4.4).
export const MUTABLE_GROUPS: NotificationGroup[] = ["progress", "content", "role"];
export const ALWAYS_ON_GROUPS: NotificationGroup[] = ["transaction", "system"];

export interface NotificationPreferences {
  mutedGroups: NotificationGroup[];
  email: boolean;
}

// Akun sungguhan menyimpan preferensi di database (lib/notificationState.ts, PRD 4.4); akun demo
// dan tamu di localStorage browser.
const STORAGE_KEY = "belajarautomation-notification-preferences";
const DEFAULT_PREFERENCES: NotificationPreferences = { mutedGroups: [], email: false };

let cache: NotificationPreferences | null = null;
const listeners = new Set<() => void>();

function readPreferences(): NotificationPreferences {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null");
    if (!parsed) return DEFAULT_PREFERENCES;
    return {
      mutedGroups: Array.isArray(parsed.mutedGroups)
        ? MUTABLE_GROUPS.filter((group) => parsed.mutedGroups.includes(group))
        : [],
      email: parsed.email === true,
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

function getLocalSnapshot() {
  if (cache === null) cache = readPreferences();
  return cache;
}

// Preferensi kelompok dan email di browser, dipindahkan ke database saat akun sungguhan pertama
// kali disinkronkan.
export function getLocalNotificationPreferences(): NotificationPreferences {
  return getLocalSnapshot();
}

let accountSource: AccountPreferences | null = null;
let accountValue: NotificationPreferences = DEFAULT_PREFERENCES;

function getSnapshot() {
  const account = loadedAccountState();
  if (!account) return getLocalSnapshot();
  if (!account.preferences) return DEFAULT_PREFERENCES;
  if (account.preferences !== accountSource) {
    accountSource = account.preferences;
    accountValue = { mutedGroups: MUTABLE_GROUPS.filter((group) => account.preferences?.mutedGroups.includes(group)), email: account.preferences.email };
  }
  return accountValue;
}

function save(update: (current: NotificationPreferences) => NotificationPreferences) {
  const handled = saveAccountPreferences(
    (current) => ({ ...current, ...update({ mutedGroups: current.mutedGroups, email: current.email }) }),
    { mutedGroups: [], email: false, roleMuted: {} }
  );
  if (!handled) write(update(getLocalSnapshot()));
}

function write(preferences: NotificationPreferences) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // Penyimpanan tidak tersedia (mis. mode privat); preferensi hanya di memori.
  }
  cache = preferences;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const unsubscribeAccount = subscribeAccountNotificationState(listener);

  // Sinkron antar tab.
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) {
      cache = null;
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

export function useNotificationPreferences() {
  return useSyncExternalStore(subscribe, getSnapshot, () => DEFAULT_PREFERENCES);
}

export const notificationPreferenceActions = {
  setGroupEnabled(group: NotificationGroup, enabled: boolean) {
    save((current) => {
      const others = current.mutedGroups.filter((item) => item !== group);
      return { ...current, mutedGroups: enabled ? others : [...others, group] };
    });
  },
  setEmail(email: boolean) {
    save((current) => ({ ...current, email }));
  },
};
