import Link from "next/link";
import { GraduationCap, Keyboard } from "lucide-react";

import PlaygroundBanner from "./PlaygroundBanner";

// Playground menjadi tempat game mengetik kode (PRD FR-04 B v2.70). Kuis dan challenge sudah pindah
// ke dalam modul course (FR-04 A); game mengetik menyusul.
export default function PlaygroundPage() {
  return (
    <div className="space-y-5">
      <PlaygroundBanner />

      <section className="grid gap-4 md:grid-cols-2">
        <div className="rounded-3xl border border-dashed border-border bg-card p-6">
          <h2 className="flex items-center gap-2 font-semibold">
            <Keyboard className="h-5 w-5 text-primary-accent" aria-hidden="true" />
            Game mengetik kode segera hadir
          </h2>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            Latih kefasihan sintaks dengan mengetik potongan kode QA Automation secepat dan setepat mungkin.
          </p>
        </div>

        <div className="rounded-3xl border border-border bg-card p-6">
          <h2 className="flex items-center gap-2 font-semibold">
            <GraduationCap className="h-5 w-5 text-primary-accent" aria-hidden="true" />
            Kuis dan side quest pindah ke course
          </h2>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            Setiap modul kini diakhiri Kuis Modul, dan side quest Bug Hunt, Test Case Writing, serta Locator
            Challenge ada di modul yang relevan.
          </p>
          <Link
            href="/learn"
            className="mt-4 inline-flex min-h-10 items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary-hover"
          >
            Buka Belajar
          </Link>
        </div>
      </section>
    </div>
  );
}
