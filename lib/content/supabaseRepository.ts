"use client";

import type { SupabaseClient } from "@supabase/supabase-js";

import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { ContentItem, ContentNode, ContentStatusId, ReviewNote, StatusEvent } from "@/types/ContentWorkflow";

import { blogSlugCandidate, revalidateBlog } from "./blogActions";
import { prepareImageBlob } from "./imageUpload";
import { ContentRepository, ContentRuleError } from "./repository";

// Repository alur konten untuk akun sungguhan (Panduan Backend Konten B5). Data dibaca dari tabel
// yang dijaga RLS, dan semua perubahan lewat fungsi database (RPC) yang memeriksa peran, pemilik,
// dan status. Bagian yang belum punya backend (transaksi, produk, dan lainnya) tetap memakai
// repository dummy (Panduan B9). Pengumuman dan maintenance akun sungguhan memakai lib/adminApi.ts.

export const CONTENT_IMAGE_BUCKET = "content-images";

// Kode error dari fungsi database (Panduan B4), diterjemahkan untuk pengguna.
const MESSAGES: Record<string, string> = {
  tidak_login: "Sesi berakhir. Silakan masuk kembali.",
  akun_tidak_aktif: "Akun kamu tidak aktif.",
  bukan_creator: "Akun kamu belum memiliki peran Creator. Peran berlaku setelah masuk kembali.",
  bukan_reviewer: "Akun kamu belum memiliki peran Reviewer.",
  bukan_admin: "Sesi Admin belum terverifikasi.",
  konten_tidak_ditemukan: "Konten tidak ditemukan.",
  bukan_pemilik: "Kamu hanya dapat mengubah konten milikmu sendiri.",
  status_tidak_sesuai: "Aksi ini tidak berlaku untuk status konten saat ini. Muat ulang halaman.",
  kolom_wajib_kosong: "Lengkapi judul, ringkasan, kategori, sampul, dan isi sebelum mengirim.",
  checklist_belum_lengkap: "Centang seluruh checklist sebelum mengirim.",
  isian_tidak_valid: "Isian tidak valid. Periksa kembali isianmu.",
  video_tidak_valid: "Video tidak valid. Maksimal 3 video YouTube.",
  isi_terlalu_besar: "Isi artikel terlalu besar. Maksimal 512 KB.",
  catatan_belum_diperbaiki: "Tandai semua catatan sebagai sudah diperbaiki sebelum mengirim ulang.",
  catatan_tidak_ditemukan: "Catatan tidak ditemukan.",
  catatan_sudah_selesai: "Catatan ini sudah selesai.",
  pernah_terbit: "Konten yang pernah terbit tidak dapat dihapus.",
  revisi_sudah_ada: "Konten ini sudah punya revisi yang sedang dikerjakan.",
  konten_sendiri: "Kamu tidak dapat me-review tulisanmu sendiri.",
  sudah_ditugaskan: "Konten ini sudah diambil Reviewer lain. Muat ulang antrean.",
  bukan_reviewer_konten: "Konten ini tidak ditugaskan kepadamu.",
  catatan_kosong: "Isi catatan wajib diisi.",
  bagian_wajib: "Pilih bagian atau video untuk catatan ini.",
  catatan_sudah_dikirim: "Catatan yang sudah dikirim ke Creator tidak dapat dihapus.",
  catatan_baru_wajib: "Tambahkan minimal satu catatan baru sebelum meminta revisi.",
  bukan_reviewer_target: "Pengguna yang dipilih tidak memiliki peran Reviewer.",
  kesepakatan_belum_ada: "Creator belum punya kesepakatan tercatat. Catat kesepakatan dulu di detail pengguna.",
  slug_tidak_valid: "Alamat artikel tidak valid. Periksa judul konten.",
  slug_sudah_dipakai: "Alamat artikel sudah dipakai artikel lain. Ubah judul lalu coba lagi.",
  alasan_wajib: "Alasan wajib diisi, minimal 5 karakter.",
};

const FALLBACK = "Perubahan belum tersimpan. Coba lagi beberapa saat lagi.";

// Nama tampilan bisa kosong, mis. akun yang dibuat dari dashboard Supabase. Potongan id membuat
// beberapa akun tanpa nama tetap bisa dibedakan, mis. di pilihan Reviewer.
function personName(displayName: string | null, id: string) {
  return displayName?.trim() || `Tanpa nama (${id.slice(0, 4)})`;
}

const MAX_SLUG_ATTEMPTS = 5;

interface AgreementRow {
  id: number;
  user_id: string;
  signed_on: string;
  document: string;
  recorded_by: string | null;
  created_at: string;
}

interface ContentRow {
  id: string;
  slug: string | null;
  type: "artikel";
  judul: string;
  ringkasan: string;
  kategori: string;
  sampul_path: string;
  ajakan: ContentItem["ajakan"];
  sumber: ContentItem["sumber"];
  body: ContentNode;
  videos: ContentItem["videos"];
  author_id: string;
  reviewer_id: string | null;
  status: ContentStatusId;
  submission_count: number;
  revision_of: string | null;
  superseded_at: string | null;
  submitted_at: string | null;
  created_at: string;
  updated_at: string;
}

interface NoteRow {
  id: string;
  content_id: string;
  kind: ReviewNote["kind"];
  anchor: string | null;
  isi: string;
  reviewer_id: string | null;
  round: number;
  released: boolean;
  creator_reply: string;
  marked_fixed: boolean;
  resolved: boolean;
  created_at: string;
}

interface EventRow {
  id: number;
  content_id: string;
  action: StatusEvent["action"];
  from_status: ContentStatusId | null;
  to_status: ContentStatusId;
  actor_id: string | null;
  target_user_id: string | null;
  reason: string | null;
  created_at: string;
}

function client(): SupabaseClient {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) throw new ContentRuleError(FALLBACK);
  return supabase;
}

function fail(error: { message: string } | null): never {
  throw new ContentRuleError((error && MESSAGES[error.message]) ?? FALLBACK);
}

// Sampul disimpan sebagai path di bucket (mis. <user>/<konten>/sampul.webp); aplikasi memakai
// alamat publiknya.
function publicUrl(path: string) {
  if (!path || /^(https?:|data:)/.test(path)) return path;
  return client().storage.from(CONTENT_IMAGE_BUCKET).getPublicUrl(path).data.publicUrl;
}

function storagePath(url: string | undefined) {
  if (!url) return url;
  const marker = `/storage/v1/object/public/${CONTENT_IMAGE_BUCKET}/`;
  const index = url.indexOf(marker);
  return index === -1 ? url : decodeURIComponent(url.slice(index + marker.length));
}

export function toContentItem(row: ContentRow): ContentItem {
  return {
    id: row.id,
    type: row.type,
    judul: row.judul,
    ringkasan: row.ringkasan,
    kategori: row.kategori,
    sampul: publicUrl(row.sampul_path),
    ajakan: row.ajakan,
    sumber: row.sumber ?? [],
    body: row.body,
    videos: row.videos ?? [],
    authorId: row.author_id,
    reviewerId: row.reviewer_id,
    status: row.status,
    submissionCount: row.submission_count,
    revisionOf: row.revision_of,
    publicPath: row.status === "terbit" && row.slug ? `/blog/${row.slug}` : null,
    submittedAt: row.submitted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toNote(row: NoteRow): ReviewNote {
  return {
    id: row.id,
    contentId: row.content_id,
    kind: row.kind,
    anchor: row.anchor,
    isi: row.isi,
    reviewerId: row.reviewer_id ?? "",
    round: row.round,
    released: row.released,
    creatorReply: row.creator_reply,
    markedFixed: row.marked_fixed,
    resolved: row.resolved,
    createdAt: row.created_at,
  };
}

function toEvent(row: EventRow): StatusEvent {
  return {
    id: String(row.id),
    contentId: row.content_id,
    action: row.action,
    from: row.from_status,
    to: row.to_status,
    actorId: row.actor_id ?? "",
    targetUserId: row.target_user_id,
    alasan: row.reason,
    at: row.created_at,
  };
}

// Isian draf ke format fungsi database: sampul berupa path, hanya kolom yang dikirim.
function toInput(input: Parameters<ContentRepository["updateDraft"]>[2]) {
  const payload: Record<string, unknown> = { ...input };
  if ("sampul" in input) payload.sampul = storagePath(input.sampul) ?? "";
  return payload;
}

export function createSupabaseRepository(fallback: ContentRepository): ContentRepository {
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((listener) => listener());

  async function rpc<T>(fn: string, args: Record<string, unknown>) {
    const { data, error } = await client().rpc(fn, args);
    if (error) fail(error);
    emit();
    return data as T;
  }

  return {
    ...fallback,

    // Perubahan data dummy (mis. transaksi) tetap diteruskan ke pendengar.
    subscribe(listener) {
      listeners.add(listener);
      const unsubscribeFallback = fallback.subscribe(listener);
      return () => {
        listeners.delete(listener);
        unsubscribeFallback();
      };
    },

    // Hanya nama tampilan Creator dan Reviewer pada konten yang boleh dibaca (content_people).
    async listContentPeople() {
      const { data, error } = await client().rpc("content_people");
      if (error) fail(error);
      return (data as { user_id: string; display_name: string | null }[]).map((row) => ({ id: row.user_id, name: personName(row.display_name, row.user_id) }));
    },

    async listContents() {
      const { data, error } = await client().from("content_items").select("*").is("superseded_at", null).order("updated_at", { ascending: false });
      if (error) fail(error);
      return (data as ContentRow[]).map(toContentItem);
    },

    async getContent(contentId) {
      const { data, error } = await client().from("content_items").select("*").eq("id", contentId).maybeSingle();
      if (error) fail(error);
      return data ? toContentItem(data as ContentRow) : null;
    },

    async listNotes(contentId) {
      const { data, error } = await client().from("content_review_notes").select("*").eq("content_id", contentId).order("created_at");
      if (error) fail(error);
      return (data as NoteRow[]).map(toNote);
    },

    async listAllNotes() {
      const { data, error } = await client().from("content_review_notes").select("*").order("created_at");
      if (error) fail(error);
      return (data as NoteRow[]).map(toNote);
    },

    async listStatusEvents(contentId) {
      let query = client().from("content_status_events").select("*").order("id");
      if (contentId) query = query.eq("content_id", contentId);
      const { data, error } = await query;
      if (error) fail(error);
      return (data as EventRow[]).map(toEvent);
    },

    // Creator
    createDraft: async (_actorId, input) => toContentItem(await rpc<ContentRow>("content_create_draft", { p_input: toInput(input) })),
    updateDraft: async (_actorId, contentId, input) => toContentItem(await rpc<ContentRow>("content_update_draft", { p_id: contentId, p_input: toInput(input) })),
    deleteDraft: async (_actorId, contentId) => {
      await rpc<null>("content_delete_draft", { p_id: contentId });
    },
    submitForReview: async (_actorId, contentId, checklist) => toContentItem(await rpc<ContentRow>("content_submit", { p_id: contentId, p_checklist: checklist })),
    withdraw: async (_actorId, contentId) => toContentItem(await rpc<ContentRow>("content_withdraw", { p_id: contentId })),
    resubmit: async (_actorId, contentId) => toContentItem(await rpc<ContentRow>("content_resubmit", { p_id: contentId })),
    replyToNote: async (_actorId, noteId, reply) => toNote(await rpc<NoteRow>("content_reply_note", { p_note: noteId, p_reply: reply })),
    setNoteFixed: async (_actorId, noteId, fixed) => toNote(await rpc<NoteRow>("content_mark_note_fixed", { p_note: noteId, p_fixed: fixed })),
    createRevision: async (_actorId, contentId) => toContentItem(await rpc<ContentRow>("content_create_revision", { p_id: contentId })),

    // Gambar ke Storage content-images/<user>/<konten>/, hanya selama Draf atau Perlu Revisi
    // (dijaga kebijakan Storage).
    async uploadImage(actorId, contentId, file) {
      const blob = await prepareImageBlob(file);
      const path = `${actorId}/${contentId}/${crypto.randomUUID()}.webp`;
      const { error } = await client().storage.from(CONTENT_IMAGE_BUCKET).upload(path, blob, { contentType: "image/webp", upsert: false });
      if (error) throw new ContentRuleError("Gambar belum terunggah. Pastikan konten masih Draf atau Perlu Revisi, lalu coba lagi.");
      return publicUrl(path);
    },

    // Reviewer
    claimReview: async (_actorId, contentId) => toContentItem(await rpc<ContentRow>("review_claim", { p_id: contentId })),
    addNote: async (_actorId, contentId, note) =>
      toNote(await rpc<NoteRow>("review_add_note", { p_id: contentId, p_kind: note.kind, p_anchor: note.anchor, p_isi: note.isi })),
    removeNote: async (_actorId, noteId) => {
      await rpc<null>("review_remove_note", { p_note: noteId });
    },
    requestRevision: async (_actorId, contentId) => toContentItem(await rpc<ContentRow>("review_request_revision", { p_id: contentId })),
    approve: async (_actorId, contentId, checklist) => toContentItem(await rpc<ContentRow>("review_approve", { p_id: contentId, p_checklist: checklist })),

    // Admin (sesi aal2). Terbitkan dan Tarik dari website menyegarkan cache blog lewat Server Action.
    assignReviewer: async (_actorId, contentId, reviewerId) =>
      toContentItem(await rpc<ContentRow>("admin_assign_reviewer", { p_id: contentId, p_reviewer: reviewerId })),

    // Slug dibuat dari judul dan tidak bentrok dengan artikel file; bila sudah dipakai artikel
    // database, kandidat berikutnya dicoba. Revisi dan konten yang pernah terbit memakai slug lamanya.
    async publish(_actorId, contentId) {
      const { data: current, error: readError } = await client().from("content_items").select("judul").eq("id", contentId).maybeSingle();
      if (readError) fail(readError);
      if (!current) fail({ message: "konten_tidak_ditemukan" });
      for (let attempt = 1; attempt <= MAX_SLUG_ATTEMPTS; attempt += 1) {
        const slug = await blogSlugCandidate((current as { judul: string }).judul, attempt);
        const { data, error } = await client().rpc("admin_publish", { p_id: contentId, p_slug: slug });
        if (error?.message === "slug_sudah_dipakai") continue;
        if (error) fail(error);
        emit();
        await refreshBlog();
        return toContentItem(data as ContentRow);
      }
      fail({ message: "slug_sudah_dipakai" });
    },

    async takedown(_actorId, contentId, alasan) {
      const item = toContentItem(await rpc<ContentRow>("admin_takedown", { p_id: contentId, p_reason: alasan }));
      await refreshBlog();
      return item;
    },

    async listReviewers() {
      const { data: roles, error } = await client().from("user_roles").select("user_id").eq("role", "reviewer");
      if (error) fail(error);
      const ids = (roles as { user_id: string }[]).map((row) => row.user_id);
      if (ids.length === 0) return [];
      const { data: profiles, error: profileError } = await client().from("profiles").select("id, display_name").in("id", ids).order("display_name");
      if (profileError) fail(profileError);
      return (profiles as { id: string; display_name: string | null }[]).map((row) => ({ id: row.id, name: personName(row.display_name, row.id) }));
    },

    async listAgreements() {
      const { data, error } = await client().from("creator_agreements").select("*").order("created_at");
      if (error) fail(error);
      return (data as AgreementRow[]).map((row) => ({
        id: String(row.id),
        userId: row.user_id,
        tanggal: row.signed_on,
        dokumen: row.document,
        recordedBy: row.recorded_by ?? "",
        recordedAt: row.created_at,
      }));
    },
  };
}

// Kegagalan menyegarkan blog tidak membatalkan aksi; blog tetap diperbarui paling lambat
// sesuai batas cache (lib/blogDatabase.ts).
async function refreshBlog() {
  try {
    await revalidateBlog();
  } catch (error) {
    console.error("Blog belum disegarkan:", error);
  }
}
