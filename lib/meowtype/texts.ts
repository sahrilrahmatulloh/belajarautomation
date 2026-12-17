import { MEOWTYPE_LANGUAGES, MEOWTYPE_LEVELS, MeowTypeLanguage, MeowTypeLevel, MeowTypeMode } from "@/data/meowtype";
import { TYPING_TEXTS, TypingText } from "@/data/typingTexts";
import { showsDraftLearning } from "@/lib/env";

// Paket teks yang boleh dimainkan di lingkungan ini: paket draf hanya di DEV dan UAT, sama seperti
// lesson draf (PRD Bagian 13.3).
export function availableTexts() {
  return TYPING_TEXTS.filter((item) => item.status === "published" || showsDraftLearning);
}

export interface MeowTypeChoice {
  mode: MeowTypeMode;
  // Hanya untuk Code Sprint.
  language: MeowTypeLanguage | null;
  level: MeowTypeLevel;
}

// Memvalidasi pilihan dari browser; null bila tidak dikenal.
export function parseChoice(value: unknown): MeowTypeChoice | null {
  if (!value || typeof value !== "object") return null;
  const { mode, language, level } = value as Record<string, unknown>;
  if (!MEOWTYPE_LEVELS.some((item) => item.id === level)) return null;
  if (mode === "locator-rush") return { mode, language: null, level: level as MeowTypeLevel };
  if (mode !== "code-sprint" || !MEOWTYPE_LANGUAGES.some((item) => item.id === language)) return null;
  return { mode, language: language as MeowTypeLanguage, level: level as MeowTypeLevel };
}

export function textsFor(choice: MeowTypeChoice): TypingText[] {
  return availableTexts().filter((item) => item.mode === choice.mode && item.language === choice.language && item.level === choice.level);
}

// Topik dipilih acak oleh sistem dari pilihan pengguna (PRD FR-04 B "Alur dan tampilan").
export function pickText(choice: MeowTypeChoice, random = Math.random): TypingText | null {
  const options = textsFor(choice);
  return options.length > 0 ? options[Math.floor(random() * options.length)] : null;
}

export function findText(id: string) {
  return availableTexts().find((item) => item.id === id) ?? null;
}

export function timeLimitOf(level: MeowTypeLevel) {
  return MEOWTYPE_LEVELS.find((item) => item.id === level)!.timeLimitSeconds;
}
