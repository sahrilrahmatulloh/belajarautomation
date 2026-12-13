import Image from "next/image";
import { BookOpenCheck, Bug, CheckCircle2, Code2, ExternalLink, KeyRound, MousePointerClick, ShieldAlert, type LucideIcon } from "lucide-react";

import {
  MEOWBANK_ACCOUNTS,
  MEOWBANK_API_DOCS_URL,
  MEOWBANK_FEATURES,
  MEOWBANK_LOGO,
  MEOWBANK_OTP,
  MEOWBANK_PASSWORD,
  MEOWBANK_PRACTICES,
  MEOWBANK_SCENARIOS_URL,
  MEOWBANK_URL,
} from "@/data/meowbank";

// Halaman informasi MeowBank (demo), PRD FR-17. Aksen oranye tua di mode terang dan oranye cerah
// di mode gelap, keduanya dengan kontras teks yang cukup.
const accentText = "text-orange-700 dark:text-orange-400";
const softPanel = "rounded-2xl border border-orange-200 bg-orange-50 p-5 dark:border-orange-400/30 dark:bg-orange-400/10";
const primaryButton =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-orange-700 px-5 text-sm font-semibold text-white transition-colors hover:bg-orange-800 dark:bg-orange-400 dark:text-orange-950 dark:hover:bg-orange-300";
const secondaryButton =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-orange-300 px-5 text-sm font-semibold text-orange-800 transition-colors hover:bg-orange-100 dark:border-orange-400/50 dark:text-orange-300 dark:hover:bg-orange-400/10";

const PRACTICE_ICONS: LucideIcon[] = [BookOpenCheck, MousePointerClick, Code2, Bug];

function ExternalButton({ href, label, isPrimary = false }: { href: string; label: string; isPrimary?: boolean }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={isPrimary ? primaryButton : secondaryButton}>
      {label}
      <ExternalLink className="h-4 w-4" aria-hidden="true" />
      <span className="sr-only">(tab baru)</span>
    </a>
  );
}

export default function MeowBankPage() {
  return (
    <div className="mx-auto w-full max-w-5xl space-y-6">
      <section aria-labelledby="meowbank-title" className="overflow-hidden rounded-2xl border border-orange-200 bg-card shadow-sm dark:border-orange-400/30">
        <div className="grid items-center gap-6 p-5 sm:p-6 md:grid-cols-[minmax(0,1fr)_18rem] lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="min-w-0">
            <p className={`text-sm font-semibold ${accentText}`}>Aplikasi latihan</p>
            <h1 id="meowbank-title" className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">
              MeowBank <span className={accentText}>(demo)</span>
            </h1>
            <p className="mt-3 leading-7 text-muted-foreground">
              Bank digital tiruan untuk berlatih software testing: test manual, automation UI, dan API testing di aplikasi yang
              alurnya mirip aplikasi bank sungguhan.
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <ExternalButton href={MEOWBANK_URL} label="Buka MeowBank" isPrimary />
              <ExternalButton href={MEOWBANK_API_DOCS_URL} label="Dokumentasi API" />
            </div>
          </div>
          {/* Logo berlatar gelap, jadi selalu tampil di panel gelap pada kedua mode. */}
          <div className="overflow-hidden rounded-2xl bg-black">
            <Image src={MEOWBANK_LOGO} alt="Logo MeowBank" width={1200} height={800} sizes="(min-width: 1024px) 352px, (min-width: 768px) 288px, 100vw" className="h-auto w-full" priority />
          </div>
        </div>
      </section>

      <div role="note" aria-label="Penting" className={`${softPanel} flex gap-3 text-sm leading-6`}>
        <ShieldAlert className={`mt-0.5 h-5 w-5 shrink-0 ${accentText}`} aria-hidden="true" />
        <p>
          <strong className="font-semibold">MeowBank bukan bank sungguhan.</strong> Tidak ada uang, rekening, atau data pribadi asli.
          Jangan pernah memasukkan password, nomor rekening, atau data pribadimu sendiri. Pakai akun demo di bawah.
        </p>
      </div>

      <section aria-labelledby="meowbank-latihan">
        <h2 id="meowbank-latihan" className="text-xl font-bold tracking-tight">Yang bisa kamu latih</h2>
        <ul className="mt-3 grid gap-4 sm:grid-cols-2">
          {MEOWBANK_PRACTICES.map((item, index) => {
            const Icon = PRACTICE_ICONS[index] ?? BookOpenCheck;
            return (
              <li key={item.title} className="rounded-2xl border border-border bg-card p-5">
                <Icon className={`h-6 w-6 ${accentText}`} aria-hidden="true" />
                <h3 className="mt-3 font-semibold">{item.title}</h3>
                <p className="mt-1 text-sm leading-6 text-muted-foreground">{item.description}</p>
              </li>
            );
          })}
        </ul>
      </section>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section aria-labelledby="meowbank-akun" className="rounded-2xl border border-border bg-card p-5">
          <h2 id="meowbank-akun" className="flex items-center gap-2 text-lg font-bold">
            <KeyRound className={`h-5 w-5 ${accentText}`} aria-hidden="true" />
            Akun demo
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Semua akun memakai password <code className={`rounded bg-orange-100 px-1.5 py-0.5 font-mono font-semibold dark:bg-orange-400/15 ${accentText}`}>{MEOWBANK_PASSWORD}</code>.
            Kode OTP demo <code className={`rounded bg-orange-100 px-1.5 py-0.5 font-mono font-semibold dark:bg-orange-400/15 ${accentText}`}>{MEOWBANK_OTP}</code>.
          </p>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Akun demo MeowBank dan perilakunya</caption>
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th scope="col" className="py-2 pr-4 font-medium">Username</th>
                  <th scope="col" className="py-2 font-medium">Perilaku</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {MEOWBANK_ACCOUNTS.map((account) => (
                  <tr key={account.username}>
                    <td className="py-2.5 pr-4 align-top">
                      <code className={`font-mono font-semibold ${accentText}`}>{account.username}</code>
                    </td>
                    <td className="py-2.5 leading-6">{account.behavior}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section aria-labelledby="meowbank-fitur" className="rounded-2xl border border-border bg-card p-5">
          <h2 id="meowbank-fitur" className="text-lg font-bold">Fitur di MeowBank</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {MEOWBANK_FEATURES.map((feature) => (
              <li key={feature} className="flex gap-2">
                <CheckCircle2 className={`mt-0.5 h-4 w-4 shrink-0 ${accentText}`} aria-hidden="true" />
                <span>{feature}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section aria-labelledby="meowbank-mulai" className={softPanel}>
        <h2 id="meowbank-mulai" className="text-lg font-bold">Mulai berlatih</h2>
        <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm leading-6">
          <li>Buka MeowBank dan masuk dengan akun demo <code className="font-mono font-semibold">kimi</code>.</li>
          <li>Coba alur transfer dan mutasi secara manual dulu, lalu tulis test case-nya.</li>
          <li>Ubah test case itu menjadi test otomatis, atau uji API-nya lewat dokumentasi API.</li>
          <li>Pakai tombol Reset data di Pengaturan MeowBank bila ingin mengulang dari awal. Data latihanmu tidak terlihat pengguna lain.</li>
        </ol>
        <div className="mt-4 flex flex-wrap gap-3">
          <ExternalButton href={MEOWBANK_SCENARIOS_URL} label="Lihat skenario latihan" />
        </div>
      </section>
    </div>
  );
}
