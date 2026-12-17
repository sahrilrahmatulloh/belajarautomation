// Memeriksa paket teks MeowType (data/typingTexts.ts, PRD FR-04 B "Konten teks"). Gagal (exit 1) bila:
// - id tidak unik, atau mode, bahasa, dan tingkat tidak dikenal;
// - panjang teks (tanpa indentasi di awal baris) di luar ±15% target tingkatnya;
// - ada tab, spasi di akhir baris, baris kosong di awal atau akhir, atau karakter selain ASCII
//   yang bisa diketik;
// - ada kombinasi mode, bahasa, dan tingkat dengan kurang dari 3 paket.
// Jalankan: npm run check:typing-texts (otomatis sebelum npm run build). Tambah --list untuk
// mencetak daftar paket beserta panjangnya.
import { MEOWTYPE_LANGUAGES, MEOWTYPE_LEVELS, MEOWTYPE_MODES, MEOWTYPE_RULES } from "../data/meowtype.ts";
import { TYPING_TEXTS } from "../data/typingTexts.ts";
import { buildLayout } from "../lib/meowtype/scoring.ts";

const MIN_PER_COMBINATION = 3;
const errors = [];
const levels = new Map(MEOWTYPE_LEVELS.map((level) => [level.id, level]));
const languages = new Set(MEOWTYPE_LANGUAGES.map((language) => language.id));
const modes = new Set(MEOWTYPE_MODES.map((mode) => mode.id));
const ids = new Set();
const counts = new Map();

for (const item of TYPING_TEXTS) {
  const where = `Paket ${item.id}`;
  if (ids.has(item.id)) errors.push(`${where}: id dipakai lebih dari sekali.`);
  ids.add(item.id);

  if (!modes.has(item.mode)) errors.push(`${where}: mode "${item.mode}" tidak dikenal.`);
  if (item.mode === "code-sprint" && !languages.has(item.language)) errors.push(`${where}: bahasa "${item.language}" tidak dikenal.`);
  if (item.mode === "locator-rush" && item.language !== null) errors.push(`${where}: Locator Rush tidak memakai bahasa.`);
  const level = levels.get(item.level);
  if (!level) errors.push(`${where}: tingkat "${item.level}" tidak dikenal.`);
  if (!item.topic) errors.push(`${where}: topik kosong.`);
  if (!["draft", "published"].includes(item.status)) errors.push(`${where}: status "${item.status}" tidak dikenal.`);

  const text = item.text;
  if (text.includes("\t")) errors.push(`${where}: memakai tab; indentasi harus spasi.`);
  if (text.includes("\r")) errors.push(`${where}: memakai CR; baris dipisah \\n saja.`);
  if (/[^\x20-\x7e\n]/.test(text)) errors.push(`${where}: memuat karakter yang tidak bisa diketik (hanya ASCII).`);
  text.split("\n").forEach((line, index) => {
    if (/ +$/.test(line)) errors.push(`${where}: spasi di akhir baris ${index + 1}.`);
  });
  if (/^\n|\n$/.test(text) || text.length === 0) errors.push(`${where}: baris kosong di awal atau akhir teks.`);

  const length = buildLayout(text).typeable.length;
  if (level) {
    const min = Math.ceil(level.targetLength * (1 - MEOWTYPE_RULES.lengthTolerance));
    const max = Math.floor(level.targetLength * (1 + MEOWTYPE_RULES.lengthTolerance));
    if (length < min || length > max) errors.push(`${where}: panjang ${length} karakter, harus ${min}–${max} untuk tingkat ${level.label}.`);
  }
  if (process.argv.includes("--list")) console.log(`${item.id.padEnd(24)} ${String(length).padStart(4)}  ${item.topic}`);

  const key = `${item.mode}/${item.language ?? "-"}/${item.level}`;
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

const combinations = [
  ...[...languages].flatMap((language) => [...levels.keys()].map((level) => `code-sprint/${language}/${level}`)),
  ...[...levels.keys()].map((level) => `locator-rush/-/${level}`),
];
for (const key of combinations) {
  const count = counts.get(key) ?? 0;
  if (count < MIN_PER_COMBINATION) errors.push(`Kombinasi ${key}: baru ${count} paket, minimal ${MIN_PER_COMBINATION}.`);
}

if (errors.length > 0) {
  console.error(`Paket teks MeowType tidak valid:\n- ${errors.join("\n- ")}`);
  process.exit(1);
}
console.log(`Semua ${TYPING_TEXTS.length} paket teks MeowType valid (${combinations.length} kombinasi).`);
