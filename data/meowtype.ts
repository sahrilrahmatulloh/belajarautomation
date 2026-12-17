// Konfigurasi MeowType, game mengetik kode (PRD FR-04 B). Satu-satunya tempat angka aturan
// game ditetapkan: dipakai halaman, penilaian di browser dan server, serta dikirim ke fungsi
// database saat mencatat hasil. Nilai awal dapat disesuaikan setelah ada data pemakaian
// (PRD Bagian 12).
//
// File ini tidak mengimpor apa pun agar bisa dibaca langsung oleh script pengecekan Node.

export type MeowTypeMode = "code-sprint" | "locator-rush";
export type MeowTypeLanguage = "javascript" | "typescript" | "python" | "java" | "sql";
export type MeowTypeLevel = "mudah" | "sedang" | "sulit";

export const MEOWTYPE_MODES: readonly { id: MeowTypeMode; label: string }[] = [
  { id: "code-sprint", label: "Code Sprint" },
  { id: "locator-rush", label: "Locator Rush" },
];

// Bahasa hanya untuk Code Sprint.
export const MEOWTYPE_LANGUAGES: readonly { id: MeowTypeLanguage; label: string }[] = [
  { id: "javascript", label: "JavaScript" },
  { id: "typescript", label: "TypeScript" },
  { id: "python", label: "Python" },
  { id: "java", label: "Java" },
  { id: "sql", label: "SQL" },
];

// Panjang teks dihitung tanpa indentasi di awal baris, sama dengan total karakter penilaian.
export const MEOWTYPE_LEVELS: readonly { id: MeowTypeLevel; label: string; targetLength: number; timeLimitSeconds: number }[] = [
  { id: "mudah", label: "Mudah", targetLength: 150, timeLimitSeconds: 90 },
  { id: "sedang", label: "Sedang", targetLength: 300, timeLimitSeconds: 120 },
  { id: "sulit", label: "Sulit", targetLength: 500, timeLimitSeconds: 150 },
];

export const MEOWTYPE_RULES = {
  // Nilai maksimal per permainan.
  maxScore: 10,
  // Panjang paket teks boleh berbeda ±15% dari target tingkatnya.
  lengthTolerance: 0.15,
  // XP: nilai terbaik per hari WIB, maksimal per minggu (Senin–Minggu WIB) dan sepanjang waktu.
  weeklyXpCap: 30,
  lifetimeXpCap: 500,
  // Hasil di atas batas ini tidak diberi XP dan ditandai ke Moderasi (PRD FR-16 D).
  maxWpm: 180,
  // Ketikan berjarak kurang dari minHumanIntervalMs sebanyak maxFastStreak kali berturut-turut
  // dianggap bukan ketikan manusia; sesi ditolak tanpa XP.
  minHumanIntervalMs: 15,
  maxFastStreak: 8,
  // Batas sesi baru per pengguna per menit.
  maxSessionsPerMinute: 6,
  // Toleransi selisih waktu server dan log ketikan (jaringan dan jam perangkat).
  graceSeconds: 3,
  // Waktu tunggu paling lama antara teks diterima dan ketikan pertama.
  preStartMaxSeconds: 300,
} as const;
