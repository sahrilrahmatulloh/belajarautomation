import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { isSupabaseConfigured, supabasePublishableKey, supabaseUrl } from "./env";

// Klien Supabase tanpa sesi pengguna (sebagai tamu), untuk data publik yang di-cache di server,
// mis. artikel terbit di blog. Tidak membaca cookie, jadi halaman tetap bisa dibuat statis.
// Akses tetap dibatasi RLS dan hak role anon.
export function createSupabasePublicClient(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null;
  return createClient(supabaseUrl, supabasePublishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
