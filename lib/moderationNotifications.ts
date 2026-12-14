"use client";

import { useEffect, useMemo, useState } from "react";

import { AdminModerationFlag, adminApi, MODERATION_REASON_LABEL } from "@/lib/adminApi";
import { useSession } from "@/lib/session";
import { Notification } from "@/types/Notification";

// Notifikasi Admin "Akun ditandai Moderasi" untuk akun sungguhan (PRD 4.4, FR-16 D): satu per
// penandaan yang masih terbuka, jadi hilang setelah ditindaklanjuti. Hanya dibaca di Mode Admin;
// bila sesi belum verifikasi dua langkah, database menolak dan daftar kosong.
export function moderationNotifications(flags: AdminModerationFlag[]): Notification[] {
  return flags
    .filter((flag) => flag.status === "terbuka")
    .map((flag) => ({
      id: `peran-admin-moderasi-${flag.id}`,
      group: "role",
      role: "admin",
      kind: "moderasi",
      title: "Akun ditandai Moderasi",
      body: `${flag.user_name ?? "Akun dihapus"}: ${MODERATION_REASON_LABEL[flag.reason]}.`,
      href: "/admin/moderasi?status=terbuka",
      createdAt: flag.created_at,
      read: false,
    }));
}

export function useModerationNotifications(enabled: boolean): Notification[] {
  const session = useSession();
  const userId = enabled && session?.source === "supabase" ? (session.userId ?? null) : null;
  const [loaded, setLoaded] = useState<{ userId: string; flags: AdminModerationFlag[] } | null>(null);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") setRefresh((value) => value + 1);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    (async () => {
      const result = await adminApi.moderation();
      if (active) setLoaded({ userId, flags: result.ok ? result.data.flags : [] });
    })();
    return () => {
      active = false;
    };
  }, [userId, refresh]);

  return useMemo(() => (userId && loaded?.userId === userId ? moderationNotifications(loaded.flags) : []), [userId, loaded]);
}
