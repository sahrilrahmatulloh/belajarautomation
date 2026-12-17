// Penilaian MeowType (PRD FR-04 B "Penilaian"): satu fungsi murni yang dipakai browser untuk
// statistik langsung dan server untuk menghitung ulang hasil dari log ketikan. Skor kiriman
// browser tidak pernah dipercaya.
//
// Aturan:
// - Ketikan berjalan berurutan. Tombol salah tetap memajukan kursor; Backspace boleh dipakai untuk
//   membetulkan, tetapi yang dinilai adalah ketikan PERTAMA di setiap posisi karakter.
// - Spasi di awal baris (indentasi) diisi otomatis dan tidak dihitung dalam total karakter.
// - Saat waktu habis, karakter yang belum diketik dihitung salah.
// - Nilai = floor(10 × benar ÷ total). WPM = (benar ÷ 5) ÷ menit berjalan.
//   Akurasi = benar ÷ karakter yang sudah diketik. Typo = ketikan pertama yang salah.
//
// File ini hanya memakai `import type` agar bisa diimpor langsung oleh test Node.

import type { MEOWTYPE_RULES } from "../../data/meowtype";

// [tombol, ms sejak permainan dimulai]. Tombol: satu karakter ASCII, "\n" (Enter), atau "Backspace".
export type Keystroke = [key: string, at: number];

export const BACKSPACE = "Backspace";

export interface TypingLayout {
  text: string;
  // Indeks karakter teks yang harus diketik, berurutan. Indentasi di awal baris tidak termasuk.
  typeable: number[];
  // Indeks spasi indentasi yang diisi otomatis.
  indentation: Set<number>;
}

export function buildLayout(text: string): TypingLayout {
  const typeable: number[] = [];
  const indentation = new Set<number>();
  let lineStart = true;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (lineStart && char === " ") {
      indentation.add(index);
      continue;
    }
    lineStart = char === "\n";
    typeable.push(index);
  }
  return { text, typeable, indentation };
}

export interface TypingState {
  // Posisi berikutnya pada daftar typeable.
  cursor: number;
  // Hasil ketikan pertama per posisi: true benar, false salah, undefined belum pernah diketik.
  first: (boolean | undefined)[];
  // Karakter yang sedang tertulis per posisi (setelah Backspace kosong lagi).
  current: (string | undefined)[];
  // Waktu ketikan terakhir yang dihitung (ms), 0 bila belum ada.
  lastAt: number;
  // Semua karakter sudah diketik sebelum waktu habis.
  completed: boolean;
}

// Memutar ulang log ketikan. Ketikan setelah batas waktu atau setelah teks selesai diabaikan.
export function replay(layout: TypingLayout, keystrokes: readonly Keystroke[], timeLimitMs = Infinity): TypingState {
  const total = layout.typeable.length;
  const first: (boolean | undefined)[] = new Array(total).fill(undefined);
  const current: (string | undefined)[] = new Array(total).fill(undefined);
  let cursor = 0;
  let lastAt = 0;
  for (const [key, at] of keystrokes) {
    if (at > timeLimitMs || cursor >= total) break;
    lastAt = at;
    if (key === BACKSPACE) {
      if (cursor > 0) {
        cursor -= 1;
        current[cursor] = undefined;
      }
      continue;
    }
    const expected = layout.text[layout.typeable[cursor]];
    if (first[cursor] === undefined) first[cursor] = key === expected;
    current[cursor] = key;
    cursor += 1;
  }
  return { cursor, first, current, lastAt, completed: total > 0 && cursor >= total };
}

export interface TypingStats {
  total: number;
  // Karakter benar pada ketikan pertama.
  correct: number;
  // Posisi yang sudah pernah diketik.
  typed: number;
  typos: number;
  // Persen, dibulatkan.
  accuracy: number;
  wpm: number;
  score: number;
  elapsedMs: number;
  completed: boolean;
}

export function statsOf(state: TypingState, elapsedMs: number, maxScore = 10): TypingStats {
  const total = state.first.length;
  let correct = 0;
  let typed = 0;
  for (const result of state.first) {
    if (result === undefined) continue;
    typed += 1;
    if (result) correct += 1;
  }
  const minutes = elapsedMs / 60_000;
  return {
    total,
    correct,
    typed,
    typos: typed - correct,
    accuracy: typed > 0 ? Math.round((correct / typed) * 100) : 0,
    wpm: minutes > 0 ? Math.round(correct / 5 / minutes) : 0,
    // Bilangan bulat agar pembulatan ke bawah tidak terpengaruh galat pecahan.
    score: total > 0 ? Math.floor((maxScore * correct) / total) : 0,
    elapsedMs,
    completed: state.completed,
  };
}

// Hasil akhir permainan: selesai saat karakter terakhir diketik, atau waktu habis.
export function scoreTyping(text: string, keystrokes: readonly Keystroke[], timeLimitSeconds: number, maxScore = 10): TypingStats {
  const timeLimitMs = timeLimitSeconds * 1000;
  const state = replay(buildLayout(text), keystrokes, timeLimitMs);
  return statsOf(state, state.completed ? state.lastAt : timeLimitMs, maxScore);
}

export type KeystrokeProblem = "log-tidak-valid" | "ketikan-tidak-wajar";

const isAllowedKey = (key: unknown) =>
  typeof key === "string" && (key === BACKSPACE || key === "\n" || (key.length === 1 && key.charCodeAt(0) >= 32 && key.charCodeAt(0) <= 126));

// Memeriksa bentuk log dan pola waktu ketikan sebelum dinilai (PRD FR-04 B "Anti-curang").
export function checkKeystrokes(
  value: unknown,
  textLength: number,
  rules: Pick<typeof MEOWTYPE_RULES, "minHumanIntervalMs" | "maxFastStreak">
): { keystrokes: Keystroke[]; problem: KeystrokeProblem | null } {
  // Cukup untuk mengetik seluruh teks beberapa kali beserta Backspace-nya.
  const maxLength = textLength * 4 + 200;
  if (!Array.isArray(value) || value.length > maxLength) return { keystrokes: [], problem: "log-tidak-valid" };
  const keystrokes: Keystroke[] = [];
  let previous = 0;
  let fastStreak = 0;
  for (const item of value) {
    if (!Array.isArray(item) || item.length !== 2) return { keystrokes: [], problem: "log-tidak-valid" };
    const [key, at] = item as unknown[];
    if (!isAllowedKey(key) || typeof at !== "number" || !Number.isFinite(at) || at < previous) {
      return { keystrokes: [], problem: "log-tidak-valid" };
    }
    if (keystrokes.length > 0) {
      fastStreak = at - previous < rules.minHumanIntervalMs ? fastStreak + 1 : 0;
      if (fastStreak >= rules.maxFastStreak) return { keystrokes: [], problem: "ketikan-tidak-wajar" };
    }
    previous = at;
    keystrokes.push([key as string, at]);
  }
  return { keystrokes, problem: null };
}
