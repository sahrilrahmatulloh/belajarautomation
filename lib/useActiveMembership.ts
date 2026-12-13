"use client";

import { useEffect, useState } from "react";

import { DUMMY_ACCOUNT } from "@/data/dummy/account";
import { useAccountMembership } from "@/lib/content";
import { refreshSupabaseAccount, useSession } from "@/lib/session";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { MembershipTier } from "@/types/Membership";

// Paket yang sedang berlaku beserta masa berlakunya (PRD FR-10, FR-16 E).
export interface ActiveMembership {
  tier: MembershipTier;
  // null: tanpa batas waktu (Lifetime). undefined: belum diketahui, mis. akun demo atau data
  // belum dimuat.
  endsAt?: string | null;
}

interface GrantRow {
  tier: "pro" | "premium";
  starts_at: string;
  ends_at: string | null;
  revoked_at: string | null;
}

// Paket tertinggi dari pemberian yang masih berlaku. Masa berlakunya diambil dari pemberian
// paket itu yang paling lama; satu pemberian tanpa tanggal akhir berarti Lifetime.
export function activeMembershipOf(rows: GrantRow[], now = Date.now()): ActiveMembership {
  const active = rows.filter((row) => !row.revoked_at && Date.parse(row.starts_at) <= now && (!row.ends_at || Date.parse(row.ends_at) > now));
  const tier: MembershipTier = active.some((row) => row.tier === "premium") ? "premium" : active.length > 0 ? "pro" : "basic";
  if (tier === "basic") return { tier, endsAt: null };
  const ends = active.filter((row) => row.tier === tier).map((row) => row.ends_at);
  if (ends.includes(null)) return { tier, endsAt: null };
  return { tier, endsAt: (ends as string[]).sort().at(-1) };
}

// Akun sungguhan: dibaca ulang dari database setiap kali dipakai, sehingga membership yang baru
// diberikan Admin langsung terlihat tanpa keluar-masuk. Data akun di sesi juga dimuat ulang agar
// bagian lain (mis. avatar berbayar) ikut menyesuaikan. Akun demo memakai data dummy.
export function useActiveMembership(): ActiveMembership {
  const session = useSession();
  const isSupabase = session?.source === "supabase";
  const userId = session?.userId;
  const demoTier = useAccountMembership(userId, DUMMY_ACCOUNT.membership);
  const [loaded, setLoaded] = useState<{ userId: string; membership: ActiveMembership } | null>(null);

  useEffect(() => {
    const client = getSupabaseBrowserClient();
    if (!isSupabase || !userId || !client) return;
    let active = true;
    (async () => {
      void refreshSupabaseAccount();
      const { data, error } = await client.from("membership_grants").select("tier, starts_at, ends_at, revoked_at").eq("user_id", userId);
      if (!active || error || !data) return;
      setLoaded({ userId, membership: activeMembershipOf(data as GrantRow[]) });
    })();
    return () => {
      active = false;
    };
  }, [isSupabase, userId]);

  if (!isSupabase) return { tier: demoTier };
  if (loaded && loaded.userId === userId) return loaded.membership;
  return { tier: session?.membership ?? "basic" };
}
