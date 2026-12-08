"use client";

import { Database } from "lucide-react";

import { useSession } from "@/lib/session";

import PrototypeNotice from "./PrototypeNotice";

// Keterangan sumber data halaman Creator: akun sungguhan tersimpan di database DEV
// (Panduan Backend Konten B5), akun demo memakai data dummy di browser. Dipakai halaman Creator dan Reviewer.
export default function CreatorDataNotice() {
  const session = useSession();
  if (session?.source !== "supabase") return <PrototypeNotice />;

  return (
    <p
      role="note"
      className="flex items-center gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs font-medium text-sky-800 dark:text-sky-200 sm:text-sm"
    >
      <Database className="h-4 w-4 shrink-0" aria-hidden="true" />
      Tersimpan di database DEV. Penerbitan untuk akun sungguhan menyusul.
    </p>
  );
}
