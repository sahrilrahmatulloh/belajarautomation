import { DUMMY_ACCOUNT } from "@/data/dummy/account";
import { DUMMY_PROFILE } from "@/data/dummy/profile";
import { ACTIVE_AVATAR } from "@/data/dummy/appearance";
import { DUMMY_LEADERBOARD_USERS } from "@/data/dummy/leaderboard";
import { getRank, Rank } from "@/data/ranks";

// Leaderboard PRD FR-06: tab Global dan tab rank pengguna, diurutkan dari total XP.
export type LeaderboardTab = "global" | "rank";

export const LEADERBOARD_LIMIT = 50;

export interface LeaderboardRow {
  id: string;
  // Untuk tautan ke profil publik (/u/username).
  username?: string;
  displayName: string;
  avatarId: string;
  position: number;
  totalXp: number;
  rank: Rank;
  isCurrentUser: boolean;
}

export interface Participant {
  id: string;
  username?: string;
  displayName: string;
  avatarId: string;
  totalXp: number;
}

export const CURRENT_USER_ID = "current-user";

// Posisi pengguna dari snapshot server (akun sungguhan), dipakai bila ia di luar daftar 50 teratas
// yang dikirim. total: jumlah peserta lain yang tampil.
export interface ServerPositions {
  global: { position: number; total: number };
  rank: { position: number; total: number };
}

function toRows(participants: Participant[]): LeaderboardRow[] {
  return [...participants]
    .sort((a, b) => b.totalXp - a.totalXp || a.displayName.localeCompare(b.displayName))
    .map((participant, index) => ({
      ...participant,
      position: index + 1,
      rank: getRank(participant.totalXp),
      isCurrentUser: participant.id === CURRENT_USER_ID,
    }));
}

// Pengguna lain yang memilih tidak tampil tidak ikut ditampilkan maupun
// dihitung dalam posisi orang lain. Jika pengguna saat ini memilih tidak tampil,
// barisnya dikeluarkan dari daftar publik, tetapi posisinya sendiri tetap
// dihitung agar ia bisa melihatnya.
export function getLeaderboard(
  tab: LeaderboardTab,
  currentUser: Participant = {
    id: CURRENT_USER_ID,
    username: DUMMY_PROFILE.username,
    displayName: DUMMY_ACCOUNT.name,
    avatarId: ACTIVE_AVATAR.id,
    totalXp: DUMMY_ACCOUNT.xp,
  },
  showCurrentUser = DUMMY_ACCOUNT.showOnLeaderboard,
  // Akun nonaktif atau disembunyikan Admin tidak tampil dan tidak dihitung (PRD FR-16 C dan D).
  excludedIds: readonly string[] = [],
  // XP setelah koreksi Admin, per id pengguna.
  xpOverrides: Readonly<Record<string, number>> = {},
  // Peserta lain. Bawaan data dummy; akun Supabase memakai hasil get_leaderboard.
  pool: readonly (Participant & { showOnLeaderboard: boolean })[] = DUMMY_LEADERBOARD_USERS,
  server: ServerPositions | null = null
) {
  const currentRank = getRank(currentUser.totalXp);
  const inTab = (participant: Participant) =>
    tab === "global" || getRank(participant.totalXp).name === currentRank.name;

  const others = pool.filter((user) => user.showOnLeaderboard && !excludedIds.includes(user.id))
    .map((user) => ({ ...user, totalXp: xpOverrides[user.id] ?? user.totalXp }))
    .filter(inTab);

  const rowsWithUser = toRows([...others, currentUser]);
  let currentUserRow = rowsWithUser.find((row) => row.isCurrentUser)!;
  const publicRows = showCurrentUser ? rowsWithUser : toRows(others);
  let total = publicRows.length;

  // Server hanya mengirim 50 teratas, jadi posisi di luar itu diambil dari snapshot.
  if (server) {
    const fromServer = tab === "global" ? server.global : server.rank;
    if (currentUserRow.position > LEADERBOARD_LIMIT) {
      currentUserRow = { ...currentUserRow, position: Math.max(fromServer.position, LEADERBOARD_LIMIT + 1) };
    }
    total = Math.max(total, fromServer.total + (showCurrentUser ? 1 : 0));
  }

  return {
    top: publicRows.slice(0, LEADERBOARD_LIMIT),
    total,
    currentUser: currentUserRow,
    isCurrentUserInTop: showCurrentUser && currentUserRow.position <= LEADERBOARD_LIMIT,
  };
}

export function getCurrentUserPosition(tab: LeaderboardTab) {
  return getLeaderboard(tab).currentUser.position;
}
