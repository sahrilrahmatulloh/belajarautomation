import Link from "next/link";
import { LogIn } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { loginHref } from "@/lib/authRedirect";

const NEXT = "/meowtype";

// Tamu bermain tanpa XP; kartu XP dan rekor diganti ajakan ini (PRD FR-04 B "Tamu").
export default function GuestPrompt({ className = "" }: { className?: string }) {
  return (
    <section aria-label="Ajakan masuk" className={`rounded-2xl border border-border bg-card p-4 sm:p-5 ${className}`}>
      <p className="flex items-start gap-2 font-semibold">
        <LogIn className="mt-0.5 h-5 w-5 shrink-0 text-primary-accent" aria-hidden="true" />
        Masuk untuk menyimpan hasil dan mendapat XP
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Link href={loginHref(NEXT)} className={buttonVariants()}>
          Masuk
        </Link>
        <Link href={`/register?next=${encodeURIComponent(NEXT)}`} className={buttonVariants({ variant: "outline" })}>
          Daftar
        </Link>
      </div>
    </section>
  );
}
