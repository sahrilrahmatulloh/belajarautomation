# Mockup yang Disetujui

**Mockup adalah acuan visual. Jika berbeda dengan docs/PRD.md, PRD yang berlaku.**

Aturan penyimpanan ada di PRD Bagian 13.2: hanya mockup yang sudah disetujui yang disimpan di sini, dalam format WebP terkompresi dengan nama file per fitur. Jika desain berubah, mockup lama diganti atau dihapus.

Menambah mockup: simpan PNG di folder ini dengan nama fiturnya, lalu jalankan `npm run optimize:images -- mockups`. File PNG diubah menjadi WebP dan yang aslinya dihapus.

| Nama file | Fitur | Bagian PRD terkait | Tanggal disetujui | Perbedaan yang diketahui terhadap PRD |
|---|---|---|---|---|
| `creator-mode.webp` | Mode Creator: Konten Saya, Buat Artikel, Catatan Revisi, Sisipkan Video YouTube, Upload Gambar | FR-15, FR-02 bagian G | perlu diisi pemilik | Lihat di bawah |
| `profil.webp` | Profil Pengguna: banner dengan tombol aksi, tab Ringkasan | FR-13 | 2026-11-12 | Lihat di bawah |
| `playground.webp` | MeowType: layar pilihan, bermain, dan hasil (gelap, terang, mobile) | FR-04 B | 2026-12-17 | Lihat di bawah |

## Perbedaan `profil.webp`

- Header aplikasi yang sudah ada tetap dipakai, termasuk ikon pengatur tema terang/gelap yang tidak tampil di mockup.
- Rank di banner dan kartu Progress Rank memakai emblem tameng dengan warna identitas rank (FR-05). Di mockup, ikon rank di banner berupa garis dan kedua tameng di Progress Rank berwarna biru yang sama.
- Label kartu statistik mengikuti dashboard: "Materi Selesai", "Challenge Selesai", "Achievement", dan "Total XP" (mockup: "Total Materi", "Total Challenge", "Total Achievement").
- Mockup hanya menampilkan mode gelap; mode terang memakai tata letak yang sama dengan warna brand (Bagian 15).
- Mockup menampilkan profil sendiri. Profil publik memakai banner yang sama tanpa ikon pensil di avatar dan tanpa tombol aksi (FR-13).
- Banner pada mockup adalah tema Padang Rumput; banner mengikuti tema aktif pengguna.
- Kucing 3D di sisi kanan banner pada mockup tidak diterapkan. Konsepnya sedang dirancang ulang, dan banner hanya menampilkan avatar aktif (PRD v2.45, FR-12).
- Ringkasan pada mockup memuat kartu statistik; sejak PRD v2.46 Ringkasan profil sendiri hanya berisi empat kartu berukuran sama (Progres XP, Achievement, Progress Rank, Aktivitas Terbaru) (FR-13).
- Di layar kecil tombol aksi banner diringkas ke dalam tombol menu (PRD v2.46, FR-13); mockup hanya menampilkan desktop.

## Perbedaan `playground.webp`

- Teks "Playground" pada mockup dibaca sebagai "MeowType" (PRD v2.72, FR-04 B). Ikon banner dan menu sidebar memakai ikon keyboard.
- Nomor baris kode berurutan satu kali per baris. Mockup menampilkan nomor ganda ("2" lalu "3" dua kali), yang tidak diikuti.
- Lingkaran waktu berwarna biru sampai 10 detik terakhir, lalu merah (FR-04 B). Di mockup lingkaran sudah merah pada 0:50. Alert "Sisa waktu 1 menit" tampil sebagai alert aplikasi di atas layar.
- Maskot di layar hasil adalah kucing putih yang senang tanpa mahkota atau elemen yang menyerupai identitas rank (FR-04 B). Mahkota pada mockup tidak diikuti.
- Ikon keranjang di header memakai ikon yang sudah ada di aplikasi; ikon keranjang di mockup tidak konsisten antarlayar.
- Kotak keterangan "Ketik setepat mungkin..." di bawah layar pilihan dipindah ke popup (i) banner, karena keterangan fitur hanya ada di popup (PRD Bagian 15, banner sampul). Layar bermain tetap menampilkan "Tempel (paste) dinonaktifkan." sesuai FR-04 B.
- Langkah bernomor "1 Mode · 2 Bahasa · 3 Tingkat" pada mockup kecil diganti judul bagian "Pilih Mode", "Pilih Bahasa", dan "Pilih Tingkat Kesulitan" seperti mockup desktop.
- Tamu melihat ajakan "Masuk untuk menyimpan hasil dan mendapat XP" sebagai ganti kartu XP minggu ini dan rekor pribadi (FR-04 B); mockup hanya menampilkan akun yang sudah login.

## Perbedaan `creator-mode.webp`

- Mockup Creator dibangun **setelah backend tersedia**. Belum diimplementasikan sekarang.
- Header aplikasi yang sudah ada tetap dipakai, termasuk ikon pengatur tema terang/gelap yang tidak tampil di mockup.
- "Sudah diperbaiki" adalah tanda dari Creator. Catatan baru selesai setelah Reviewer mengonfirmasi.
- Badge status memakai satu komponen yang sama di semua halaman, dengan kontras minimal 4,5:1.
- Ikon kecil di samping nama channel pada kartu video mirip badge verified, yang ditolak PRD. Tampilkan nama channel saja, sesuai FR-02 bagian G.
- Mockup hanya memuat kartu video di dalam editor. Tampilan kartu setelah diputar dan kartu video yang tidak bisa di-embed mengikuti FR-02 bagian G.
