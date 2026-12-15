"use client";

import { useEffect } from "react";

import { readLocalChallengeDrafts, removeLocalChallengeDrafts } from "@/lib/challengeDrafts";
import { setChallengeAccount } from "@/lib/challengeSessionState";
import { readLocalChallengeTimers, removeLocalChallengeTimers } from "@/lib/challengeTimer";
import { useSession } from "@/lib/session";

const LOCAL = {
  read: (key: string) => ({ drafts: readLocalChallengeDrafts(key), timers: readLocalChallengeTimers(key) }),
  remove: (key: string) => {
    removeLocalChallengeDrafts(key);
    removeLocalChallengeTimers(key);
  },
};

// Memuat draf jawaban dan waktu latihan akun sungguhan dari database (PRD 7.5). Draf di browser
// ikut dipindahkan, lalu database yang dipakai di semua perangkat.
export default function ChallengeStateSync() {
  const session = useSession();
  const userId = session?.source === "supabase" ? (session.userId ?? null) : null;
  const key = userId ? (session?.email ?? null) : null;

  useEffect(() => {
    void setChallengeAccount(userId && key ? { userId, key } : null, LOCAL);
  }, [userId, key]);

  return null;
}
