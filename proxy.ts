import { NextResponse, type NextRequest } from "next/server";

import { getActiveMaintenance } from "@/lib/maintenanceServer";
import { updateSupabaseSession } from "@/lib/supabase/proxy";

// Halaman yang tetap terbuka selama maintenance Aktif: login (agar Admin bisa masuk), callback
// login Google, dan halaman maintenance itu sendiri (PRD FR-16 K).
const OPEN_PATHS = [/^\/login\/?$/, /^\/maintenance\/?$/, /^\/auth\//];

// Next.js 16: "middleware" berganti nama menjadi "proxy".
// - Menyegarkan sesi Supabase.
// - Selama maintenance Aktif, menutup seluruh situs kecuali untuk Admin: halaman dijawab 503
//   berisi halaman maintenance dan perkiraan waktu kembali (PRD FR-16 K dan 8.3).
// Hak akses lain tetap diperiksa di server dan RLS, bukan di sini.
export async function proxy(request: NextRequest) {
  const [{ response, client }, active] = await Promise.all([updateSupabaseSession(request), getActiveMaintenance()]);
  if (!active || OPEN_PATHS.some((path) => path.test(request.nextUrl.pathname))) return response;

  if (client) {
    const { data } = await client.rpc("maintenance_bypass");
    if (data === true) return response;
  }

  const retryAfter = Math.max(60, Math.ceil((Date.parse(active.estimated_end_at) - Date.now()) / 1000));
  const closed = NextResponse.rewrite(new URL("/maintenance", request.url), { status: 503, headers: { "Retry-After": String(retryAfter), "Cache-Control": "no-store" } });
  // Cookie sesi yang baru disegarkan tetap dikirim ke browser.
  for (const cookie of response.cookies.getAll()) closed.cookies.set(cookie);
  return closed;
}

export const config = {
  matcher: [
    // Semua halaman, kecuali aset statis dan gambar.
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|txt|xml|webmanifest|woff2?)$).*)",
  ],
};
