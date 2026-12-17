"use client";

import { useSession } from "@/lib/session";

// Halaman alur konten (Creator, Reviewer, Semua Konten Admin) untuk akun sungguhan memakai
// database di semua lingkungan (real). Akun demo memakai children: data dummy di DEV, halaman
// informasi di luar DEV (PRD FR-15).
export default function RealAccountSwitch({ real, children }: { real: React.ReactNode; children: React.ReactNode }) {
  const session = useSession();
  return session?.source === "supabase" ? real : children;
}
