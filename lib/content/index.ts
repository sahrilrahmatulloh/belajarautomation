"use client";

import { useEffect, useEffectEvent, useState } from "react";

import { isDev } from "@/lib/env";
import { ProductKind } from "@/types/Commerce";
import { ContentUser } from "@/types/ContentWorkflow";
import { MembershipTier } from "@/types/Membership";

import { getSessionSnapshot, useSession } from "@/lib/session";

import { createDummyRepository } from "./dummyRepository";
import { ContentRepository, ContentRuleError } from "./repository";
import { createSupabaseRepository } from "./supabaseRepository";

// Satu-satunya tempat yang memilih implementasi (Panduan Backend Konten B5): akun sungguhan
// (sesi Supabase) memakai database untuk alur konten, akun demo DEV tetap memakai data dummy.
let dummyRepository: ContentRepository | null = null;
let supabaseRepository: ContentRepository | null = null;

function getDummyRepository() {
  if (!dummyRepository) {
    dummyRepository = createDummyRepository();
    // Pintu untuk test e2e menjalankan aksi peran lain tanpa berganti akun. Hanya di DEV.
    if (isDev && typeof window !== "undefined") Object.assign(window, { __contentRepository: dummyRepository });
  }
  return dummyRepository;
}

export function getContentRepository() {
  const session = getSessionSnapshot();
  if (session?.source !== "supabase") return getDummyRepository();
  supabaseRepository ??= createSupabaseRepository(getDummyRepository());
  // Bagian yang masih dummy memeriksa pelaku dari daftar pengguna dummy; akun sungguhan dikenalkan
  // dengan nama dan peran dari sesi. Hak Admin tetap dijaga halaman Admin (aal2).
  if (session.userId) {
    const at = new Date().toISOString();
    supabaseRepository.registerSessionAccount({
      id: session.userId,
      name: session.name,
      username: session.username ?? "",
      email: session.email,
      roles: session.roles,
      status: "aktif",
      membership: session.membership ?? "basic",
      joinedAt: at,
      lastActiveAt: at,
      xp: 0,
      coursesStudied: 0,
      hiddenFromLeaderboard: false,
    });
  }
  return supabaseRepository;
}

// Membaca data dari repository dan memuat ulang saat data berubah. `key` menentukan kapan
// kueri berganti, mis. saat id konten berubah. Sumber sesi ikut menjadi kunci, agar data
// dimuat ulang saat berganti antara akun demo dan akun sungguhan.
export function useContentData<T>(queryKey: string, load: (repository: ContentRepository) => Promise<T>) {
  const source = useSession()?.source ?? "tamu";
  const key = `${source}:${queryKey}`;
  const [result, setResult] = useState<{ key: string; data: T } | null>(null);

  const loadLatest = useEffectEvent(() => load(getContentRepository()));

  useEffect(() => {
    let active = true;
    const refresh = () => {
      void loadLatest().then((data) => {
        if (active) setResult({ key, data });
      });
    };
    refresh();
    const unsubscribe = getContentRepository().subscribe(refresh);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [key]);

  return result?.key === key ? result.data : undefined;
}

// Akun demo yang mewakili "pengguna saat ini" di leaderboard dan profil.
export const DEMO_LEARNER_ID = "user-sobat";

const NO_USERS: ContentUser[] = [];

// Akun nonaktif, untuk menyembunyikannya dari leaderboard dan profil publik (PRD FR-16 C).
export function useInactiveUsers() {
  const users = useContentData("akun-nonaktif", async (current) => (await current.listUsers()).filter((user) => user.status === "nonaktif"));
  return users ?? NO_USERS;
}

// Katalog publik dan hak akses pengguna yang sedang masuk. Hanya produk Terbit yang tampil (PRD FR-16 F).
export function useProductCatalog(kind: ProductKind, userId: string | undefined) {
  return useContentData(`katalog-${kind}-${userId}`, async (current) => {
    const [products, entitlements] = await Promise.all([current.listProducts(), current.listEntitlements()]);
    return {
      products: products.filter((product) => product.kind === kind && product.status === "terbit"),
      ownedIds: new Set(entitlements.filter((item) => item.userId === userId && item.active).map((item) => item.itemId)),
    };
  });
}

// Membership pengguna yang sedang masuk, mengikuti hak aksesnya.
export function useAccountMembership(userId: string | undefined, fallback: MembershipTier) {
  const tier = useContentData(`membership-${userId}`, async (current) => (await current.listUsers()).find((user) => user.id === userId)?.membership);
  return tier ?? fallback;
}

const EMPTY_OVERLAY = { excludedIds: [] as string[], xpOverrides: {} as Record<string, number> };

// Perubahan Admin yang memengaruhi leaderboard: akun nonaktif, disembunyikan, dan koreksi XP.
export function useLeaderboardOverlay() {
  const overlay = useContentData("leaderboard", async (current) => {
    const [users, corrections] = await Promise.all([current.listUsers(), current.listXpTransactions()]);
    const corrected = new Set(corrections.map((item) => item.userId));
    return {
      excludedIds: users.filter((user) => user.status === "nonaktif" || user.hiddenFromLeaderboard).map((user) => user.id),
      xpOverrides: Object.fromEntries(users.filter((user) => corrected.has(user.id)).map((user) => [user.id, user.xp])),
    };
  });
  return overlay ?? EMPTY_OVERLAY;
}

export function usePublicProfileUserId(username: string) {
  return useContentData(`profil-${username}`, async (current) => (await current.listUsers()).find((user) => user.username === username)?.id);
}

// Total koreksi XP pengguna yang sedang masuk.
export function useXpCorrection(userId: string | undefined) {
  const total = useContentData(`koreksi-xp-${userId}`, async (current) => (await current.listXpTransactions()).filter((item) => item.userId === userId).reduce((sum, item) => sum + item.amount, 0));
  return total ?? 0;
}

// Menjalankan aksi repository dan mengubah pelanggaran aturan menjadi pesan untuk pengguna.
export async function runContentAction<T>(action: (repository: ContentRepository) => Promise<T>) {
  try {
    return { ok: true as const, data: await action(getContentRepository()) };
  } catch (error) {
    if (error instanceof ContentRuleError) return { ok: false as const, message: error.message };
    throw error;
  }
}
