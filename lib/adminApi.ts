"use client";

import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { MembershipTier } from "@/types/Membership";

// Pemanggil fungsi Admin di database (PRD FR-16 C, D, E). Hak akses diperiksa di database:
// hanya Admin dengan sesi verifikasi dua langkah (aal2). Setiap aksi dicatat di log Admin.

export interface AdminUserRow {
  user_id: string;
  display_name: string;
  username: string | null;
  email: string;
  total_xp: number;
  tier: MembershipTier;
  roles: string[];
  status: "active" | "deactivated";
  created_at: string;
}

export interface AdminMembershipGrant {
  id: number;
  tier: "pro" | "premium";
  source: "manual" | "payment";
  reason: string;
  starts_at: string;
  ends_at: string | null;
  revoked_at: string | null;
  revoke_reason: string | null;
}

// Peran yang dikelola Admin (PRD FR-16 C). Peran pelajar dimiliki semua akun dan tidak bisa diubah.
export type ManagedRole = "creator" | "reviewer" | "admin";
export type RoleChange = "tambah" | "cabut";

export interface AdminRoleEvent {
  action: RoleChange;
  role: ManagedRole;
  reason: string;
  admin_name: string | null;
  created_at: string;
}

export interface AdminCreatorAgreement {
  id: number;
  signed_on: string;
  document: string;
  recorded_by_name: string | null;
  created_at: string;
}

export interface AdminUserDetail extends Omit<AdminUserRow, "roles"> {
  roles: string[];
  lessons_completed: number;
  challenges_completed: number;
  xp_corrections: { amount: number; reason: string; created_at: string }[];
  memberships: AdminMembershipGrant[];
  role_history: AdminRoleEvent[];
  agreements: AdminCreatorAgreement[];
}

export interface AdminDashboardStats {
  total_users: number;
  new_users_7d: number;
  active_users: number;
  memberships: { pro: number; premium: number };
  total_xp: number;
  // Akun dengan penandaan Moderasi yang masih terbuka (PRD FR-16 A, D).
  flagged_accounts: number;
  // Konten per status (tanpa versi yang sudah digantikan), Menunggu Review tanpa Reviewer, dan
  // yang menunggu lebih dari 3 hari.
  content_by_status: Record<"draf" | "menunggu-review" | "perlu-revisi" | "disetujui" | "terbit", number>;
  unassigned_review: number;
  long_waiting_review: number;
  // Jumlah pengguna per rank, urut sama dengan RANKS di data/ranks.ts.
  rank_counts: number[];
  recent_actions: { action: string; reason: string | null; created_at: string; target_name: string | null; admin_name: string | null }[];
}

// Satu baris Log Aktivitas Admin (PRD FR-16 J). details berisi rincian sesuai jenis aksi.
export interface AdminAuditEntry {
  id: number;
  action: string;
  reason: string | null;
  details: Record<string, unknown>;
  created_at: string;
  admin_id: string | null;
  admin_name: string | null;
  target_user: string | null;
  target_name: string | null;
  target_username: string | null;
}

export interface AdminAuditLogPage {
  total: number;
  page_size: number;
  rows: AdminAuditEntry[];
  admins: { id: string; name: string | null }[];
}

export interface AdminAuditLogFilters {
  query: string;
  adminId: string;
  action: string;
  from: string;
  to: string;
  page: number;
}

// Pengumuman Admin (PRD FR-16 H). Peran pelajar disimpan sebagai "student" di database.
export type AnnouncementTargetType = "semua" | "membership" | "peran";
export type AnnouncementMode = "draf" | "kirim" | "jadwal";

export interface AdminAnnouncement {
  id: string;
  title: string;
  body: string;
  href: string;
  group: "content" | "system";
  target_type: AnnouncementTargetType;
  target_value: string | null;
  status: "draf" | "terjadwal" | "terkirim" | "dibatalkan";
  scheduled_at: string | null;
  sent_at: string | null;
  created_by: string | null;
  created_by_name: string | null;
  created_at: string;
}

// Jumlah akun aktif per target, untuk perkiraan penerima.
export type AnnouncementAudience = Record<"semua" | MembershipTier | "student" | "creator" | "reviewer" | "admin", number>;

export interface AdminAnnouncementsData {
  rows: AdminAnnouncement[];
  audience: AnnouncementAudience;
}

export interface AnnouncementDraft {
  title: string;
  body: string;
  href: string;
  group: "content" | "system";
  targetType: AnnouncementTargetType;
  targetValue: string | null;
  // ISO; hanya untuk mode jadwal.
  scheduledAt: string | null;
}

// Mode Maintenance (PRD FR-16 K). Tahap dihitung dari waktu (lib/maintenanceRules).
export interface AdminMaintenanceWindow {
  id: string;
  start_at: string;
  estimated_end_at: string;
  prep_minutes: number;
  message: string;
  status: "terjadwal" | "selesai" | "dibatalkan";
  created_by: string | null;
  created_by_name: string | null;
  created_at: string;
  ended_at: string | null;
  ended_by_name: string | null;
}

export interface MaintenanceDraft {
  startAt: string;
  estimatedEndAt: string;
  prepMinutes: number;
  message: string;
}

// Moderasi (PRD FR-16 D): penandaan otomatis dan tindakan Admin.
export type ModerationReason = "lonjakan-xp" | "lesson-terlalu-cepat" | "meowtype-tidak-wajar";
export type ModerationStatus = "terbuka" | "diabaikan" | "ditangani";

export interface ModerationThresholds {
  daily_xp: number;
  lesson_gap_seconds: number;
  fast_lessons: number;
}

export interface AdminModerationFlag {
  id: number;
  user_id: string;
  user_name: string | null;
  username: string | null;
  total_xp: number;
  hidden_from_leaderboard: boolean;
  reason: ModerationReason;
  flag_day: string;
  // meowtype-tidak-wajar: wpm dan max_wpm dari sesi MeowType yang ditandai (PRD FR-04 B).
  detail: { xp?: number; lessons?: number; avg_seconds?: number; wpm?: number; max_wpm?: number };
  status: ModerationStatus;
  created_at: string;
  resolved_at: string | null;
}

export interface AdminModerationData {
  thresholds: ModerationThresholds;
  flags: AdminModerationFlag[];
}

export interface AdminModerationAction {
  id: number;
  kind: "abaikan" | "koreksi-xp" | "sembunyikan" | "tampilkan";
  reason: string | null;
  amount: number | null;
  created_at: string;
  flag_reason: ModerationReason | null;
  admin_name: string | null;
}

export interface AdminModerationHistory {
  hidden_from_leaderboard: boolean;
  actions: AdminModerationAction[];
}

const MESSAGES: Record<string, string> = {
  bukan_admin: "Sesi Admin belum terverifikasi. Muat ulang halaman lalu masukkan kode authenticator.",
  alasan_wajib: "Alasan wajib diisi, minimal 5 karakter.",
  jumlah_tidak_valid: "Jumlah XP harus berupa angka selain 0, maksimal 100.000.",
  xp_negatif: "Koreksi ditolak karena total XP akan kurang dari 0.",
  pengguna_tidak_ditemukan: "Pengguna tidak ditemukan.",
  tier_tidak_valid: "Pilih paket Pro atau Premium.",
  durasi_tidak_valid: "Durasi harus antara 1 hari dan 10 tahun.",
  tidak_ada_membership_manual: "Pengguna ini tidak punya membership manual yang masih berlaku.",
  peran_tidak_valid: "Pilih peran Creator, Reviewer, atau Admin.",
  peran_sudah_ada: "Pengguna ini sudah memiliki peran tersebut. Muat ulang halaman.",
  peran_tidak_ada: "Pengguna ini tidak memiliki peran tersebut. Muat ulang halaman.",
  admin_terakhir: "Peran Admin tidak bisa dicabut karena ini Admin terakhir.",
  isian_tidak_valid: "Isian tidak valid. Muat ulang halaman lalu coba lagi.",
  bukan_creator_target: "Kesepakatan hanya bisa dicatat untuk pengguna berperan Creator.",
  tanggal_tidak_valid: "Tanggal kesepakatan wajib diisi dan tidak boleh melewati hari ini.",
  dokumen_wajib: "Tautan atau keterangan dokumen wajib diisi, maksimal 500 karakter.",
  judul_wajib: "Judul pengumuman wajib diisi.",
  isi_wajib: "Isi pengumuman wajib diisi.",
  teks_terlalu_panjang: "Judul maksimal 120 karakter dan isi maksimal 1.000 karakter.",
  tautan_tidak_valid: "Tautan tujuan harus halaman internal yang tersedia, mis. /learn.",
  target_tidak_valid: "Pilih target pengumuman.",
  jadwal_wajib: "Waktu kirim wajib diisi.",
  jadwal_lewat: "Waktu kirim harus di masa depan.",
  pengumuman_tidak_ditemukan: "Pengumuman tidak ditemukan. Muat ulang halaman.",
  bukan_draf: "Hanya draf yang dapat diubah. Muat ulang halaman.",
  bukan_terjadwal: "Hanya pengumuman terjadwal yang dapat dibatalkan.",
  sudah_terkirim: "Pengumuman ini sudah terkirim karena waktu jadwalnya sudah lewat.",
  persiapan_tidak_valid: "Lama Persiapan harus 5, 10, 20, 30, atau 60 menit.",
  mulai_wajib: "Waktu mulai wajib diisi.",
  mulai_terlalu_cepat: "Waktu mulai paling cepat saat ini ditambah lama Persiapan.",
  selesai_tidak_valid: "Perkiraan selesai harus setelah waktu mulai.",
  pesan_wajib: "Pesan untuk pengguna wajib diisi, maksimal 500 karakter.",
  maintenance_tidak_ditemukan: "Jadwal maintenance tidak ditemukan. Muat ulang halaman.",
  maintenance_sudah_berakhir: "Jadwal ini sudah selesai atau dibatalkan. Muat ulang halaman.",
  maintenance_aktif: "Maintenance yang sedang Aktif tidak dapat diubah atau dibatalkan. Akhiri maintenance bila perbaikan selesai.",
  maintenance_sudah_dijadwalkan: "Sudah ada maintenance yang dijadwalkan. Ubah atau batalkan jadwal itu lebih dulu.",
  maintenance_belum_aktif: "Hanya maintenance yang sedang Aktif yang dapat diakhiri.",
  penandaan_tidak_ditemukan: "Penandaan tidak ditemukan. Muat ulang halaman.",
  penandaan_sudah_ditutup: "Penandaan ini sudah ditutup. Muat ulang halaman.",
  sudah_disembunyikan: "Akun ini sudah disembunyikan dari leaderboard.",
  sudah_tampil: "Akun ini sudah tampil di leaderboard.",
};

const FALLBACK = "Perubahan belum tersimpan. Coba lagi beberapa saat lagi.";

export type AdminResult<T> = { ok: true; data: T } | { ok: false; message: string };

// Laporan (PRD FR-16 I). Rentang memakai tanggal WIB; pengguna aktif selalu dari saat ini.
export interface AdminReportData {
  new_users: number;
  active_7d: number;
  active_30d: number;
  courses: { course_slug: string; started: number; completed: number }[];
  published: { id: number; content_id: string; title: string | null; type: string; published_at: string }[];
}

async function call<T>(fn: string, args: Record<string, unknown>): Promise<AdminResult<T>> {
  const client = getSupabaseBrowserClient();
  if (!client) return { ok: false, message: FALLBACK };
  const { data, error } = await client.rpc(fn, args);
  if (error) return { ok: false, message: MESSAGES[error.message] ?? FALLBACK };
  return { ok: true, data: data as T };
}

export const adminApi = {
  dashboardStats: (rankThresholds: number[]) => call<AdminDashboardStats>("admin_dashboard_stats", { p_rank_thresholds: rankThresholds }),
  searchUsers: (query: string) => call<AdminUserRow[]>("admin_search_users", { p_query: query }),
  getUser: (userId: string) => call<AdminUserDetail>("admin_get_user", { p_user: userId }),
  adjustXp: (userId: string, amount: number, reason: string) =>
    call<number>("admin_adjust_xp", { p_user: userId, p_amount: amount, p_reason: reason }),
  grantMembership: (userId: string, tier: "pro" | "premium", days: number | null, reason: string) =>
    call<{ tier: MembershipTier; ends_at: string | null }>("admin_grant_membership", { p_user: userId, p_tier: tier, p_days: days, p_reason: reason }),
  revokeMembership: (userId: string, reason: string) => call<MembershipTier>("admin_revoke_membership", { p_user: userId, p_reason: reason }),
  setRole: (userId: string, role: ManagedRole, action: RoleChange, reason: string) =>
    call<string[]>("admin_set_role", { p_user: userId, p_role: role, p_action: action, p_reason: reason }),
  auditLog: (filters: AdminAuditLogFilters) =>
    call<AdminAuditLogPage>("admin_audit_log", {
      p_query: filters.query,
      p_admin: filters.adminId || null,
      p_action: filters.action || null,
      p_from: filters.from || null,
      p_to: filters.to || null,
      p_page: filters.page,
    }),
  announcements: () => call<AdminAnnouncementsData>("admin_announcements", {}),
  saveAnnouncement: (id: string | null, draft: AnnouncementDraft, mode: AnnouncementMode) =>
    call<AdminAnnouncement>("admin_save_announcement", {
      p_id: id,
      p_title: draft.title,
      p_body: draft.body,
      p_href: draft.href,
      p_group: draft.group,
      p_target_type: draft.targetType,
      p_target_value: draft.targetValue,
      p_mode: mode,
      p_scheduled_at: mode === "jadwal" ? draft.scheduledAt : null,
    }),
  cancelAnnouncement: (id: string) => call<AdminAnnouncement>("admin_cancel_announcement", { p_id: id }),
  maintenanceWindows: () => call<AdminMaintenanceWindow[]>("admin_maintenance_windows", {}),
  saveMaintenance: (id: string | null, draft: MaintenanceDraft, reason: string, notice: { title: string; body: string }) =>
    call<AdminMaintenanceWindow>("admin_save_maintenance", {
      p_id: id,
      p_start_at: draft.startAt,
      p_estimated_end_at: draft.estimatedEndAt,
      p_prep_minutes: draft.prepMinutes,
      p_message: draft.message,
      p_reason: reason,
      p_notice_title: notice.title,
      p_notice_body: notice.body,
    }),
  cancelMaintenance: (id: string, reason: string, notice: { title: string; body: string }) =>
    call<AdminMaintenanceWindow>("admin_cancel_maintenance", { p_id: id, p_reason: reason, p_notice_title: notice.title, p_notice_body: notice.body }),
  endMaintenance: (id: string, reason: string) => call<AdminMaintenanceWindow>("admin_end_maintenance", { p_id: id, p_reason: reason }),
  moderation: () => call<AdminModerationData>("admin_moderation", {}),
  report: (from: string, to: string) => call<AdminReportData>("admin_report", { p_from: from || null, p_to: to || null }),
  moderationHistory: (userId: string) => call<AdminModerationHistory>("admin_moderation_history", { p_user: userId }),
  ignoreFlag: (flagId: number) => call<{ id: number; status: ModerationStatus }>("admin_ignore_flag", { p_flag: flagId }),
  correctFlagXp: (flagId: number, amount: number, reason: string) => call<number>("admin_moderation_correct_xp", { p_flag: flagId, p_amount: amount, p_reason: reason }),
  setLeaderboardHidden: (userId: string, hidden: boolean, reason: string, flagId: number | null = null) =>
    call<boolean>("admin_set_leaderboard_hidden", { p_user: userId, p_hidden: hidden, p_reason: reason, p_flag: flagId }),
  recordAgreement: (userId: string, signedOn: string, document: string) =>
    call<AdminCreatorAgreement>("admin_record_agreement", { p_user: userId, p_signed_on: signedOn, p_document: document }),
};

export const ADMIN_ACTION_LABEL: Record<string, string> = {
  xp_correction: "Koreksi XP",
  membership_grant: "Beri membership",
  membership_revoke: "Cabut membership",
  role_add: "Tambah peran",
  role_remove: "Cabut peran",
  creator_agreement: "Catat kesepakatan Creator",
  content_assign_reviewer: "Tugaskan Reviewer",
  content_publish: "Terbitkan konten",
  content_takedown: "Tarik konten dari website",
  catalog_course_update: "Ubah katalog course",
  catalog_item_update: "Ubah status roadmap atau latihan",
  announcement_draft: "Simpan draf pengumuman",
  announcement_send: "Kirim pengumuman",
  announcement_schedule: "Jadwalkan pengumuman",
  announcement_cancel: "Batalkan pengumuman",
  maintenance_schedule: "Jadwalkan maintenance",
  maintenance_update: "Ubah jadwal maintenance",
  maintenance_cancel: "Batalkan maintenance",
  maintenance_end: "Akhiri maintenance",
  moderation_ignore: "Abaikan penandaan",
  moderation_hide: "Sembunyikan dari leaderboard",
  moderation_show: "Tampilkan kembali di leaderboard",
};

export const TIER_LABEL: Record<MembershipTier, string> = { basic: "Basic", pro: "Pro", premium: "Premium" };

const ANNOUNCEMENT_ROLE_LABEL: Record<string, string> = { student: "Pelajar", creator: "Creator", reviewer: "Reviewer", admin: "Admin" };

export const MODERATION_REASON_LABEL: Record<ModerationReason, string> = { "lonjakan-xp": "Lonjakan XP harian", "lesson-terlalu-cepat": "Lesson terlalu cepat", "meowtype-tidak-wajar": "Hasil MeowType tidak wajar" };

// Rincian penandaan dalam kalimat, mis. "Mendapat 650 XP dalam sehari (batas 500 XP)."
export function moderationDetail(reason: ModerationReason, detail: AdminModerationFlag["detail"], thresholds: ModerationThresholds) {
  const format = (value: number) => new Intl.NumberFormat("id-ID").format(value);
  if (reason === "meowtype-tidak-wajar") return `Hasil MeowType ${format(detail.wpm ?? 0)} WPM (batas ${format(detail.max_wpm ?? 0)} WPM), tanpa XP.`;
  if (reason === "lonjakan-xp") return `Mendapat ${format(detail.xp ?? 0)} XP dalam sehari (batas ${format(thresholds.daily_xp)} XP).`;
  return `${detail.lessons ?? 0} lesson berturut-turut selesai rata-rata ${detail.avg_seconds ?? 0} detik sekali (batas ${thresholds.lesson_gap_seconds} detik).`;
}

export function announcementTargetLabel(type: string, value: string | null) {
  if (type === "membership") return `Membership ${TIER_LABEL[value as MembershipTier] ?? value}`;
  if (type === "peran") return `Peran ${ANNOUNCEMENT_ROLE_LABEL[value ?? ""] ?? value}`;
  return "Semua pengguna";
}
