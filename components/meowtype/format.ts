import { MEOWTYPE_LANGUAGES, MEOWTYPE_LEVELS, MEOWTYPE_MODES, MeowTypeLanguage, MeowTypeLevel, MeowTypeMode } from "@/data/meowtype";

// "1:05" dari milidetik, dibulatkan ke atas agar 0:00 hanya tampil saat waktu benar-benar habis.
export function formatClock(ms: number, roundUp = false) {
  const seconds = Math.max(0, roundUp ? Math.ceil(ms / 1000) : Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

// "Code Sprint · TypeScript · Sedang" atau "Locator Rush · Mudah".
export function choiceLabel(choice: { mode: MeowTypeMode; language: MeowTypeLanguage | null; level: MeowTypeLevel }) {
  const mode = MEOWTYPE_MODES.find((item) => item.id === choice.mode)!.label;
  const language = MEOWTYPE_LANGUAGES.find((item) => item.id === choice.language)?.label;
  const level = MEOWTYPE_LEVELS.find((item) => item.id === choice.level)!.label;
  return [mode, language, level].filter(Boolean).join(" · ");
}
