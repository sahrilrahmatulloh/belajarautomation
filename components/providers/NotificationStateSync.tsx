"use client";

import { useEffect } from "react";

import { getLocalNotificationPreferences } from "@/lib/notificationPreferences";
import { getLocalReadIds } from "@/lib/notifications";
import { setNotificationAccount } from "@/lib/notificationState";
import { getLocalRoleMuted } from "@/lib/roleNotificationPreferences";
import { useSession } from "@/lib/session";

// Memuat status dibaca dan preferensi notifikasi akun sungguhan dari database (PRD 4.4). Nilai di
// browser ikut dipindahkan saat pertama kali, lalu database yang dipakai di semua perangkat.
export default function NotificationStateSync() {
  const session = useSession();
  const userId = session?.source === "supabase" ? (session.userId ?? null) : null;

  useEffect(() => {
    void setNotificationAccount(userId, () => {
      const preferences = getLocalNotificationPreferences();
      return { reads: getLocalReadIds(), preferences: { mutedGroups: preferences.mutedGroups, email: preferences.email, roleMuted: getLocalRoleMuted() } };
    });
  }, [userId]);

  return null;
}
