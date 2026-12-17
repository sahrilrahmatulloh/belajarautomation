"use client";

import Link from "next/link";
import { Keyboard } from "lucide-react";

import { choiceLabel } from "@/components/meowtype/format";
import { MEOWTYPE_LANGUAGES, MEOWTYPE_LEVELS, MEOWTYPE_MODES, MEOWTYPE_RULES } from "@/data/meowtype";
import { useMeowTypeSummary } from "@/lib/meowtype/client";
import { MeowTypeRecord } from "@/lib/meowtype/types";

// Urutan tampil mengikuti layar pilihan MeowType: mode, bahasa, lalu tingkat.
const order = (record: MeowTypeRecord) =>
  MEOWTYPE_MODES.findIndex((item) => item.id === record.mode) * 100 +
  (MEOWTYPE_LANGUAGES.findIndex((item) => item.id === record.language) + 1) * 10 +
  MEOWTYPE_LEVELS.findIndex((item) => item.id === record.level);

// Rekor pribadi MeowType di tab Pencapaian profil (PRD FR-04 B, FR-13; penempatan diputuskan
// pemilik): nilai terbaik, WPM, dan akurasi per mode, bahasa, dan tingkat.
export default function MeowTypeRecords() {
  const { summary } = useMeowTypeSummary();
  const records = [...(summary?.records ?? [])].sort((a, b) => order(a) - order(b));

  return (
    <section aria-labelledby="rekor-meowtype" className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <h2 id="rekor-meowtype" className="flex items-center gap-2 font-semibold">
        <Keyboard className="h-5 w-5 text-primary-accent" aria-hidden="true" />
        Rekor MeowType
      </h2>
      {!summary ? (
        <p role="status" className="mt-3 text-sm text-muted-foreground">Memuat rekor...</p>
      ) : records.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">
          Belum ada rekor.{" "}
          <Link href="/meowtype" className="font-semibold text-primary-accent hover:underline">
            Main MeowType
          </Link>
        </p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[28rem] text-sm">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th scope="col" className="py-2 pr-4 font-medium">Permainan</th>
                <th scope="col" className="py-2 pr-4 font-medium">Nilai</th>
                <th scope="col" className="py-2 pr-4 font-medium">WPM</th>
                <th scope="col" className="py-2 font-medium">Akurasi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {records.map((record) => (
                <tr key={`${record.mode}-${record.language}-${record.level}`}>
                  <th scope="row" className="py-2 pr-4 text-left font-medium">{choiceLabel(record)}</th>
                  <td className="py-2 pr-4 tabular-nums">
                    {record.score} / {MEOWTYPE_RULES.maxScore}
                  </td>
                  <td className="py-2 pr-4 tabular-nums">{record.wpm}</td>
                  <td className="py-2 tabular-nums">{record.accuracy}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
