import { defineConfig, devices } from "@playwright/test";

import {
  SUPABASE_TEST_KEY,
  SUPABASE_TEST_PORT,
  SUPABASE_TEST_SERVICE_ROLE_KEY,
  SUPABASE_TEST_URL,
} from "./tests/e2e/fixtures/supabaseMock";

const isCI = Boolean(process.env.CI);
// next start juga membaca PORT, jadi test bisa dijalankan di samping server dev.
const port = process.env.PORT ?? "3000";
const baseURL = `http://localhost:${port}`;
// Spec yang mengubah data bersama (artikel blog database, katalog course) berjalan setelah test lain.
const FULL_FLOW_SPEC = /(content-full-flow|catalog-public-flow)\.spec\.ts$/;
// Maintenance akun sungguhan menutup seluruh situs selama Aktif, jadi berjalan paling akhir, sendirian.
const MAINTENANCE_SPEC = /maintenance-real-flow\.spec\.ts$/;

export default defineConfig({
  testDir: "tests/e2e/specs",
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  reporter: [
    ["html", { open: "never" }],
    ["list"],
    ...(isCI ? ([["github"]] as const) : []),
  ],
  use: {
    baseURL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop-chromium", use: { ...devices["Desktop Chrome"] }, testIgnore: [FULL_FLOW_SPEC, MAINTENANCE_SPEC] },
    { name: "mobile-chromium", use: { ...devices["Pixel 7"] }, testIgnore: [FULL_FLOW_SPEC, MAINTENANCE_SPEC] },
    // Alur konten penuh memuat artikel database di daftar /blog, jadi baru berjalan setelah test
    // lain selesai agar jumlah artikel di blog.spec tidak berubah. Jalankan sendiri dengan
    // --project=alur-konten --no-deps.
    { name: "alur-konten", use: { ...devices["Desktop Chrome"] }, testMatch: FULL_FLOW_SPEC, dependencies: ["desktop-chromium", "mobile-chromium"] },
    // Jalankan sendiri dengan --project=maintenance --no-deps.
    { name: "maintenance", use: { ...devices["Desktop Chrome"] }, testMatch: MAINTENANCE_SPEC, fullyParallel: false, dependencies: ["alur-konten"] },
  ],
  webServer: [
    {
      // Supabase tiruan untuk panggilan dari server Next.js (Server Action, proxy).
      command: "node tests/e2e/mock-supabase-server.mjs",
      url: `${SUPABASE_TEST_URL}/health`,
      env: { MOCK_SUPABASE_PORT: String(SUPABASE_TEST_PORT), MOCK_SUPABASE_SERVICE_ROLE_KEY: SUPABASE_TEST_SERVICE_ROLE_KEY },
      reuseExistingServer: !isCI,
      timeout: 30 * 1000,
    },
    {
      command: "npm run build && npm run start",
      url: baseURL,
      // Supabase diarahkan ke server tiruan agar test tidak menyentuh project sungguhan dan
      // tidak mengirim email; panggilan browser dijawab tests/e2e/fixtures/supabaseMock.ts.
      env: {
        NEXT_PUBLIC_SUPABASE_URL: SUPABASE_TEST_URL,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: SUPABASE_TEST_KEY,
        SUPABASE_SERVICE_ROLE_KEY: SUPABASE_TEST_SERVICE_ROLE_KEY,
        // Proxy membaca status maintenance setiap permintaan, agar test tidak menunggu cache.
        MAINTENANCE_STATUS_TTL_MS: "0",
      },
      reuseExistingServer: !isCI,
      // Waktu mencakup next build.
      timeout: 5 * 60 * 1000,
    },
  ],
});
