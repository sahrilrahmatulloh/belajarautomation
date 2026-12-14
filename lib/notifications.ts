"use client";

import { useMemo, useState, useSyncExternalStore } from "react";

import { DUMMY_NOTIFICATIONS } from "@/data/dummy/notifications";
import { buildCatalogNotifications, useActivityNotifications } from "@/lib/activityNotifications";
import { useContentData } from "@/lib/content";
import { announcementsToNotifications } from "@/lib/content/announcements";
import { buildRoleNotifications } from "@/lib/content/roleNotifications";
import { isDev } from "@/lib/env";
import { useNotificationPreferences } from "@/lib/notificationPreferences";
import { useRankUpNotifications } from "@/lib/rankUpNotifications";
import { useModerationNotifications } from "@/lib/moderationNotifications";
import { loadedAccountState, markAccountRead, subscribeAccountNotificationState } from "@/lib/notificationState";
import { useRoleNotificationPreferences } from "@/lib/roleNotificationPreferences";
import { useSession } from "@/lib/session";
import { getVisibleNotificationGroups, useViewMode } from "@/lib/viewMode";
import { Notification } from "@/types/Notification";

// Status dibaca: satu sumber untuk lonceng, popover, dan halaman. Akun sungguhan menyimpannya di
// database (lib/notificationState.ts, PRD 4.4); akun demo dan tamu di localStorage browser.
const STORAGE_KEY = "belajarautomation-notifications-read";
const EMPTY: string[] = [];

let cache: string[] | null = null;
const listeners = new Set<() => void>();

function readIds(): string[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

function getLocalSnapshot() {
  if (cache === null) cache = readIds();
  return cache;
}

// Status dibaca di browser, dipindahkan ke database saat akun sungguhan pertama kali disinkronkan.
export function getLocalReadIds(): string[] {
  return getLocalSnapshot();
}

function getSnapshot() {
  return loadedAccountState()?.reads ?? getLocalSnapshot();
}

function write(ids: string[]) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Penyimpanan tidak tersedia (mis. mode privat); status hanya di memori.
  }
  cache = ids;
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

// Notifikasi berusia lebih dari 90 hari tidak ditampilkan (PRD 4.4 Penyimpanan).
const RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

// Notifikasi untuk pengguna saat ini, terbaru lebih dulu (PRD 4.4). Akun sungguhan hanya menerima
// notifikasi dari aktivitas nyata; notifikasi contoh hanya untuk akun demo. Notifikasi khusus role
// hanya tampil untuk role tersebut dan mengikuti pilihan di Pengaturan peran, kelompoknya mengikuti
// mode aktif (PRD FR-15), dan kelompok yang dimatikan di pengaturan tidak ditampilkan.
export function useNotifications() {
  const session = useSession();
  const isReal = session?.source === "supabase";
  const readIdList = useSyncExternalStore(subscribe, getSnapshot, () => EMPTY);
  const { mutedGroups } = useNotificationPreferences();
  const { activeRole, isRoleMode } = useViewMode();
  const rolePreferences = useRoleNotificationPreferences(activeRole);
  // Notifikasi peran dari alur konten: akun sungguhan dari database, akun demo dari data dummy DEV
  // (PRD FR-15).
  const userId = isRoleMode && (isReal || isDev) ? session?.userId : undefined;
  const roleNotifications = useContentData(`notifikasi-${activeRole}-${userId}`, async (repository) => {
    if (!userId) return [];
    try {
      return buildRoleNotifications(activeRole, userId, await repository.listStatusEvents(), await repository.listContents());
    } catch {
      // Mis. sesi Admin belum verifikasi dua langkah: notifikasi peran belum bisa dibaca.
      return [];
    }
  });

  // Akun ditandai Moderasi: dari database, untuk Admin akun sungguhan di Mode Admin.
  const moderation = useModerationNotifications(isReal && isRoleMode && activeRole === "admin");

  // Pengumuman Admin hanya sampai ke pengguna yang sesuai targetnya (PRD FR-16 H). Akun sungguhan
  // menerimanya dari database lewat notifikasi aktivitas; simulasi di browser hanya untuk akun demo.
  const accountId = session?.userId;
  const announcements = useContentData(`pengumuman-${isReal ? "db" : accountId}`, async (repository) => {
    if (isReal) return [];
    const [items, users] = await Promise.all([repository.listAnnouncements(), repository.listUsers()]);
    return announcementsToNotifications(items, users.find((user) => user.id === accountId));
  });

  // Akun sungguhan: aktivitas dari database, termasuk naik rank. Akun demo: naik rank yang dicatat
  // perayaan di browser (PRD FR-05) dan notifikasi contoh.
  const activity = useActivityNotifications();
  const localRankUps = useRankUpNotifications(isReal ? undefined : accountId);
  // Waktu acuan untuk batas 90 hari dan tanggal rilis katalog, dihitung sekali per tampilan.
  const [now] = useState(() => Date.now());

  return useMemo<Notification[]>(() => {
    const readSet = new Set(readIdList);
    // Batas 90 hari berlaku untuk data sungguhan; data contoh akun demo memakai tanggal tetap.
    const isRecent = (item: Notification) => now - Date.parse(item.createdAt) <= RETENTION_MS;
    const own = isReal ? (activity ?? []) : [...DUMMY_NOTIFICATIONS, ...localRankUps];
    const catalog = buildCatalogNotifications(now).filter(isRecent);
    return [...own, ...catalog, ...(roleNotifications ?? []), ...moderation, ...(announcements ?? [])]
      .filter((item) => !isReal || isRecent(item))
      .filter((item) => getVisibleNotificationGroups(isRoleMode).includes(item.group))
      .filter((item) => !mutedGroups.includes(item.group))
      .filter((item) => !item.kind || rolePreferences[item.kind] !== false)
      .map((item) => ({ ...item, read: item.read || readSet.has(item.id) }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [readIdList, isReal, activity, localRankUps, roleNotifications, moderation, announcements, mutedGroups, isRoleMode, rolePreferences, now]);
}

export const notificationActions = {
  markRead(ids: string[]) {
    if (markAccountRead(ids)) return;
    write([...new Set([...getLocalSnapshot(), ...ids])]);
  },
};
