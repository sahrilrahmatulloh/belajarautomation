import { isSupabaseConfigured, supabasePublishableKey, supabaseUrl } from "@/lib/supabase/env";

// Status maintenance untuk proxy (PRD FR-16 K dan 8.3): dibaca dari fungsi publik
// maintenance_status, lalu disimpan sebentar di memori instance agar tidak setiap permintaan
// memanggil database. Perubahan jadwal oleh Admin paling lambat terlihat setelah TTL ini.
// Bila database tidak terjangkau, status terakhir yang diketahui tetap dipakai.

export interface ServerMaintenanceWindow {
  id: string;
  start_at: string;
  estimated_end_at: string;
  prep_minutes: number;
  message: string;
}

const TTL_MS = Number(process.env.MAINTENANCE_STATUS_TTL_MS ?? 15_000);

let cached: { at: number; current: ServerMaintenanceWindow | null } | null = null;
let pending: Promise<ServerMaintenanceWindow | null> | null = null;

async function fetchCurrent(): Promise<ServerMaintenanceWindow | null> {
  const response = await fetch(`${supabaseUrl}/rest/v1/rpc/maintenance_status`, {
    method: "POST",
    headers: { apikey: supabasePublishableKey, Authorization: `Bearer ${supabasePublishableKey}`, "Content-Type": "application/json" },
    body: "{}",
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`maintenance_status ${response.status}`);
  const data = (await response.json()) as { current?: ServerMaintenanceWindow | null } | null;
  return data?.current ?? null;
}

export async function getCurrentMaintenance(): Promise<ServerMaintenanceWindow | null> {
  if (!isSupabaseConfigured) return null;
  if (cached && Date.now() - cached.at < TTL_MS) return cached.current;
  pending ??= fetchCurrent()
    .then((current) => {
      cached = { at: Date.now(), current };
      return current;
    })
    .catch(() => cached?.current ?? null)
    .finally(() => {
      pending = null;
    });
  return pending;
}

// Maintenance yang sedang Aktif (waktu mulai sudah lewat), atau null.
export async function getActiveMaintenance(now = Date.now()) {
  const current = await getCurrentMaintenance();
  return current && Date.parse(current.start_at) <= now ? current : null;
}
