This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Lingkungan dan Alur Rilis

Mengacu pada `docs/PRD.md` Bagian 13.3.

| Lingkungan | Branch | `NEXT_PUBLIC_APP_ENV` | Fungsi |
|---|---|---|---|
| DEV | `develop` | `dev` | Tempat menggabungkan hasil pengembangan; boleh berisi data dummy dan alat bantu pengembangan |
| UAT | `uat` | `uat` | Pengujian penerimaan oleh pemilik produk (PRD Bagian 11) |
| Production | `main` | `production` | Website untuk pengguna; **belum dipakai** sampai backend, autentikasi, dan pembayaran siap serta data dummy dihapus |

Aturan alur:

- Branch fitur dibuat dari `develop`, dan pull request hanya ditujukan ke `develop`.
- Perubahan naik berurutan: `develop` → `uat` → `main`. Tidak boleh melompati tahap.
- Tidak ada perbaikan langsung di `uat` maupun `main`; semua perbaikan dimulai dari `develop`.
- Hanya pemilik produk yang menaikkan perubahan ke `uat` dan `main`.
- Selama domain belum tersedia, setiap lingkungan memakai alamat bawaan Vercel.

Pengaturan lingkungan:

- Salin `.env.example` menjadi `.env.local`. Jika `NEXT_PUBLIC_APP_ENV` kosong, aplikasi memakai `dev`.
- Fitur bantu pengembangan hanya aktif di `dev`; cek lewat `isDev` dari `lib/env.ts`, bukan `NODE_ENV`.
- Lesson dan course draf (beserta badge "Draf") tampil di `dev` dan `uat`, tetap tersembunyi di `production`; cek lewat `showsDraftLearning` dari `lib/env.ts`.
- Label lingkungan tampil di pojok kiri bawah: "DEV" (oranye) dan "UAT" (ungu). Tidak tampil di `production`.
- `NEXT_PUBLIC_SITE_URL` berisi alamat situs untuk Open Graph dan sitemap. Isi di Production saat domain sudah pasti; jika kosong, memakai alamat dari Vercel.
- Di Vercel, isi `NEXT_PUBLIC_APP_ENV` per lingkungan (mis. per branch `develop` dan `uat`). Nilainya disisipkan saat build, jadi perubahan baru berlaku setelah deploy ulang.

## Akun demo (DEV)

Untuk mencoba setiap peran di lingkungan DEV, masuk di `/login` dengan akun berikut. Akun demo tidak ditampilkan di halaman masuk agar form tetap ringkas, dan tidak dapat dipakai di UAT maupun Production yang sudah memasang Supabase (PRD 4.5).

| Peran | Email | Password |
|---|---|---|
| User (Pelajar) | `user@demo.belajarautomation.com` | `demo1234` |
| Creator | `creator@demo.belajarautomation.com` | `demo1234` |
| Reviewer | `reviewer@demo.belajarautomation.com` | `demo1234` |
| Admin | `admin@demo.belajarautomation.com` | `demo1234` |

Sumber datanya `data/dummy/accounts.ts`.

## Database (Supabase)

Rancangan dan tahapan ada di [`docs/DATABASE.md`](docs/DATABASE.md).

| Lingkungan | Project Supabase |
|---|---|
| DEV | `belajarautomation-dev` |
| UAT | `belajarautomation-uat` |
| Production | Dibuat menjelang rilis |

Struktur kode:

- `lib/supabase/client.ts`: klien untuk komponen klien.
- `lib/supabase/server.ts`: klien untuk Server Component, Server Action, dan Route Handler (`server-only`).
- `proxy.ts`: menyegarkan sesi. Tamu tanpa cookie sesi tidak memicu panggilan ke Supabase.
- `supabase/migrations/`: seluruh perubahan skema. Tabel tidak dibuat atau diubah lewat dashboard.

Mengisi `.env.local`:

- Isi `NEXT_PUBLIC_SUPABASE_URL` dan `NEXT_PUBLIC_SUPABASE_ANON_KEY` (publishable key) dari project DEV.
- Agar XP tercatat, isi juga `SUPABASE_SERVICE_ROLE_KEY` (secret key) di `.env.local` dan Vercel. Kunci ini rahasia: tanpa awalan `NEXT_PUBLIC_` dan hanya dipakai di server.
- Tanpa kedua variabel itu, aplikasi tetap berjalan dengan data dummy.

Menjalankan migrasi (oleh pemilik akses Supabase):

```bash
npx supabase login          # sekali, token tersimpan di komputer sendiri
npm run db:link             # pilih project yang dituju (DEV atau UAT)
npm run db:push:dry         # melihat migrasi yang akan diterapkan, tanpa menerapkan
npm run db:push             # menerapkan migrasi ke project yang di-link
npm run db:types            # memperbarui types/supabase.ts dari skema
```

Penyesuaian XP ke aturan XP per modul (PRD FR-05 v2.47), sekali per project setelah migrasi `20261115090000_xp_per_module.sql` diterapkan:

```bash
npx -y tsx --env-file=.env.local scripts/convert-xp-to-modules.ts          # pratinjau, tidak mengubah data
npx -y tsx --env-file=.env.local scripts/convert-xp-to-modules.ts --apply  # menerapkan
```

`.env.local` harus berisi URL dan service_role project yang dituju. Skrip mencatat koreksi negatif sebesar XP lesson lama dan XP untuk modul yang sudah tuntas, tanpa mengubah riwayat. Aman dijalankan ulang.

Menjadikan akun sebagai Admin (sekali per project, oleh pemilik akses Supabase):

1. Daftar akun seperti biasa di aplikasi pada lingkungan tersebut (DEV atau UAT).
2. Di dashboard Supabase project itu, buka **SQL Editor** lalu jalankan, dengan email akun tersebut:

   ```sql
   insert into public.user_roles (user_id, role)
   select id, 'admin' from auth.users where email = 'email-kamu@contoh.com'
   on conflict do nothing;
   ```

3. Keluar lalu masuk lagi. Saat membuka halaman Admin pertama kali, pindai kode QR dengan aplikasi authenticator (PRD 8.3). Pastikan **Authentication > Multi-Factor > TOTP** aktif di project (aktif secara bawaan).

Aturan:

- Kunci rahasia (secret key atau service_role) tidak pernah ditulis di repository, `.env.example`, atau variabel berawalan `NEXT_PUBLIC_`.
- Migrasi yang sudah diterapkan tidak diubah. Perubahan berikutnya ditulis sebagai file migrasi baru.
- Migrasi diterapkan ke DEV lebih dulu, lalu UAT, lalu Production.
- Katalog avatar dan tema di database (`private.cosmetic_items`) harus sama dengan `data/avatars.ts` dan `data/themes.ts`. Menambah atau mengubah avatar/tema berarti juga menambah migrasi baru; `npm run check:cosmetics` (otomatis saat build) gagal bila keduanya berbeda.

## Blog

Artikel disimpan sebagai file MDX di `content/blog/`, dan menambah artikel tidak perlu mengubah kode aplikasi. Panduannya ada di [`docs/CONTENT_GUIDE.md`](docs/CONTENT_GUIDE.md).

Artikel Creator yang diterbitkan Admin dibaca dari view `published_articles` dan digabung dengan artikel file. Kalau slug-nya sama, artikel file yang dipakai. Data ini di-cache di server dengan tag `blog` dan disegarkan saat Admin menerbitkan atau menarik artikel ([`docs/PANDUAN_BACKEND_KONTEN.md`](docs/PANDUAN_BACKEND_KONTEN.md) B5).

## Testing

Test end-to-end memakai [Playwright](https://playwright.dev) dan berjalan di dua project: `desktop-chromium` dan `mobile-chromium` (Pixel 7). Project ketiga, `alur-konten`, hanya berisi `content-full-flow.spec.ts` dan baru berjalan setelah kedua project itu selesai, karena artikel database yang diterbitkannya ikut tampil di daftar `/blog` dan akan mengubah jumlah artikel di `blog.spec`. CI GitHub Actions menjalankan lint, build, dan test ini pada setiap pull request dan push ke `develop`.

Kapan menjalankan apa (PRD 13.4):

| Tahap | Di lokal | Otomatis |
|---|---|---|
| Development (PR ke `develop`) | `npm run lint`, `npm run build`, dan spec yang berhubungan dengan perubahan. Bila migrasi berubah, juga `npm run test:db` | CI menjalankan lint, test database, build, seluruh e2e, dan non-DEV di setiap PR |
| Sebelum naik ke UAT dan regresi | `npm run test:e2e` dan `npm run test:e2e:non-dev` | — |

Menjalankan di lokal:

```bash
npx playwright install chromium   # sekali saja, setelah npm install
npm run test:e2e                  # semua test (sebelum UAT dan regresi)
npx playwright test tests/e2e/specs/profile.spec.ts   # satu spec, untuk development
npx playwright test --project=alur-konten --no-deps    # alur konten penuh saja, tanpa menunggu project lain
npm run test:e2e:non-dev          # perilaku di luar DEV, dengan build UAT sendiri
npm run test:e2e:ui               # mode UI untuk men-debug test
npm run test:e2e:report           # membuka laporan HTML test terakhir
```

- Jangan menjalankan `content-full-flow.spec.ts` lewat nama file tanpa `--no-deps`: Playwright ikut menjalankan seluruh project `desktop-chromium` dan `mobile-chromium` yang menjadi dependensinya.
- `npm run test:e2e` menjalankan `npm run build && npm run start` di port 3000, kecuali sudah ada server di port itu.
- Bila server dev sedang berjalan, test akan memakai server dev tersebut. Untuk menguji hasil build, pakai port lain: `PORT=3100 npm run test:e2e` (Git Bash) atau `$env:PORT=3100; npm run test:e2e` (PowerShell).
- Test label "DEV" mengharapkan `NEXT_PUBLIC_APP_ENV` bernilai `dev`.
- Perilaku yang berbeda di luar DEV, mis. akun demo, artikel draf, dan lesson draf di UAT, ditulis di `tests/e2e/non-dev/`.
- Build test diarahkan ke Supabase tiruan di `http://127.0.0.1:54399`, bukan project dari `.env.local`. Panggilan dari browser dijawab `mockSupabase(page)` di `fixtures/supabaseMock.ts`; panggilan dari server Next.js (Server Action pencatat XP) dijawab `tests/e2e/mock-supabase-server.mjs`, yang dijalankan otomatis oleh Playwright. Tidak ada data atau email sungguhan yang tersentuh. Test XP memakai `uniqueMockAccount()` agar progres tiap test terpisah. Build non-DEV dijalankan tanpa Supabase agar akun demo tetap dapat dipakai.
- Bila test memakai server dev yang sudah berjalan, server itu membaca `.env.local` dan memakai Supabase DEV sungguhan. Untuk hasil yang konsisten, jalankan test di port lain.

Struktur folder:

```text
tests/e2e/
├── fixtures/   # auth.ts (login per role), testData.ts (data test), mainPages.ts (halaman utama), supabaseMock.ts (Supabase tiruan)
├── pages/      # Page Object, satu kelas per halaman
└── specs/      # skenario test per fitur
```

Aturan menulis test:

- Pakai `test` dan `expect` dari `fixtures/auth.ts`. Test yang butuh login memakai `test.use({ role: "user" })`; role lainnya `creator`, `reviewer`, dan `admin`.
- Locator mengutamakan `getByRole`, `getByLabel`, dan `getByText`. `data-testid` hanya bila elemen tidak bisa dijangkau dengan cara lain.
- Tidak memakai `waitForTimeout`; gunakan assertion `expect` yang menunggu otomatis.
- Data test, termasuk kunci jawaban challenge, ditulis di `fixtures/testData.ts`. Jangan mengimpor file `server-only`.
- Nama test dalam Bahasa Indonesia.

### Test database (migrasi Supabase)

Aturan akses (RLS) dan fungsi database diuji tanpa Docker dengan [PGlite](https://pglite.dev), Postgres yang berjalan di Node:

```bash
npm run test:db
```

- `tests/db/setup.mjs` menjalankan tiruan Supabase (`tests/db/supabase-stubs.sql`: peran `anon` dan `authenticated`, `auth.uid()`, `auth.jwt()`, dan Storage), lalu seluruh migrasi di `supabase/migrations` berurutan. Tidak ada database sungguhan yang tersentuh.
- Tiruan memberi hak bawaan Supabase ke `anon` dan `authenticated` untuk objek baru di schema `public`, jadi `revoke` yang terlupa di migrasi ikut tertangkap.
- Test memanggil fungsi sebagai pengguna lewat `as(db, userId, sql)`, atau `asAdmin` untuk sesi verifikasi dua langkah (`aal2`). Setiap aturan diuji dari dua sisi: yang berhak berhasil, akun lain ditolak.
- Panggil fungsi yang mengembalikan baris dengan `select * from fungsi(...)`, bukan `select (fungsi(...)).*` yang menjalankan fungsinya sekali per kolom.
- Jalankan `npm run test:db` setiap mengubah atau menambah migrasi. CI menjalankannya di setiap PR.

### Test unit (fungsi murni)

Fungsi tanpa database dan tanpa browser, mis. penilaian dan aturan XP MeowType, diuji dengan `node:test` langsung dari file TypeScript:

```bash
npm run test:unit
```

- File test ada di `tests/unit/` dan mengimpor modul dengan path relatif berakhiran `.ts`. Modul yang diuji hanya boleh memakai `import type` dari file lain, karena Node tidak memahami alias `@/`.
- Paket teks MeowType (`data/typingTexts.ts`) diperiksa `npm run check:typing-texts`, yang juga berjalan di `prebuild`.
- CI menjalankan `npm run test:unit` di setiap PR.

Laporan CI tersedia sebagai artifact `playwright-report` selama 14 hari di halaman run GitHub Actions. Setelah diunduh dan diekstrak, buka dengan `npx playwright show-report <folder>`.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
