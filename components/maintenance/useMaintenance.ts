"use client";

import { useEffect, useRef, useState } from "react";

import { useContentData } from "@/lib/content";
import { isDev } from "@/lib/env";
import { isFinalMinute, maintenancePhase } from "@/lib/maintenanceRules";
import { useMaintenanceStatus } from "@/lib/maintenanceStatus";
import { useSession } from "@/lib/session";
import { MaintenanceWindow } from "@/types/Maintenance";

const NO_WINDOWS: MaintenanceWindow[] = [];

// Jam yang diperbarui setiap detik, hanya selama ada jadwal yang berjalan.
function useNow(isTicking: boolean) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!isTicking) return;
    const tick = () => setNow(Date.now());
    const first = window.setTimeout(tick, 0);
    const timer = window.setInterval(tick, 1000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [isTicking]);

  return now;
}

// Status maintenance untuk seluruh situs (PRD FR-16 K).
// - Sumber utama: database (maintenance_status), untuk tamu dan akun sungguhan di semua lingkungan.
//   Penutupan situs selama Aktif juga ditegakkan di server (proxy.ts, kode 503).
// - Simulasi DEV: akun demo dan tamu di DEV memakai jadwal simulasi di browser ini bila ada.
export function useMaintenance() {
  const session = useSession();
  const real = useMaintenanceStatus();
  const isSimulation = isDev && session?.source !== "supabase";
  // Di luar DEV data dummy tidak disentuh, agar setiap halaman tidak menyiapkan data yang tidak dipakai.
  const windows = useContentData("maintenance", (repository) => (isSimulation ? repository.listMaintenance() : Promise.resolve(NO_WINDOWS)));
  const simulated = isSimulation ? (windows ?? []) : [];
  const simulatedCurrent = simulated.find((item) => item.status === "terjadwal") ?? null;
  const simulatedLastEnded = simulated.filter((item) => item.status === "selesai").at(-1) ?? null;
  // Akun demo memakai simulasinya; tamu DEV hanya bila browser ini punya jadwal simulasi.
  const useSimulation = isSimulation && (session !== null || simulatedCurrent !== null || simulatedLastEnded !== null);
  const current: MaintenanceWindow | null = useSimulation ? simulatedCurrent : real.current;
  const lastEnded = useSimulation ? simulatedLastEnded : real.lastEnded;
  const now = useNow(current !== null);
  const phase = maintenancePhase(current, now);
  // Jadwal terbaru untuk aksi yang berjalan lama (mis. login), agar tidak memakai nilai saat
  // tombol diklik, sebelum status dari database selesai dimuat.
  const latest = useRef(current);
  useEffect(() => {
    latest.current = current;
  }, [current]);

  return {
    // Sebelum data terbaca, status maintenance belum diketahui.
    isLoaded: real.isLoaded && (!isSimulation || windows !== undefined),
    current,
    phase,
    now,
    lastEnded,
    isFinalMinute: isFinalMinute(current, now),
    // Admin tetap bisa memakai seluruh situs untuk memeriksa perbaikan.
    isAdmin: session?.roles.includes("admin") ?? false,
    // Dibaca saat aksi berjalan, bukan dari jam yang diperbarui per detik.
    getCurrent: () => latest.current,
    isActiveNow: () => maintenancePhase(latest.current, Date.now()) === "aktif",
  };
}
