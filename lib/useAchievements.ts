"use client";

import { useEffect, useMemo, useState } from "react";

import {
  AchievementDbData,
  AchievementState,
  computeAchievements,
  emptyAchievementStates,
  fromDbData,
  toAchievementStates,
} from "@/lib/achievements";
import { useRealProgress } from "@/lib/realProgress";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

// Achievement akun sungguhan dari fungsi database get_achievement_data (PRD FR-14).
// username kosong = akun yang login (dibaca ulang saat XP atau jumlah lesson berubah);
// username terisi = profil publik pengguna tersebut.
// Mengembalikan null selama dimuat; bila fungsi belum tersedia, semua tampil belum diperoleh.
export function useRealAchievements(enabled: boolean, username?: string): AchievementState[] | null {
  const progress = useRealProgress();
  const version = username ? "" : `${progress?.totalXp ?? ""}:${progress?.lessonsCompleted ?? ""}:${progress?.challengesCompleted ?? ""}`;
  const key = `${username ?? ""}|${version}`;
  const [loaded, setLoaded] = useState<{ key: string; data: AchievementDbData | null } | null>(null);
  const [now] = useState(() => Date.now());

  useEffect(() => {
    const client = getSupabaseBrowserClient();
    if (!enabled || !client) return;
    let active = true;
    void client.rpc("get_achievement_data", username ? { candidate: username } : {}).then(({ data, error }) => {
      if (active) setLoaded({ key, data: error ? null : (data as AchievementDbData | null) });
    });
    return () => {
      active = false;
    };
  }, [enabled, key, username]);

  // Selama dimuat ulang, hasil sebelumnya untuk pengguna yang sama tetap dipakai.
  const current = loaded && loaded.key.split("|")[0] === (username ?? "") ? loaded : null;
  return useMemo(() => {
    if (!enabled || !current) return null;
    if (!current.data) return emptyAchievementStates();
    return toAchievementStates(computeAchievements(fromDbData(current.data)), now);
  }, [enabled, current, now]);
}
