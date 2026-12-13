import { ContentItem, StatusEvent } from "@/types/ContentWorkflow";
import { Notification } from "@/types/Notification";
import { UserRole } from "@/types/Role";

// Notifikasi grup Khusus role (PRD 4.4 dan FR-15), dibuat dari riwayat status dan daftar konten
// yang boleh dibaca peran itu. Id-nya berasal dari peristiwa atau kiriman, jadi status dibaca tetap
// tersimpan walaupun daftarnya dibuat ulang. `kind` sama dengan id pilihan di Pengaturan peran.

// "Lebih dari 3 hari" dihitung dalam hari penuh, sama dengan filter Menunggu lama di Semua Konten
// (isLongWaiting): muncul saat kiriman sudah 4 hari penuh.
const REVIEW_OVERDUE_MS = 4 * 24 * 60 * 60 * 1000;

interface RoleNotificationInput {
  id: string;
  kind: string;
  title: string;
  body: string;
  href: string;
  createdAt: string;
}

function build(role: UserRole, input: RoleNotificationInput): Notification {
  return { ...input, id: `peran-${role}-${input.id}`, group: "role", role, read: false };
}

export function buildRoleNotifications(role: UserRole, userId: string, events: StatusEvent[], contents: ContentItem[], now = Date.now()) {
  const notifications: Notification[] = [];
  const add = (input: RoleNotificationInput) => notifications.push(build(role, input));

  for (const event of events) {
    const content = contents.find((item) => item.id === event.contentId);
    if (!content) continue;
    const { judul, id } = content;
    const fromEvent = { id: event.id, createdAt: event.at };

    if (role === "creator" && content.authorId === userId) {
      if (event.action === "minta-revisi") add({ ...fromEvent, kind: "diminta-revisi", title: "Konten perlu revisi", body: `Reviewer memberi catatan pada ${judul}.`, href: `/creator/revisi/${id}` });
      if (event.action === "setujui") add({ ...fromEvent, kind: "disetujui", title: "Konten disetujui", body: `${judul} sudah disetujui dan menunggu diterbitkan Admin.`, href: `/creator/konten/${id}` });
      if (event.action === "terbitkan") add({ ...fromEvent, kind: "diterbitkan", title: "Konten diterbitkan", body: `${judul} sudah terbit.`, href: `/creator/konten/${id}` });
      if (event.action === "tarik-website") add({ ...fromEvent, kind: "ditarik", title: "Konten ditarik dari website", body: `${judul} ditarik. Alasan: ${event.alasan ?? "-"}`, href: `/creator/revisi/${id}` });
    }

    if (role === "reviewer") {
      if (event.action === "tugaskan" && event.targetUserId === userId) add({ ...fromEvent, kind: "ditugaskan", title: "Konten ditugaskan kepadamu", body: `${judul} menunggu review darimu.`, href: `/reviewer/review/${id}` });
      if (event.action === "kirim-ulang" && content.reviewerId === userId) add({ ...fromEvent, kind: "kiriman-ulang", title: "Kiriman ulang", body: `${judul} dikirim ulang oleh Creator.`, href: `/reviewer/review/${id}` });
    }

    // Notifikasi Admin hanya selama masih perlu ditindaklanjuti.
    if (role === "admin") {
      if (event.action === "kirim" && content.status === "menunggu-review" && !content.reviewerId) add({ ...fromEvent, kind: "menunggu-review", title: "Konten baru menunggu review", body: `${judul} dikirim Creator dan perlu ditugaskan ke Reviewer.`, href: "/admin/konten?status=menunggu-review" });
      if (event.action === "setujui" && content.status === "disetujui") add({ ...fromEvent, kind: "siap-terbit", title: "Konten siap diterbitkan", body: `${judul} sudah disetujui Reviewer.`, href: "/admin/konten?status=disetujui" });
    }
  }

  for (const content of contents) {
    if (content.status !== "menunggu-review" || !content.submittedAt) continue;
    const round = `${content.id}-${content.submissionCount}`;

    // Riwayat status konten yang belum ditugaskan tidak terbaca Reviewer, jadi antrean dibaca dari
    // daftar konten: satu notifikasi per kiriman.
    if (role === "reviewer" && !content.reviewerId && content.authorId !== userId) {
      add({ id: `antrean-${round}`, kind: "belum-ditugaskan", title: "Konten baru di antrean", body: `${content.judul} bisa diambil untuk review.`, href: "/reviewer/antrean?tab=belum", createdAt: content.submittedAt });
    }

    const overdueAt = Date.parse(content.submittedAt) + REVIEW_OVERDUE_MS;
    if (role === "admin" && overdueAt <= now) {
      add({ id: `review-lama-${round}`, kind: "review-lama", title: "Review menunggu lebih dari 3 hari", body: `${content.judul} belum selesai direview sejak dikirim.`, href: "/admin/konten?status=menunggu-review&lama=1", createdAt: new Date(overdueAt).toISOString() });
    }
  }

  return notifications;
}
