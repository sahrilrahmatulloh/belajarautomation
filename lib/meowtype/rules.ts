// Aturan XP MeowType (PRD FR-04 B "XP game", FR-05), murni tanpa I/O. Server mencatat XP lewat
// fungsi database finish_typing_session dengan aturan yang sama; fungsi di sini dipakai akun demo
// (riwayat di browser) dan untuk menyusun teks status XP di layar hasil.
//
// - Nilai terbaik setiap hari WIB menjadi XP hari itu, diberikan sebesar selisih saat rekor harian naik.
// - Maksimal 30 XP per minggu (Senin–Minggu WIB) dan 500 XP sepanjang waktu; selisih yang melewati
//   sisa kuota dipotong.

import type { MEOWTYPE_RULES, MeowTypeLanguage, MeowTypeLevel, MeowTypeMode } from "../../data/meowtype";

type XpCaps = Pick<typeof MEOWTYPE_RULES, "weeklyXpCap" | "lifetimeXpCap">;

const DAY_MS = 86_400_000;
const WIB_OFFSET_MS = 7 * 3_600_000;

// Nomor hari WIB sejak epoch.
export function wibDay(time: number) {
  return Math.floor((time + WIB_OFFSET_MS) / DAY_MS);
}

// Nomor hari WIB untuk Senin di minggu yang sama. 1 Januari 1970 jatuh pada hari Kamis.
export function wibWeekStart(time: number) {
  const day = wibDay(time);
  return day - ((day + 3) % 7);
}

export interface XpLedger {
  // Nilai terbaik hari ini sebelum permainan ini (0 bila belum ada).
  dayBest: number;
  // XP MeowType minggu ini dan sepanjang waktu sebelum permainan ini.
  weekXp: number;
  lifetimeXp: number;
}

export function xpGain(score: number, ledger: XpLedger, caps: XpCaps) {
  const room = Math.max(0, Math.min(caps.weeklyXpCap - ledger.weekXp, caps.lifetimeXpCap - ledger.lifetimeXp));
  const awarded = Math.min(Math.max(0, score - ledger.dayBest), room);
  return { awarded, dayBest: Math.max(ledger.dayBest, score) };
}

export type XpStatus = "bertambah" | "tetap" | "kuota-penuh" | "batas-tercapai" | "tidak-wajar";

export interface XpResult {
  status: XpStatus;
  awarded: number;
  dayBestBefore: number;
  dayBest: number;
  // XP MeowType sesudah permainan ini.
  weekXp: number;
  lifetimeXp: number;
}

export function xpStatusOf(awarded: number, weekXp: number, lifetimeXp: number, caps: XpCaps, rejected = false): XpStatus {
  if (rejected) return "tidak-wajar";
  if (awarded > 0) return "bertambah";
  if (lifetimeXp >= caps.lifetimeXpCap) return "batas-tercapai";
  if (weekXp >= caps.weeklyXpCap) return "kuota-penuh";
  return "tetap";
}

// Teks status XP di layar hasil, persis seperti PRD FR-04 B "Layar hasil".
export function xpStatusMessage(result: XpResult, caps: XpCaps) {
  switch (result.status) {
    case "bertambah": {
      const remaining = Math.max(0, Math.min(caps.weeklyXpCap - result.weekXp, caps.lifetimeXpCap - result.lifetimeXp));
      return `+${result.awarded} XP — nilai terbaik hari ini naik dari ${result.dayBestBefore} ke ${result.dayBest}. Sisa kuota minggu ini ${remaining} XP.`;
    }
    case "tetap":
      return `Belum menambah XP — nilai terbaik hari ini masih ${result.dayBest}.`;
    case "kuota-penuh":
      return `Kuota XP minggu ini sudah penuh (${caps.weeklyXpCap}/${caps.weeklyXpCap}). Kamu tetap bisa main untuk rekor pribadi.`;
    case "batas-tercapai":
      return `Batas XP MeowType sudah tercapai (${caps.lifetimeXpCap}/${caps.lifetimeXpCap}). Kamu tetap bisa main untuk rekor pribadi.`;
    case "tidak-wajar":
      return "Hasil ini tidak dapat diberi XP.";
  }
}

export interface PersonalRecord {
  score: number;
  wpm: number;
  accuracy: number;
}

// Rekor pribadi per mode, bahasa, dan tingkat: nilai terbaik, lalu WPM, lalu akurasi.
export function beatsRecord(result: PersonalRecord, record: PersonalRecord | null | undefined) {
  if (!record) return true;
  if (result.score !== record.score) return result.score > record.score;
  if (result.wpm !== record.wpm) return result.wpm > record.wpm;
  return result.accuracy > record.accuracy;
}

// Riwayat permainan yang disimpan di browser untuk akun demo (lib/meowtype/client.ts). Aturan XP-nya
// sama dengan fungsi database, tetapi XP demo tidak masuk total XP demo.
export interface PlayedGame extends PersonalRecord {
  finishedAt: number;
  mode: MeowTypeMode;
  language: MeowTypeLanguage | null;
  level: MeowTypeLevel;
  xp: number;
  rejected: boolean;
}

// Ledger XP pada waktu now dari permainan yang tidak ditolak.
export function ledgerOf(games: PlayedGame[], now: number): XpLedger {
  const today = wibDay(now);
  const week = wibWeekStart(now);
  const counted = games.filter((game) => !game.rejected);
  return {
    dayBest: Math.max(0, ...counted.filter((game) => wibDay(game.finishedAt) === today).map((game) => game.score)),
    weekXp: counted.filter((game) => wibDay(game.finishedAt) >= week).reduce((sum, game) => sum + game.xp, 0),
    lifetimeXp: counted.reduce((sum, game) => sum + game.xp, 0),
  };
}

// Hasil XP satu permainan terhadap riwayat sebelumnya; hasil yang ditolak tidak diberi XP.
export function playGame(games: PlayedGame[], game: Omit<PlayedGame, "xp">, caps: XpCaps): { game: PlayedGame; xp: XpResult } {
  const ledger = ledgerOf(games, game.finishedAt);
  const gain = game.rejected ? { awarded: 0, dayBest: ledger.dayBest } : xpGain(game.score, ledger, caps);
  const weekXp = ledger.weekXp + gain.awarded;
  const lifetimeXp = ledger.lifetimeXp + gain.awarded;
  return {
    game: { ...game, xp: gain.awarded },
    xp: {
      status: xpStatusOf(gain.awarded, weekXp, lifetimeXp, caps, game.rejected),
      awarded: gain.awarded,
      dayBestBefore: ledger.dayBest,
      dayBest: gain.dayBest,
      weekXp,
      lifetimeXp,
    },
  };
}

// Rekor terbaik per mode, bahasa, dan tingkat dari permainan yang tidak ditolak.
export function recordsOf(games: PlayedGame[]) {
  const best = new Map<string, PlayedGame>();
  for (const game of games) {
    if (game.rejected) continue;
    const key = `${game.mode}/${game.language ?? "-"}/${game.level}`;
    if (beatsRecord(game, best.get(key))) best.set(key, game);
  }
  return [...best.values()].map(({ mode, language, level, score, wpm, accuracy }) => ({ mode, language, level, score, wpm, accuracy }));
}
