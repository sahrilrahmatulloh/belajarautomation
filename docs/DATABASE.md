# Rancangan Database dan Backend

**Status:** Keputusan arsitektur disetujui pemilik (audit backend, PRD v2.21). Dibangun bertahap; migrasi terpasang di DEV dan UAT, Production belum dibuat.

| Fase (Bagian 10) | Status |
|---|---|
| 2a. Fondasi | Selesai: project DEV dan UAT, `@supabase/ssr`, `proxy.ts`, migrasi, RLS |
| 2b. Auth | Selesai: email, verifikasi, reset password, Google, `profiles`, `user_roles`, verifikasi dua langkah Admin |
| 3. Belajar | Sebagian: progres lesson dan latihan, penilaian di server, dan XP sudah di database. Status katalog course di database (`course_catalog`). Draf jawaban dan waktu latihan di database (`challenge_drafts`). Isi lesson di database (`lesson_contents`, lewat `npm run import:lessons`); soal kuis dan artikel file belum diimpor; akses premium belum tersambung |
| 4. Gamifikasi | Sebagian: ledger dan ringkasan XP, rank, leaderboard, profil publik, dan achievement (dihitung dari riwayat, tanpa tabel). Snapshot leaderboard di database (`leaderboard_snapshot`), diperbarui saat dibaca bila lebih dari 5 menit |
| 6. Manajemen konten | Sebagian: alur Creator, Reviewer, dan penerbitan Admin (akun sungguhan di semua lingkungan); angka konten di Dashboard Admin; Admin Dashboard, Pengguna dan Peran, koreksi XP, membership, dan kesepakatan Creator. Log Aktivitas Admin (hanya bisa ditambah), status katalog course, pengumuman, Mode Maintenance (termasuk penutupan situs di server), Moderasi, Laporan (tanpa penjualan), serta status roadmap dan latihan. Produk belum |
| 7. Email dan notifikasi | Sebagian: notifikasi dibuat ulang dari aktivitas di database, termasuk pengumuman Admin (`announcements`). Status dibaca (`notification_reads`) dan preferensi (`notification_preferences`) sudah di database. Tabel `notifications`, `email_outbox`, dan Resend belum |
| 5. Commerce | Belum: keranjang, checkout, dan transaksi masih simulasi |
| 8. Kesiapan | Belum |

Catatan per migrasi ada di Bagian 6.
**Acuan:** PRD Bagian 4.4, 6, 7, 8, 10, FR-10, FR-15, dan FR-16.
**Panduan langkah:** deploy DEV dan database alur konten ada di [`PANDUAN_BACKEND_KONTEN.md`](PANDUAN_BACKEND_KONTEN.md).

Dokumen ini menjelaskan cara data belajarautomation.com disimpan setelah backend tersedia, dan cara menjaga situs tetap cepat saat dipakai banyak orang. Aturan produk tetap mengikuti PRD. Jika dokumen ini bertentangan dengan PRD, PRD yang berlaku.

## 1. Teknologi

| Kebutuhan | Pilihan |
|---|---|
| Database | PostgreSQL lewat Supabase, region Singapura (`ap-southeast-1`) |
| Auth | Supabase Auth: email dan password, verifikasi email, reset password, Google OAuth. Integrasi Next.js lewat `@supabase/ssr` dan `proxy.ts` (nama baru `middleware` di Next.js 16) |
| File | Supabase Storage: gambar konten, sampul, dan file produk berbayar (signed URL) |
| Pembayaran | Midtrans Snap: QRIS dan Virtual Account |
| Email | Resend: SMTP untuk Supabase Auth, API untuk email transaksi |
| Hosting | Vercel (halaman statis dari CDN, fungsi server, Cron) |

Alasan memilih Postgres:
- Data kita sangat relasional: pengguna, peran, progres, XP, transaksi, hak akses, kredit, dan konten saling terkait.
- Transaksi dan klaim kredit wajib aman dari duplikasi dan tidak boleh melebihi kuota (PRD 8.4). Postgres punya transaksi ACID, constraint, dan penguncian baris.
- Row Level Security (RLS) menegakkan hak akses langsung di database (PRD 6.4).
- Untuk 1 juta pengguna terdaftar, yang menentukan kecepatan adalah cara memakainya: indeks, cache, dan pola kueri (Bagian 3).

Alternatif yang tidak dipilih:

| Pilihan | Alasan |
|---|---|
| MySQL atau PlanetScale | Setara untuk skala ini, tetapi tidak punya RLS, dan Auth serta Storage harus dirangkai sendiri |
| MongoDB | Kurang cocok untuk data relasional dan transaksi uang |
| Firebase Firestore | Kueri agregat (leaderboard, laporan) mahal dan terbatas |
| DynamoDB | Rumit untuk tim kecil dan laporan Admin |

## 2. Lingkungan

| Lingkungan | Paket Supabase | Midtrans | Catatan |
|---|---|---|---|
| DEV | Free | Sandbox | Data uji. Antarmuka Creator, Reviewer, dan Admin aktif |
| UAT | Free | Sandbox | Berhenti otomatis bila tidak dipakai sekitar seminggu; diaktifkan kembali dari dashboard sebelum pengujian. Batas 2 project Free per organisasi terpakai oleh DEV dan UAT |
| Production | Pro, compute Micro | Produksi | Backup harian. Compute ditambah berdasarkan metrik |

Read replica tidak dipakai sebelum ada metrik yang menunjukkan kebutuhannya.

### Variabel lingkungan

| Nama | Dipakai di | Rahasia |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Browser dan server | Tidak |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Browser dan server | Tidak (dibatasi RLS) |
| `SUPABASE_SERVICE_ROLE_KEY` | Server saja: webhook, job | Ya |
| `MIDTRANS_SERVER_KEY` | Server saja | Ya |
| `MIDTRANS_CLIENT_KEY` | Snap di browser, dikirim dari server | Tidak |
| `MIDTRANS_IS_PRODUCTION` | Server | Tidak |
| `RESEND_API_KEY` | Server saja | Ya |
| `RESEND_FROM_EMAIL` | Server | Tidak |
| `CRON_SECRET` | Server saja: melindungi endpoint job | Ya |

Aturan:
- Nilai rahasia diisi pemilik di Vercel dan dashboard vendor, tidak pernah di repository atau chat.
- Variabel rahasia tidak pernah memakai awalan `NEXT_PUBLIC_`.
- `SUPABASE_SERVICE_ROLE_KEY` dan `MIDTRANS_SERVER_KEY` hanya diimpor dari modul bertanda `server-only`.
- `.env.example` hanya berisi nama variabel tanpa nilai.

## 3. Perkiraan beban

| Ukuran | Perkiraan |
|---|---|
| Pengguna terdaftar | 1.000.000 |
| Pengguna aktif harian | 30.000–50.000 (3–5%) |
| Lesson selesai per hari | 150.000–250.000 (5 lesson per pengguna aktif) |
| Baris XP baru per tahun | sekitar 55–90 juta |
| Skenario stres | 5.000 pengguna bersamaan dan 500.000 lesson selesai per hari |

Uji beban (Fase 8) memakai skenario stres, bukan angka harian.

Kesimpulannya:
- Sebagian besar kunjungan adalah membaca materi, blog, dan katalog. Halaman-halaman itu statis dan disajikan dari CDN, tanpa menyentuh database.
- Database hanya melayani data pribadi (progres, XP, transaksi) dan aksi (menyelesaikan lesson, mengirim jawaban, membeli).
- Tabel yang terus bertambah (XP, log, notifikasi) dipartisi atau dibersihkan berkala.

## 4. Strategi agar tetap cepat

### 4.1 Halaman publik statis dari CDN
- Isi course, lesson, soal kuis, dan artikel disimpan di database (PRD 6.3), tetapi halamannya dibuat saat build dari database dan disajikan dari CDN Vercel.
- Saat konten diterbitkan atau ditarik, hanya data yang berubah yang dibangun ulang, bukan seluruh situs. Tahap sekarang (blog): artikel `published_articles` di-cache dengan tag `blog`, dan Server Action Admin `revalidateBlog` memanggil `revalidateTag("blog", { expire: 0 })` setelah Terbitkan atau Tarik, sehingga artikel yang ditarik langsung hilang. Tag per slug dipertimbangkan bila jumlah artikel database sudah besar.
- Isi lesson disimpan sebagai teks MDX dan diubah menjadi HTML saat halaman dibangun, sama seperti sekarang.
- Data pribadi di halaman tersebut (progres, tombol "Lanjutkan") diambil terpisah setelah halaman tampil.

### 4.2 Database
- **Connection pooler** (Supavisor, mode transaksi) untuk semua koneksi dari server.
- **Indeks** untuk setiap kolom yang dipakai di filter, urutan, join, dan kebijakan RLS (Bagian 7).
- **RLS yang efisien**: `(select auth.uid())` agar dihitung sekali per kueri, dan peran dibaca lewat fungsi `has_role()` bertipe `security definer stable`.
- **Pagination berbasis kursor** (keyset), bukan `OFFSET`, untuk daftar panjang.
- **Ringkasan disimpan, bukan dihitung ulang**: total XP, rank, dan jumlah lesson selesai disimpan di `user_xp_summary` dan diperbarui di transaksi yang sama saat XP bertambah.
- **Leaderboard dari snapshot** (PRD 7.9): dihitung ulang berkala ke `leaderboard_snapshots`, lalu dibaca per halaman.
- **Partisi bulanan** untuk `xp_transactions`, `audit_logs`, dan `notifications`. Notifikasi lebih dari 90 hari dihapus (PRD 4.4).

### 4.3 Aplikasi
- Aturan bisnis dijalankan di fungsi database (RPC) dalam satu transaksi, agar satu aksi cukup satu kali bolak-balik ke database.
- Proses berat (leaderboard, email, rekonsiliasi pembayaran) berjalan di job terjadwal (Vercel Cron), bukan saat pengguna menunggu. Penanda moderasi dibuat trigger ringan saat XP atau lesson dicatat (memakai indeks per pengguna), dan jadwal pengumuman serta maintenance dihitung dari waktu saat dibaca, sehingga ketiganya tidak butuh job.

### 4.4 Target
Mengikuti PRD 8.2: LCP ≤ 2,5 detik, halaman statis ≤ 100 ms, API p95 ≤ 300 ms, kueri database p95 ≤ 50 ms, dan JavaScript halaman publik ≤ 250 KB terkompres.

## 5. Tabel

Semua tabel memakai `id uuid`, `created_at`, dan `updated_at`, kecuali tabel log yang hanya bisa ditambah. Slug disimpan unik dan tidak pernah diubah.

| Kelompok | Tabel | Entitas PRD |
|---|---|---|
| Akun | `profiles` (username unik, nama, bio, status akun), `user_roles`, `user_settings`, `user_appearance`, `cosmetic_entitlements` | 7.1, 7.2, 7.19, 7.20 |
| Katalog dan isi | `courses`, `lessons` (isi MDX, status, tingkat akses), `quizzes`, `quiz_questions`, `quiz_options`, `playground_challenges`, `content_video_references` | 7.3 |
| Kunci jawaban | `private.quiz_answer_keys`, `private.challenge_answer_keys` | 7.3 |
| Belajar | `lesson_progress`, `quiz_attempts` (jawaban per soal, sisa waktu, status tertunda), `challenge_attempts`, `challenge_drafts` | 7.4–7.6 |
| Game | `typing_sessions` (sesi MeowType: teks, waktu mulai dari server, log ketikan, hasil, XP) | FR-04 B |
| XP dan pencapaian | `xp_transactions` (partisi), `user_xp_summary`, `leaderboard_snapshots`, `achievements`, `user_achievements` | 7.7–7.9, 7.21, 7.22 |
| Bisnis | `products` (eBook, project, paket membership, avatar, tema), `orders`, `order_items`, `payments`, `refunds`, `user_entitlements`, `benefit_claims` | 7.10–7.16 |
| Pembayaran (internal) | `private.payment_webhook_events` | 7.13 |
| Konten Creator | `content_items` (revisi berupa baris baru dengan `revision_of`), `content_review_notes`, `content_status_events`, `creator_agreements` | 7.3, 7.24 |
| Platform | `notifications` (partisi), `notification_reads`, `notification_preferences`, `announcements`, `maintenance_windows`, `moderation_flags`, `moderation_actions` | 7.25–7.27 |
| Email (internal) | `private.email_outbox` | 4.4 |
| Audit | `audit_logs` (partisi, hanya bisa ditambah) | 7.23 |

Catatan:
- **Peran:** `user_roles(user_id, role)` unik, dengan nilai `student`, `creator`, `reviewer`, `admin`. Baris `student` dibuat otomatis saat akun dibuat. Membership disimpan di `user_entitlements`, bukan di `user_roles`.
- **Tanpa `enrollments`:** progres course dihitung dari `lesson_progress` (PRD FR-02).
- **Kunci jawaban** disimpan di schema `private` yang tidak terekspos ke API Supabase. Hanya fungsi penilaian di server yang membacanya.
- **Hak akses** (`user_entitlements`) mencatat sumbernya: order, klaim kredit, atau pemberian Admin. Pemberian dan pencabutan oleh Admin wajib alasan dan tercatat di `audit_logs` (FR-16 E).
- **Kredit** (`benefit_claims`): Pro 1 eBook dan 1 project, Premium 3 dan 3 (FR-10). Klaim memakai penguncian baris agar tidak melebihi kuota.
- **`email_outbox`**: `id`, `user_id`, `email_type`, `recipient`, `template_id`, `payload`, `status`, `attempt_count`, `provider_message_id`, `sent_at`, `created_at`, dengan unik `(email_type, reference_id)` agar email yang sama tidak terkirim dua kali.
- **Admin** wajib verifikasi dua langkah (Supabase MFA, PRD 8.3). Kebijakan Admin memeriksa tingkat sesi `aal2`.

## 6. Aturan akses (Row Level Security)

- Semua tabel di schema `public` memakai RLS dan ditolak secara bawaan. Izin dibuka per kebijakan.
- Pengguna hanya membaca dan mengubah data miliknya: progres, draf jawaban, pengaturan, notifikasi, transaksi, dan hak akses.
- Profil publik hanya menampilkan kolom publik (FR-13), lewat view khusus, dan hanya untuk pengguna yang login.
- Isi lesson premium hanya dapat dibaca pengguna yang punya hak akses. Halaman statis lesson premium hanya berisi cuplikan; isi lengkap diambil setelah hak akses diperiksa.
- Penulisan penting hanya lewat fungsi database (RPC) yang memeriksa aturan dalam satu transaksi, misalnya `complete_lesson`, `submit_quiz`, `submit_challenge`, `claim_benefit`, aksi Admin beserta audit log, dan perubahan status konten. Pengguna tidak punya izin `insert` langsung ke `xp_transactions`, `payments`, atau `user_entitlements`.
- Tahap saat ini (migrasi `20261109090000_xp_progress.sql`): `lesson_progress`, `challenge_attempts`, dan `xp_transactions` memakai slug course, lesson, dan latihan karena konten belum diimpor ke database, dan `xp_transactions` belum dipartisi. XP dicatat Server Action Next.js setelah menilai jawaban, lewat `record_lesson_completion` dan `record_challenge_attempt` yang hanya dapat dijalankan `service_role`. Browser membaca progres lewat `get_my_progress`. Kolom slug diganti id konten dan partisi ditambahkan saat konten pindah ke database.
- Migrasi `20261109120000_admin_xp_membership.sql`: koreksi XP sebagai transaksi `correction` (boleh negatif, beralasan, mencatat Admin), tabel `membership_grants` (sumber `manual` atau `payment`, pencabutan mengisi `revoked_at`), dan `admin_audit_logs`. Fungsi `admin_*` memeriksa `has_role('admin')` sehingga hanya sesi `aal2` yang bisa menjalankannya. `get_my_account` mengembalikan membership yang berlaku, dan `set_appearance` membuka item berbayar sesuai membership.
- Migrasi `20261109150000_admin_dashboard.sql`: `admin_dashboard_stats(batas_rank[])` mengembalikan angka Dashboard Admin (pengguna, membership aktif, total XP, jumlah pengguna per rank, dan lima aksi Admin terbaru). Batas rank dikirim dari `data/ranks.ts` agar tidak ditulis dua kali.
- Migrasi `20261208090000_content_workflow.sql` (alur konten, `docs/PANDUAN_BACKEND_KONTEN.md` Bagian B): tabel konten, catatan review, riwayat status, dan kesepakatan Creator hanya dapat dibaca lewat RLS; semua perubahan lewat fungsi `content_*`, `review_*`, dan `admin_*` yang memeriksa peran, pemilik, dan status asal dalam satu transaksi. Tamu membaca artikel terbit lewat view `published_articles`. Gambar di bucket Storage `content-images`. Diuji `npm run test:db` (`tests/db/`).
- Migrasi `20261209090000_admin_user_roles_agreements.sql`: `admin_get_user` ditambah `role_history` (dari `admin_audit_logs` aksi `role_add` dan `role_remove`) dan `agreements` (dari `creator_agreements`), untuk bagian Peran dan Kesepakatan Creator di detail pengguna Admin.
- Migrasi `20261210090000_content_people.sql`: fungsi `content_people()` mengembalikan id dan nama tampilan Creator dan Reviewer pada konten yang boleh dibaca pemanggil, karena tabel `profiles` hanya dapat dibaca pemiliknya dan Admin. Diuji `tests/db/content-people.test.mjs`.
- Migrasi `20261214090000_achievement_data.sql`: `get_achievement_data(candidate)` mengembalikan riwayat lesson, percobaan latihan, dan XP untuk menghitung achievement di aplikasi (PRD FR-14), tanpa tabel achievement. Tanpa `candidate`: pengguna yang login; dengan `candidate`: profil publik dengan aturan yang sama seperti `get_public_profile`.
- Migrasi `20261215090000_admin_audit_log.sql`: `admin_audit_log(p_query, p_admin, p_action, p_from, p_to, p_page)` mengembalikan Log Aktivitas Admin 20 baris per halaman (PRD FR-16 J) beserta daftar Admin untuk filter; tanggal dibandingkan dalam WIB. Trigger `admin_audit_logs_append_only` dan `admin_audit_logs_no_truncate` menolak perubahan, penghapusan, dan pengosongan log, kecuali pengosongan `admin_id` atau `target_user` oleh foreign key saat akun dihapus. Diuji `tests/db/admin-audit-log.test.mjs`.
- Migrasi `20261216090000_course_catalog.sql`: tabel `course_catalog` (status katalog, status konten, tingkat akses, dan tanggal tersedia per course yang pernah diubah Admin; course lain memakai `data/courses.ts`), dapat dibaca tamu dan di-cache di server dengan tag `catalog`. Perubahan lewat `admin_set_course_catalog`, yang hanya bisa dijalankan service role dari Server Action `app/admin/katalog/actions.ts` setelah sesi Admin `aal2` dan aturan berbasis data repository diperiksa. Fungsi ini menolak course gratis yang sudah dipelajari dijadikan premium dan mencatat `catalog_course_update` di `admin_audit_logs`. Diuji `tests/db/course-catalog.test.mjs`.
- Migrasi `20261217090000_announcements.sql`: tabel `announcements` (judul, isi, tautan internal, grup notifikasi, target semua, membership, atau peran, status, jadwal, dan pembuat) yang tidak bisa dibaca langsung. Admin `aal2` memakai `admin_announcements` (riwayat dan perkiraan penerima per target), `admin_save_announcement` (draf, kirim, atau jadwal), dan `admin_cancel_announcement`; setiap aksi tercatat di `admin_audit_logs` (`announcement_draft`, `announcement_send`, `announcement_schedule`, `announcement_cancel`). Jadwal yang waktunya lewat dianggap terkirim pada waktu jadwalnya, dihitung saat dibaca (view `private.announcements_effective`), jadi tanpa cron. Pengguna membaca lewat `my_announcements`: pengumuman terkirim sesuai membership dan perannya saat ini, 90 hari terakhir, dan hanya yang terkirim setelah akunnya dibuat. Diuji `tests/db/announcements.test.mjs`.
- Migrasi `20261218090000_maintenance.sql`: tabel `maintenance_windows` (waktu mulai, perkiraan selesai, lama Persiapan 5 sampai 60 menit, pesan, status `terjadwal`, `selesai`, atau `dibatalkan`, pembuat, dan yang mengakhiri) dengan indeks unik agar hanya satu jadwal berjalan. Tahap Terjadwal, Persiapan, dan Aktif dihitung dari waktu. `maintenance_status()` dapat dibaca tamu (jadwal berjalan dan maintenance terakhir yang selesai dalam 7 hari, tanpa nama Admin). `maintenance_bypass()` memberi tahu proxy apakah pemanggil Admin aktif, tanpa syarat `aal2` agar Admin tetap bisa masuk dan memverifikasi authenticator. Admin `aal2` memakai `admin_maintenance_windows`, `admin_save_maintenance`, `admin_cancel_maintenance`, dan `admin_end_maintenance` dengan alasan wajib; menjadwalkan, mengubah, dan membatalkan juga menambah pengumuman ke semua pengguna (grup Akun dan sistem) di tabel `announcements`. Log: `maintenance_schedule`, `maintenance_update`, `maintenance_cancel`, `maintenance_end`. Diuji `tests/db/maintenance.test.mjs`.
- Migrasi `20261219090000_moderation.sql`: batas penandaan di satu tempat, `private.moderation_thresholds()` (lebih dari 500 XP aktivitas per hari WIB, atau 5 lesson berturut-turut dengan jarak kurang dari 30 detik). Trigger pada `xp_transactions` (koreksi tidak dihitung) dan `lesson_progress` membuat baris `moderation_flags` (alasan `lonjakan-xp` atau `lesson-terlalu-cepat`, hari WIB, rincian, status `terbuka`, `diabaikan`, atau `ditangani`), unik per pengguna, alasan, dan hari. Kolom `profiles.hidden_from_leaderboard` tidak bisa diubah pengguna; `get_leaderboard()` mengecualikan akun yang disembunyikan. Tindakan Admin dicatat di `moderation_actions`. Admin `aal2` memakai `admin_moderation`, `admin_moderation_history`, `admin_ignore_flag`, `admin_moderation_correct_xp` (lewat `admin_adjust_xp`), dan `admin_set_leaderboard_hidden` dengan alasan wajib. Log: `moderation_ignore`, `xp_correction`, `moderation_hide`, `moderation_show`. Diuji `tests/db/moderation.test.mjs`.
- Migrasi `20261220090000_reports.sql`: `admin_report(p_from, p_to)` untuk Admin `aal2`, hanya membaca dan tidak dicatat di log. Rentang memakai tanggal WIB. Pengguna baru dari `profiles.created_at`; pengguna aktif 7 dan 30 hari dari `auth.users.last_sign_in_at` atau aktivitas di `lesson_progress`, `challenge_attempts`, dan `xp_transactions` (`private.active_users_within`), tidak mengikuti rentang; course dimulai dari lesson pertama per akun, course diselesaikan dari XP bonus course; konten terbit dari `content_status_events` aksi `terbitkan`. Penjualan menunggu tabel transaksi (Fase 5). Indeks baru untuk `lesson_progress` per course dan `content_status_events` per aksi. Diuji `tests/db/reports.test.mjs`.
- Migrasi `20261221090000_catalog_items_flag_stats.sql`: tabel `catalog_items` (jenis `roadmap` atau `latihan`, id, aktif) yang dibaca tamu dan di-cache server bersama `course_catalog` (tag `catalog`). Perubahan hanya lewat `admin_set_catalog_item` (service role, dari Server Action setelah sesi Admin `aal2` dan aturan XP materi gratis diperiksa) dengan alasan wajib; log `catalog_item_update`. `admin_dashboard_stats` ditambah `flagged_accounts` (akun dengan penandaan Moderasi terbuka). Diuji `tests/db/catalog-items.test.mjs`.
- Migrasi `20261222090000_notification_state.sql`: tabel `notification_reads` (pengguna, id notifikasi, waktu dibaca) dan `notification_preferences` (kelompok dimatikan, email, pilihan notifikasi peran per peran). Pemilik hanya bisa membaca miliknya; perubahan lewat `mark_notifications_read` (maks. 500 id, sekaligus menghapus status dibaca miliknya yang lebih dari 120 hari) dan `save_notification_preferences` (kelompok dan peran divalidasi). Id notifikasi berupa teks karena notifikasi akun sungguhan masih dibuat ulang dari aktivitas; tabel `notifications` menyusul bersama email. Diuji `tests/db/notification-state.test.mjs`.
- Migrasi `20261223090000_challenge_drafts.sql`: tabel `challenge_drafts` (jawaban yang belum dikirim, ringkasan, kiriman tertunda, tanda terpotong maintenance, dan waktu mulai, per pengguna dan latihan). Pemilik hanya bisa membaca miliknya; perubahan lewat `save_challenge_draft` (maks. 64 KB, sekaligus menghapus draf miliknya yang tidak berubah lebih dari 30 hari), `clear_challenge_draft`, `set_challenge_timer` (waktu mulai tidak di masa depan dan tidak lebih dari 7 hari lalu), dan `set_challenge_drafts_interrupted`. Penilaian tetap di server dan tidak membaca tabel ini. Diuji `tests/db/challenge-drafts.test.mjs`.
- Migrasi `20261224090000_leaderboard_snapshot.sql`: tabel `leaderboard_snapshot` (XP, rank, posisi Global dan per rank; akun yang memilih tidak tampil disimpan dengan `visible = false` agar pemiliknya tetap melihat posisinya) dan `leaderboard_snapshot_meta` (waktu snapshot, jumlah peserta per rank). Keduanya tidak bisa dibaca langsung. `get_leaderboard` diganti: memperbarui snapshot lewat `private.refresh_leaderboard_snapshot` bila lebih dari 5 menit (satu pemanggil, `pg_try_advisory_xact_lock`), lalu mengirim 51 teratas Global dan rank pemanggil serta baris pemanggil dengan XP terbaru, posisi, dan jumlah peserta. Nama, avatar, dan status disembunyikan dibaca langsung dari profil. Pada skala besar, pembaruan dapat dipindah ke `pg_cron` (Fase 8). Diuji `tests/db/leaderboard-snapshot.test.mjs`.
- Migrasi `20261225090000_admin_dashboard_content.sql`: `admin_dashboard_stats` ditambah `content_by_status` (jumlah per status tanpa versi yang sudah digantikan), `unassigned_review` (Menunggu Review tanpa Reviewer), dan `long_waiting_review` (dikirim 4 hari penuh atau lebih). Diuji `tests/db/admin-dashboard-content.test.mjs`.
- Migrasi `20261226090000_lesson_contents.sql`: tabel `lesson_contents` (slug course dan lesson, status draft atau published, penulis, sumber, isi MDX). Tamu dan pengguna hanya membaca yang terbit; penulisan hanya oleh service role lewat `scripts/import-lessons.mjs` (upsert per slug). Halaman lesson membacanya saat build (cache tag `lessons`); draf dibaca dengan service role di DEV dan UAT. Lesson yang belum diimpor masih dibaca dari file repo. Diuji `tests/db/lesson-contents.test.mjs`.
- Migrasi `20261227090000_kuis_modul.sql` (PRD v2.70): modul selesai saat seluruh lesson-nya selesai dan Kuis Modul lulus; modul tanpa Kuis Modul aktif selesai dari lesson saja (masa peralihan). Bonus course diberikan saat seluruh modul selesai, bukan lagi saat seluruh lesson selesai. Status modul selesai adalah transaksi XP `module` (`<course>/modul-<id>`), sehingga modul yang selesai sebelum v2.70 tetap selesai tanpa koreksi. `record_lesson_completion` kini menerima Kuis Modul dan daftar modul course; `record_module_completion` (service role) dipanggil setelah Kuis Modul lulus. `get_my_progress` dan `get_achievement_data` memuat daftar modul selesai. Server memeriksa lesson modul sudah selesai sebelum menilai Kuis Modul. Diuji `tests/db/kuis-modul.test.mjs`.
- Migrasi `20261228090000_meowtype.sql` (PRD v2.72, FR-04 B): tabel `typing_sessions` hanya bisa dibaca pemiliknya; menulis hanya lewat `start_typing_session` dan `finish_typing_session` (service role). Mulai: dibatasi jumlah sesi baru per menit dan mencatat waktu mulai server. Kirim: sesi harus milik pengguna dan masih `berjalan` (dikunci `for update`, jadi hanya sekali), durasi log ketikan dibandingkan waktu server, hasil di atas batas WPM ditolak dan menjadi penandaan Moderasi `meowtype-tidak-wajar`. XP sumber `meowtype` (`sesi/<id>`) sebesar kenaikan nilai terbaik hari WIB, dibatasi per minggu Senin–Minggu WIB dan sepanjang waktu. Angka aturan dikirim server dari `data/meowtype.ts`, dan nilainya dihitung ulang server Next.js dari log ketikan (`lib/meowtype/scoring.ts`). XP MeowType masuk total XP, rank, dan leaderboard, tetapi tidak masuk materi, challenge, atau pengguna aktif di Laporan (`active_users_within`). `get_my_meowtype` memberi XP minggu ini, nilai terbaik hari ini, dan rekor per mode, bahasa, dan tingkat. Diuji `tests/db/meowtype.test.mjs`.
- `proxy.ts` membaca `maintenance_status` di setiap permintaan, disimpan di memori instance selama 15 detik (`MAINTENANCE_STATUS_TTL_MS`), termasuk untuk tamu. Selama Aktif, permintaan selain `/login`, `/maintenance`, dan `/auth/*` dijawab 503 berisi halaman maintenance dan header `Retry-After`, kecuali `maintenance_bypass()` benar. Perubahan jadwal oleh Admin paling lambat terlihat di server setelah 15 detik.
- Blog membaca `published_articles` di server sebagai tamu (`lib/blogDatabase.ts`, client tanpa sesi di `lib/supabase/public.ts`) lewat `unstable_cache` bertag `blog` dengan batas 1 jam, jadi pembaca tidak memicu kueri database. Admin menerbitkan lewat `admin_publish` dengan slug dari Server Action `blogSlugCandidate`, yang menghindari slug artikel file; bila ditolak `slug_sudah_dipakai`, kandidat berikutnya dicoba paling banyak 5 kali. Alur penuh Creator → Reviewer → Admin → blog diuji `tests/e2e/specs/content-full-flow.spec.ts`.
- Status pembayaran hanya ditulis webhook Midtrans lewat service role. Admin tidak bisa mengubahnya (FR-16 E).
- `audit_logs` tidak punya izin ubah atau hapus untuk siapa pun.
- Creator hanya mengubah konten miliknya pada status yang diizinkan. Reviewer hanya mengakses konten yang ditugaskan kepadanya (FR-15).
- Selama maintenance Aktif, fungsi server menolak permintaan selain dari Admin (FR-16 K).
- Setiap kebijakan diuji dengan dua akun uji yang saling mencoba membaca dan mengubah data pihak lain, terhadap database DEV.

## 7. Indeks utama

| Tabel | Indeks | Untuk |
|---|---|---|
| `profiles` | `username` (unik), `lower(email)` | Profil publik, pencarian Admin |
| `user_roles` | `(user_id, role)` unik | RLS dan pemeriksaan peran |
| `lessons` | `(course_id, position)`, `slug` unik per course | Daftar lesson, halaman lesson |
| `lesson_progress` | `(user_id, course_id)`, unik `(user_id, lesson_id)` | Progres course, mencegah XP ganda |
| `xp_transactions` | `(user_id, created_at desc)`, unik `(user_id, source_type, source_id)` | Riwayat XP, mencegah XP ganda (PRD 8.4) |
| `leaderboard_snapshots` | `(period, category, rank)` | Halaman leaderboard |
| `orders` | `(user_id, created_at desc)`, `(status, created_at)` | Riwayat, Admin, rekonsiliasi |
| `payments` | unik `midtrans_order_id` | Webhook idempoten |
| `user_entitlements` | `(user_id, product_id)` dengan kondisi aktif | Cek hak akses |
| `content_items` | `(author_id, status)`, `(status, submitted_at)`, `(reviewer_id, status)` | Konten Saya, antrean review |
| `notifications` | `(user_id, created_at desc)` | Lonceng dan halaman notifikasi |
| `email_outbox` | `(status, created_at)`, unik `(email_type, reference_id)` | Job pengiriman, cegah ganda |
| `audit_logs` | `(created_at desc)`, `(actor_id, created_at desc)`, `(action, created_at desc)` | Filter log |

## 8. Midtrans

1. **Membuat order:** server membuat `orders` berstatus `pending` dengan harga dari database, lalu meminta token Snap. Browser hanya menerima token dan `MIDTRANS_CLIENT_KEY`.
2. **Webhook** `app/api/payments/midtrans/route.ts` (Node runtime):
   - verifikasi `signature_key` = SHA512(`order_id` + `status_code` + `gross_amount` + Server Key);
   - cocokkan nominal dan order;
   - simpan event mentah ke `private.payment_webhook_events` dengan kunci unik agar event yang sama diproses sekali;
   - perbarui `payments` dan `orders`, beri hak akses, tulis notifikasi dan `email_outbox`, semuanya dalam satu transaksi.
3. **Halaman selesai bayar** hanya menampilkan status dari database. Redirect Midtrans tidak pernah memberi hak akses.
4. **Rekonsiliasi:** job terjadwal memanggil API status Midtrans untuk order `pending` yang lebih lama dari 15 menit dan order yang kedaluwarsa.
5. **Refund:** Admin mengajukan refund dengan alasan wajib. Server memanggil Refund API, mencatat `refunds`, mencabut hak akses terkait, dan menulis `audit_logs`.
   - ⚠️ Dukungan Refund API untuk QRIS dan Virtual Account perlu dikonfirmasi ke Midtrans. Untuk metode yang tidak didukung, refund dilakukan manual di dashboard Midtrans, lalu dicatat sebagai refund manual dengan bukti dan alasan.
6. **Test:** sandbox Midtrans, ditambah test webhook dengan signature salah, nominal salah, event ganda, dan urutan event terbalik.

## 9. Resend

- **Email akun** (verifikasi, reset password): Supabase Auth memakai SMTP kustom Resend, dengan template berbahasa Indonesia.
- **Email transaksi** (pembayaran berhasil, gagal, refund, klaim): aplikasi menulis ke `private.email_outbox` di transaksi yang sama dengan kejadiannya. Job mengirim lewat API Resend dengan percobaan ulang bertahap, lalu mencatat `provider_message_id` dan `sent_at`.
- **Webhook Resend** mencatat bounce dan komplain, lalu menghentikan pengiriman ke alamat tersebut.
- **Domain:** email dikirim dari subdomain khusus (mis. `mail.belajarautomation.com`) dengan SPF, DKIM, dan DMARC. Pengumuman massal nantinya memakai subdomain terpisah.
- **Kuota:** paket Free Resend kecil. Di awal, pengumuman hanya di dalam aplikasi; email pengumuman menyusul setelah paket dan reputasi pengirim siap.

## 10. Tahapan pembangunan

Antarmuka sudah memakai satu pintu data (`lib/content/repository.ts`). Setiap fase mengganti implementasi dummy dengan Supabase tanpa mengubah desain halaman. Modul yang masih langsung memakai localStorage (`lessonProgress`, `notifications`, `cart`, dan lainnya) dibungkus antarmuka lebih dulu.

| Minggu | Fase | Isi | Menggantikan |
|---|---|---|---|
| 1 | 2a. Fondasi | Project DEV dan UAT, `@supabase/ssr`, `proxy.ts`, migrasi, variabel lingkungan, RLS dasar | — |
| 2–3 | 2b. Auth | Email, verifikasi, reset, Google, `profiles`, `user_roles`, verifikasi dua langkah Admin, test RLS | Sesi dan akun demo |
| 4–5 | 3. Belajar | Tabel konten, skrip impor MDX, halaman statis dari database, progres lesson, penilaian kuis dan latihan di server, draf jawaban, akses premium | `data/courses`, `content/`, `lessonProgress`, `challengeAttempts`, `challengeDrafts` |
| 6 | 4. Gamifikasi | Ledger XP, ringkasan, rank, achievement, snapshot leaderboard, profil publik | Data dummy leaderboard dan profil |
| 7–9 | 6. Manajemen konten | Creator: buat, edit, hapus, kirim review, tarik kembali. Reviewer: catatan revisi, setujui. Admin: terbitkan, tarik, tugaskan reviewer, peran, kesepakatan Creator, nonaktifkan akun, katalog, produk, moderasi, pengumuman, maintenance di server, audit log. Upload gambar ke Storage, revalidasi halaman saat terbit. **Alur konten artikel sampai terbit selesai (Desember 2026)**; katalog course, pengumuman, maintenance, dan moderasi menyusul di Desember 2026; produk serta status roadmap dan latihan menyusul | Repository konten dummy, alur Google Docs |
| 10 | 7. Email dan notifikasi | Resend untuk email akun, `email_outbox`, notifikasi sistem dan konten | Notifikasi dummy |
| 11–13 | 5. Commerce | Produk, order, Midtrans sandbox, webhook, rekonsiliasi, refund, hak akses, klaim kredit, file berbayar, email transaksi | Keranjang, transaksi dummy, "Simulasi gateway" |
| 14 | 8. Kesiapan | UAT, test keamanan dan RLS, uji beban skenario stres, backup dan restore, monitoring | — |
| 15 | Rilis | Production dan cadangan waktu. Hanya jika merchant Midtrans sudah terverifikasi; jika belum, rilis mundur sampai siap (PRD FR-10) | — |

Pembayaran dikerjakan paling akhir. Sampai Fase 5, checkout di DEV tetap memakai simulasi pembayaran, dan pemberian hak akses premium hanya lewat Admin dengan alasan wajib dan audit log.

Setiap fase:
- Migrasi dan RLS ditulis lebih dulu.
- Test e2e dijalankan terhadap database DEV.
- Data dummy terkait baru dihapus setelah pengganti backend berfungsi dan lulus test.
- Laporan fase berisi fitur, file, migrasi, variabel lingkungan, setup manual, test, hasil, risiko, dan langkah berikutnya.

## 11. Risiko utama

| Fase | Risiko | Mitigasi |
|---|---|---|
| 2 | Sesi SSR salah konfigurasi, RLS bocor | Test lintas akun, review kebijakan per tabel |
| 3 | Isi konten berbeda antara repo dan database | Skrip impor idempoten per slug, pemeriksaan `check:*` dijalankan pada hasil impor |
| 4 | XP ganda, beban leaderboard | Unik per sumber XP, snapshot berkala |
| 5 | Webhook hilang atau ganda, refund QRIS/VA, verifikasi merchant lama | Event idempoten, rekonsiliasi, daftar merchant sejak awal |
| 7 | Email masuk spam, kuota Free | SPF/DKIM/DMARC, subdomain khusus, pengumuman di aplikasi dulu |
| 8 | Waktu habis untuk temuan keamanan | Keamanan diuji di setiap fase, bukan hanya di akhir |

## 12. Yang perlu disiapkan pemilik

1. Organisasi Supabase, project DEV dan UAT (Free, region Singapura), lalu project Production (Pro) menjelang Fase 8. Tentukan pemegang akses Owner.
2. Project Google Cloud untuk login Google: layar persetujuan OAuth, Client ID dan Secret, alamat redirect DEV, UAT, dan Production (PRD 4.5).
3. Pendaftaran merchant Midtrans sejak awal, karena rilis menunggu verifikasinya, serta konfirmasi dukungan refund untuk QRIS dan Virtual Account. Akun sandbox sudah cukup untuk pengembangan Fase 5.
4. Akun Resend dan akses DNS domain untuk SPF, DKIM, dan DMARC.
5. Pengisian semua nilai rahasia di Vercel dan dashboard vendor.
