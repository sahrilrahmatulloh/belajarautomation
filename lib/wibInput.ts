// Isian datetime-local di Panel Admin dibaca dan ditampilkan dalam WIB (PRD FR-16 Prinsip),
// apa pun zona waktu browser Admin.
const WIB_OFFSET_MS = 7 * 3_600_000;

// "YYYY-MM-DDTHH:mm" (WIB) menjadi ISO, atau null bila tidak valid.
export function wibInputToIso(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const time = Date.parse(`${value}:00+07:00`);
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

// Waktu (ms) menjadi nilai isian datetime-local dalam WIB.
export function toWibInput(time: number) {
  return new Date(time + WIB_OFFSET_MS).toISOString().slice(0, 16);
}
