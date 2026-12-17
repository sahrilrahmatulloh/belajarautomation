"use client";

import { useEffect, useMemo, useState } from "react";

import { CHALLENGES } from "@/data/challenges";
import { COURSES } from "@/data/courses";
import { getChallenges, getCourses } from "@/lib/catalog";
import { RANKS } from "@/data/ranks";
import { AchievementDbData, computeAchievements, fromDbData } from "@/lib/achievements";
import { useRealProgress } from "@/lib/realProgress";
import { useSession } from "@/lib/session";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { challengeHref, latihanHref } from "@/lib/challengeHref";
import { Notification } from "@/types/Notification";

// Notifikasi akun sungguhan yang dibuat dari aktivitas di database (PRD 4.4), bukan data dummy:
// - Progres belajar: course selesai, lulus latihan pertama kali, dan naik rank, dari xp_transactions.
// - Transaksi: membership aktif, dicabut, atau berakhir, dari membership_grants.
// - Progres belajar: achievement diperoleh, dihitung dari get_achievement_data (PRD FR-14).
// - Akun dan sistem: selamat datang, peran baru, dan koreksi XP oleh Admin.
// - Pengumuman Admin yang sudah terkirim dan sesuai target, dari my_announcements (PRD FR-16 H).
// Semua tabel dibaca lewat RLS (hanya baris milik sendiri), jadi notifikasi sama di setiap
// perangkat. Status dibaca masih per browser sampai tabel notifikasi tersedia (Fase 7).
// Notifikasi Konten baru (course dan latihan baru) dibuat untuk semua akun dari data katalog.

export interface XpRow {
  id: number;
  source_type: "lesson" | "module" | "course" | "quiz" | "challenge" | "correction" | "meowtype";
  source_id: string;
  xp: number;
  created_at: string;
}

export interface GrantRow {
  id?: number;
  tier: "pro" | "premium";
  starts_at: string;
  ends_at: string | null;
  revoked_at: string | null;
}

export interface AnnouncementRow {
  id: string;
  title: string;
  body: string;
  href: string;
  group: "content" | "system";
  sent_at: string;
}

export interface RoleRow {
  role: string;
  created_at?: string;
}

export interface ActivityData {
  userId: string;
  // Total XP saat ini; kosong bila progres belum termuat (naik rank belum dihitung).
  totalXp: number | null;
  xp: XpRow[];
  grants: GrantRow[];
  roles: RoleRow[];
  joinedAt: string | null;
  // Riwayat untuk achievement; kosong bila fungsi database belum tersedia.
  achievements?: AchievementDbData | null;
  // Pengumuman Admin yang diterima; kosong bila fungsi database belum tersedia.
  announcements?: AnnouncementRow[];
}

const TIER_NAME = { pro: "Pro", premium: "Premium" } as const;
const ROLE_LABEL: Record<string, { name: string; href: string }> = {
  creator: { name: "Creator", href: "/creator" },
  reviewer: { name: "Reviewer", href: "/reviewer" },
  admin: { name: "Admin", href: "/admin" },
};
// Pemberian membership yang dicabut karena diganti pemberian baru tidak dikabarkan sebagai pencabutan.
const REPLACEMENT_WINDOW_MS = 60_000;
// Penyesuaian otomatis saat aturan XP berubah ke per modul (migrasi 20261115090000), bukan aksi Admin.
const XP_RULE_ADJUSTMENT = "aturan-xp-per-modul";

const dateFormatter = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Jakarta" });

function note(input: Omit<Notification, "read">): Notification {
  return { ...input, read: false };
}

function rankIndex(xp: number) {
  let index = 0;
  RANKS.forEach((rank, position) => {
    if (xp >= rank.minXp) index = position;
  });
  return index;
}

function learningNotifications(data: ActivityData): Notification[] {
  const rows = [...data.xp].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id);
  const notifications: Notification[] = [];

  for (const row of rows) {
    if (row.source_type === "course") {
      const title = COURSES.find((course) => course.slug === row.source_id)?.title ?? row.source_id;
      notifications.push(note({ id: `course-selesai-${row.source_id}`, group: "progress", title: "Course selesai", body: `Selamat, kamu menyelesaikan course ${title}.`, href: `/learn/${row.source_id}`, createdAt: row.created_at }));
    }
    // XP latihan hanya diberikan saat lulus pertama kali.
    if (row.source_type === "quiz" || row.source_type === "challenge") {
      const title = CHALLENGES.find((challenge) => challenge.slug === row.source_id)?.title ?? row.source_id;
      notifications.push(note({ id: `lulus-latihan-${row.source_id}`, group: "progress", title: "Lulus latihan", body: `Kamu lulus ${title} untuk pertama kalinya.`, href: latihanHref(row.source_id), createdAt: row.created_at }));
    }
    if (row.source_type === "correction" && row.source_id !== XP_RULE_ADJUSTMENT) {
      const change = row.xp > 0 ? `bertambah ${row.xp} XP` : `berkurang ${Math.abs(row.xp)} XP`;
      notifications.push(note({ id: `koreksi-xp-${row.id}`, group: "system", title: "XP dikoreksi Admin", body: `Total XP kamu ${change} setelah ditinjau Admin.`, href: "/profile", createdAt: row.created_at }));
    }
  }

  // Naik rank: total XP dihitung mundur dari total saat ini, sehingga XP di luar riwayat yang
  // dibaca tetap terhitung. Satu notifikasi per rank, saat rank itu pertama kali dicapai.
  if (data.totalXp !== null) {
    let running = data.totalXp - rows.reduce((sum, row) => sum + row.xp, 0);
    let reached = rankIndex(running);
    for (const row of rows) {
      running += row.xp;
      const index = rankIndex(running);
      for (let next = reached + 1; next <= index; next += 1) {
        const name = RANKS[next].name;
        notifications.push(note({ id: `rank-up-${data.userId}-${name}`, group: "progress", title: `Naik rank ke ${name}`, body: `Selamat, kamu sekarang ${name}. Lihat rank berikutnya dan cara mendapatkan XP.`, href: "/rank", createdAt: row.created_at }));
      }
      reached = Math.max(reached, index);
    }
  }

  return notifications;
}

function membershipNotifications(grants: GrantRow[], now: number): Notification[] {
  const notifications: Notification[] = [];
  for (const grant of grants) {
    const key = grant.id ?? grant.starts_at;
    const tier = TIER_NAME[grant.tier];
    if (Date.parse(grant.starts_at) <= now) {
      const until = grant.ends_at ? ` Berlaku sampai ${dateFormatter.format(new Date(grant.ends_at))}.` : "";
      notifications.push(note({ id: `membership-aktif-${key}`, group: "transaction", title: `Membership ${tier} aktif`, body: `Membership ${tier} aktif. Kamu dapat mengakses materi premium yang termasuk dalam paketmu.${until}`, href: "/membership", createdAt: grant.starts_at }));
    }
    if (grant.revoked_at) {
      const revokedAt = Date.parse(grant.revoked_at);
      const replaced = grants.some((other) => other !== grant && Math.abs(Date.parse(other.starts_at) - revokedAt) <= REPLACEMENT_WINDOW_MS);
      if (!replaced) notifications.push(note({ id: `membership-dicabut-${key}`, group: "transaction", title: `Membership ${tier} dicabut`, body: `Admin mencabut membership ${tier} kamu. Paket yang berlaku sekarang ada di halaman Membership.`, href: "/membership", createdAt: grant.revoked_at }));
    } else if (grant.ends_at && Date.parse(grant.ends_at) <= now) {
      notifications.push(note({ id: `membership-berakhir-${key}`, group: "transaction", title: `Membership ${tier} berakhir`, body: `Masa berlaku membership ${tier} sudah habis. Pilih paket lagi di halaman Membership.`, href: "/membership", createdAt: grant.ends_at }));
    }
  }
  return notifications;
}

function accountNotifications(data: ActivityData): Notification[] {
  const notifications: Notification[] = [];
  if (data.joinedAt) {
    notifications.push(note({ id: "selamat-datang", group: "system", title: "Selamat datang", body: "Selamat datang di belajarautomation.com. Mulai perjalanan QA Automation kamu dari menu Belajar.", href: "/learn", createdAt: data.joinedAt }));
  }
  for (const row of data.roles) {
    const label = ROLE_LABEL[row.role];
    if (!label || !row.created_at) continue;
    notifications.push(note({ id: `peran-baru-${row.role}-${row.created_at}`, group: "system", title: `Peran baru: ${label.name}`, body: `Admin memberimu peran ${label.name}. Buka untuk mulai bekerja di Mode ${label.name}.`, href: label.href, createdAt: row.created_at }));
  }
  return notifications;
}

// Achievement diperoleh: penunjuk ke tab Pencapaian; badge tetap hanya di profil (PRD 4.4, FR-14).
function achievementNotifications(data: ActivityData): Notification[] {
  if (!data.achievements) return [];
  return computeAchievements(fromDbData(data.achievements)).flatMap(({ achievement, earnedAt }) =>
    earnedAt
      ? [note({ id: `achievement-${achievement.id}`, group: "progress", title: "Achievement diperoleh", body: `Kamu memperoleh achievement ${achievement.name}.`, href: "/profile?tab=pencapaian", createdAt: earnedAt })]
      : []
  );
}

// Pengumuman tanpa tautan tujuan dibuka di modal (PRD 4.4).
function announcementNotifications(rows: AnnouncementRow[] = []): Notification[] {
  return rows.map((row) => note({ id: `pengumuman-${row.id}`, group: row.group, title: row.title, body: row.body, href: row.href || undefined, createdAt: row.sent_at }));
}

export function buildActivityNotifications(data: ActivityData, now = Date.now()): Notification[] {
  return [
    ...learningNotifications(data),
    ...achievementNotifications(data),
    ...membershipNotifications(data.grants, now),
    ...accountNotifications(data),
    ...announcementNotifications(data.announcements),
  ];
}

// Course dan latihan baru (grup Konten baru), dari tanggal rilis di data katalog. Untuk semua akun.
export function buildCatalogNotifications(now = Date.now()): Notification[] {
  const released = (date: string | undefined): date is string => Boolean(date) && Date.parse(`${date}T00:00:00+07:00`) <= now;
  const at = (date: string) => new Date(`${date}T00:00:00+07:00`).toISOString();
  const courses = getCourses().flatMap((course) =>
    course.availability === "available" && released(course.releasedAt)
      ? [note({ id: `course-baru-${course.slug}`, group: "content", title: "Course baru tersedia", body: course.title, href: `/learn/${course.slug}`, createdAt: at(course.releasedAt) })]
      : []
  );
  // Latihan yang dinonaktifkan Admin tidak diumumkan (PRD FR-16 G).
  const challenges = getChallenges().flatMap((challenge) =>
    released(challenge.releasedAt)
      ? [note({ id: `latihan-baru-${challenge.slug}`, group: "content", title: "Latihan baru tersedia", body: `${challenge.title} sekarang bisa dicoba di course.`, href: challengeHref(challenge), createdAt: at(challenge.releasedAt) })]
      : []
  );
  return [...courses, ...challenges];
}

// Batas baris riwayat XP yang dibaca, sama dengan Ringkasan profil.
const XP_LIMIT = 500;

// Notifikasi aktivitas akun sungguhan; kosong untuk akun demo dan tamu. Dibaca ulang saat total XP
// berubah dan saat tab kembali dibuka, agar aksi Admin (mis. memberi membership) cepat terlihat.
export function useActivityNotifications(): Notification[] | null {
  const session = useSession();
  const userId = session?.source === "supabase" ? (session.userId ?? null) : null;
  const totalXp = useRealProgress()?.totalXp ?? null;
  const [loaded, setLoaded] = useState<{ key: string; data: ActivityData } | null>(null);
  const [refresh, setRefresh] = useState(0);
  const key = `${userId}:${totalXp}:${refresh}`;

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") setRefresh((value) => value + 1);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  useEffect(() => {
    const client = getSupabaseBrowserClient();
    if (!userId || !client) return;
    let active = true;
    (async () => {
      const [xp, grants, roles, profile, achievements, announcements] = await Promise.all([
        client.from("xp_transactions").select("id, source_type, source_id, xp, created_at").order("created_at", { ascending: false }).limit(XP_LIMIT),
        client.from("membership_grants").select("id, tier, starts_at, ends_at, revoked_at").eq("user_id", userId),
        client.from("user_roles").select("role, created_at").eq("user_id", userId),
        client.from("profiles").select("created_at").eq("id", userId).maybeSingle(),
        client.rpc("get_achievement_data"),
        client.rpc("my_announcements"),
      ]);
      if (!active) return;
      setLoaded({
        key,
        data: {
          userId,
          totalXp,
          xp: (xp.data ?? []) as XpRow[],
          grants: (grants.data ?? []) as GrantRow[],
          roles: (roles.data ?? []) as RoleRow[],
          joinedAt: (profile.data as { created_at?: string } | null)?.created_at ?? null,
          achievements: achievements.error ? null : (achievements.data as AchievementDbData | null),
          announcements: announcements.error ? [] : ((announcements.data ?? []) as AnnouncementRow[]),
        },
      });
    })();
    return () => {
      active = false;
    };
  }, [key, userId, totalXp]);

  // Selama dimuat ulang, hasil sebelumnya tetap dipakai agar daftar tidak berkedip.
  const data = loaded && loaded.data.userId === userId ? loaded.data : null;
  return useMemo(() => (!userId ? [] : data ? buildActivityNotifications(data) : null), [userId, data]);
}
