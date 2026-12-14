// DATA DUMMY — hapus sebelum rilis.
// Angka contoh Dashboard Admin untuk bagian yang belum punya data asli: transaksi (pembayaran
// belum dibangun). Tampil di DEV dan UAT dengan label "Data contoh" (keputusan pemilik), tidak
// pernah di Production.
export const ADMIN_DASHBOARD_SAMPLE = {
  transactionsToday: 7,
  pendingPayments: 2,
  refundRequests: 1,
} as const;
