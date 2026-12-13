import { Request, Route } from "@playwright/test";

import type { MockAccount } from "./supabaseMock";

// Database alur konten tiruan untuk akun sungguhan (Panduan Backend Konten B): tabel yang
// dibaca lewat RLS, fungsi Creator, dan Storage content-images. Aturannya mengikuti
// supabase/migrations/20261208090000_content_workflow.sql; test SQL-nya ada di tests/db.

type Status = "draf" | "menunggu-review" | "perlu-revisi" | "disetujui" | "terbit";

export interface MockContentRow {
  id: string;
  slug: string | null;
  type: "artikel";
  judul: string;
  ringkasan: string;
  kategori: string;
  sampul_path: string;
  ajakan: unknown;
  sumber: unknown[];
  body: { type: string; content?: unknown[] };
  videos: unknown[];
  author_id: string;
  reviewer_id: string | null;
  status: Status;
  submission_count: number;
  revision_of: string | null;
  superseded_at: string | null;
  submitted_at: string | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface MockNoteRow {
  id: string;
  content_id: string;
  kind: "umum" | "bagian" | "video";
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

export type MockContentSeed = Partial<MockContentRow> & Pick<MockContentRow, "id" | "author_id" | "judul" | "status">;
export type MockNoteSeed = Partial<MockNoteRow> & Pick<MockNoteRow, "id" | "content_id" | "isi">;

const CREATOR_CHECKLIST = ["kode", "sumber", "bahasa", "tanpa-video"];
const STORAGE_PREFIX = "/storage/v1/object/";
// Unggahan dikirim sebagai multipart, jadi alamat publik menjawab PNG 1x1 yang valid.
const PNG_1X1 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const BUCKET = "content-images";

const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const dbError = (message: string) => json({ code: "P0001", message, details: null, hint: null }, 400);

class RuleError extends Error {}

function hasText(node: unknown): boolean {
  if (!node || typeof node !== "object") return false;
  const item = node as { type?: string; text?: string; content?: unknown[] };
  if (item.type === "text" && typeof item.text === "string" && item.text.trim()) return true;
  return (item.content ?? []).some(hasText);
}

const REVIEWER_CHECKLIST = ["akurasi", "kode", "sumber", "bahasa", "video"];

export interface MockPerson {
  id: string;
  name: string;
  roles?: string[];
  // Waktu peran diberikan dan akun dibuat. Bawaannya jauh di masa lalu, sehingga notifikasi
  // peran baru dan selamat datang (lebih dari 90 hari) tidak tampil kecuali diatur test.
  roleSince?: Record<string, string>;
  joinedAt?: string;
}

const LONG_AGO = "2025-01-01T00:00:00Z";

export interface MockAgreementRow {
  id: number;
  user_id: string;
  signed_on: string;
  document: string;
  recorded_by: string | null;
  created_at: string;
}

// people: nama tampilan dan peran semua akun di database tiruan, untuk content_people dan daftar
// Reviewer. agreementUserIds: Creator yang sudah punya kesepakatan tercatat.
export function createContentMock(contentSeeds: MockContentSeed[], noteSeeds: MockNoteSeed[], people: MockPerson[], agreementUserIds: string[] = []) {
  const now = () => new Date().toISOString();
  const state = {
    contents: contentSeeds.map(
      (seed): MockContentRow => ({
        slug: null,
        type: "artikel",
        ringkasan: "",
        kategori: "",
        sampul_path: "",
        ajakan: null,
        sumber: [],
        body: { type: "doc", content: [{ type: "paragraph" }] },
        videos: [],
        reviewer_id: null,
        submission_count: 0,
        revision_of: null,
        superseded_at: null,
        submitted_at: null,
        published_at: null,
        created_at: "2026-12-01T03:00:00Z",
        updated_at: "2026-12-01T03:00:00Z",
        ...seed,
      })
    ),
    notes: noteSeeds.map(
      (seed): MockNoteRow => ({
        kind: "umum",
        anchor: null,
        reviewer_id: "00000000-0000-4000-8000-00000000e001",
        round: 1,
        released: true,
        creator_reply: "",
        marked_fixed: false,
        resolved: false,
        created_at: "2026-12-02T03:00:00Z",
        ...seed,
      })
    ),
    events: [] as { id: number; content_id: string; action: string; from_status: Status | null; to_status: Status; actor_id: string; target_user_id: null; reason: null; created_at: string }[],
    // Isi file yang diunggah per path di bucket.
    files: new Map<string, Buffer>(),
    agreements: agreementUserIds.map(
      (userId, index): MockAgreementRow => ({ id: index + 1, user_id: userId, signed_on: "2026-11-20", document: "Kesepakatan Creator", recorded_by: null, created_at: "2026-11-20T03:00:00Z" })
    ),
  };

  const record = (contentId: string, action: string, from: Status | null, to: Status, actorId: string) =>
    state.events.push({ id: state.events.length + 1, content_id: contentId, action, from_status: from, to_status: to, actor_id: actorId, target_user_id: null, reason: null, created_at: now() });

  const own = (me: MockAccount, id: unknown, statuses: Status[]) => {
    const item = state.contents.find((row) => row.id === id);
    if (!item) throw new RuleError("konten_tidak_ditemukan");
    if (item.author_id !== me.id) throw new RuleError("bukan_pemilik");
    if (!statuses.includes(item.status)) throw new RuleError("status_tidak_sesuai");
    return item;
  };

  const ownNote = (me: MockAccount, id: unknown) => {
    const note = state.notes.find((row) => row.id === id);
    if (!note || !note.released) throw new RuleError("catatan_tidak_ditemukan");
    own(me, note.content_id, ["perlu-revisi"]);
    if (note.resolved) throw new RuleError("catatan_sudah_selesai");
    return note;
  };

  const applyInput = (item: MockContentRow, input: Record<string, unknown> | undefined) => {
    if (!input) return;
    for (const key of ["judul", "ringkasan", "kategori"] as const) if (key in input) item[key] = String(input[key] ?? "");
    if ("sampul" in input) item.sampul_path = String(input.sampul ?? "");
    if ("ajakan" in input) item.ajakan = input.ajakan ?? null;
    if ("sumber" in input) item.sumber = (input.sumber as unknown[]) ?? [];
    if ("body" in input) item.body = input.body as MockContentRow["body"];
    if ("videos" in input) item.videos = (input.videos as unknown[]) ?? [];
    item.updated_at = now();
  };

  const requireComplete = (item: MockContentRow) => {
    if (!item.judul.trim() || !item.ringkasan.trim() || !item.kategori.trim() || !item.sampul_path.trim() || !hasText(item.body)) {
      throw new RuleError("kolom_wajib_kosong");
    }
  };

  const isReviewer = (me: MockAccount) => (me.roles ?? []).includes("reviewer");
  // Peran Admin hanya berlaku pada sesi aal2 (has_role).
  let currentAal: "aal1" | "aal2" = "aal1";
  const isAdmin = (me: MockAccount) => (me.roles ?? []).includes("admin") && currentAal === "aal2";

  // Sama dengan kebijakan RLS: Creator kontennya sendiri; Reviewer antrean (kecuali tulisannya
  // sendiri) dan konten tugasnya.
  const visibleContents = (me: MockAccount) =>
    state.contents.filter(
      (row) =>
        isAdmin(me) ||
        row.author_id === me.id ||
        (isReviewer(me) && (row.reviewer_id === me.id || (row.status === "menunggu-review" && !row.reviewer_id && row.author_id !== me.id)))
    );
  // Creator: catatan yang sudah dikirim untuk kontennya. Reviewer: semua catatan konten tugasnya.
  const visibleNotes = (me: MockAccount) =>
    state.notes.filter((note) => {
      const item = state.contents.find((row) => row.id === note.content_id);
      if (!item) return false;
      return isAdmin(me) || (item.author_id === me.id && note.released) || (isReviewer(me) && item.reviewer_id === me.id);
    });
  const visibleEvents = (me: MockAccount) =>
    state.events.filter((event) => isAdmin(me) || state.contents.some((row) => row.id === event.content_id && (row.author_id === me.id || row.reviewer_id === me.id)));

  // content_people: Creator dan Reviewer konten yang terlihat, ditambah pembuat catatan yang terlihat.
  const contentPeople = (me: MockAccount) => {
    const ids = new Set<string>();
    for (const row of visibleContents(me)) {
      ids.add(row.author_id);
      if (row.reviewer_id) ids.add(row.reviewer_id);
    }
    for (const note of visibleNotes(me)) if (note.reviewer_id) ids.add(note.reviewer_id);
    return people.filter((person) => ids.has(person.id)).map((person) => ({ user_id: person.id, display_name: person.name }));
  };

  const assigned = (me: MockAccount, id: unknown) => {
    const item = state.contents.find((row) => row.id === id);
    if (!item) throw new RuleError("konten_tidak_ditemukan");
    if (item.reviewer_id !== me.id) throw new RuleError("bukan_reviewer_konten");
    if (item.status !== "menunggu-review") throw new RuleError("status_tidak_sesuai");
    return item;
  };

  const adminRpc = (me: MockAccount, fn: string, body: Record<string, unknown>) => {
    if (!isAdmin(me)) throw new RuleError("bukan_admin");
    const item = state.contents.find((row) => row.id === body.p_id);
    if (!item) throw new RuleError("konten_tidak_ditemukan");
    switch (fn) {
      case "admin_assign_reviewer": {
        if (item.status !== "menunggu-review") throw new RuleError("status_tidak_sesuai");
        const reviewer = people.find((person) => person.id === body.p_reviewer);
        if (!reviewer || !(reviewer.roles ?? []).includes("reviewer")) throw new RuleError("bukan_reviewer_target");
        if (reviewer.id === item.author_id) throw new RuleError("konten_sendiri");
        item.reviewer_id = reviewer.id;
        state.events.push({ id: state.events.length + 1, content_id: item.id, action: "tugaskan", from_status: item.status, to_status: item.status, actor_id: me.id, target_user_id: null, reason: null, created_at: now() });
        return item;
      }
      case "admin_publish": {
        if (item.status !== "disetujui") throw new RuleError("status_tidak_sesuai");
        if (!state.agreements.some((row) => row.user_id === item.author_id)) throw new RuleError("kesepakatan_belum_ada");
        const original = item.revision_of ? state.contents.find((row) => row.id === item.revision_of) : undefined;
        const slug = original ? original.slug : (item.slug ?? String(body.p_slug ?? "").trim().toLowerCase());
        if (!slug || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length > 120) throw new RuleError("slug_tidak_valid");
        if (state.contents.some((row) => row.slug === slug && !row.superseded_at && row.id !== item.id && row.id !== original?.id)) throw new RuleError("slug_sudah_dipakai");
        if (original) original.superseded_at = now();
        Object.assign(item, { status: "terbit", slug, published_at: now(), updated_at: now() });
        record(item.id, "terbitkan", "disetujui", "terbit", me.id);
        return item;
      }
      case "admin_takedown": {
        const reason = String(body.p_reason ?? "").trim();
        if (reason.length < 5) throw new RuleError("alasan_wajib");
        if (item.status !== "terbit") throw new RuleError("status_tidak_sesuai");
        state.notes.push({ id: crypto.randomUUID(), content_id: item.id, kind: "umum", anchor: null, isi: reason, reviewer_id: me.id, round: item.submission_count, released: true, creator_reply: "", marked_fixed: false, resolved: false, created_at: now() });
        Object.assign(item, { status: "draf", updated_at: now() });
        record(item.id, "tarik-website", "terbit", "draf", me.id);
        return item;
      }
    }
    return undefined;
  };

  const reviewerRpc = (me: MockAccount, fn: string, body: Record<string, unknown>) => {
    if (!isReviewer(me)) throw new RuleError("bukan_reviewer");
    switch (fn) {
      case "review_claim": {
        const item = state.contents.find((row) => row.id === body.p_id);
        if (!item) throw new RuleError("konten_tidak_ditemukan");
        if (item.author_id === me.id) throw new RuleError("konten_sendiri");
        if (item.status !== "menunggu-review") throw new RuleError("status_tidak_sesuai");
        if (item.reviewer_id) throw new RuleError("sudah_ditugaskan");
        item.reviewer_id = me.id;
        record(item.id, "ambil", "menunggu-review", "menunggu-review", me.id);
        return item;
      }
      case "review_add_note": {
        const item = assigned(me, body.p_id);
        const kind = String(body.p_kind ?? "");
        if (!["umum", "bagian", "video"].includes(kind)) throw new RuleError("isian_tidak_valid");
        const isi = String(body.p_isi ?? "").trim();
        if (!isi) throw new RuleError("catatan_kosong");
        const anchor = String(body.p_anchor ?? "").trim();
        if (kind !== "umum" && !anchor) throw new RuleError("bagian_wajib");
        const note: MockNoteRow = {
          id: crypto.randomUUID(),
          content_id: item.id,
          kind: kind as MockNoteRow["kind"],
          anchor: kind === "umum" ? null : anchor,
          isi,
          reviewer_id: me.id,
          round: item.submission_count,
          released: false,
          creator_reply: "",
          marked_fixed: false,
          resolved: false,
          created_at: now(),
        };
        state.notes.push(note);
        return note;
      }
      case "review_remove_note": {
        const note = state.notes.find((row) => row.id === body.p_note);
        if (!note || note.reviewer_id !== me.id) throw new RuleError("catatan_tidak_ditemukan");
        if (note.released) throw new RuleError("catatan_sudah_dikirim");
        state.notes = state.notes.filter((row) => row !== note);
        return null;
      }
      case "review_request_revision": {
        const item = assigned(me, body.p_id);
        const fresh = state.notes.filter((note) => note.content_id === item.id && note.round === item.submission_count && !note.released);
        if (fresh.length === 0) throw new RuleError("catatan_baru_wajib");
        fresh.forEach((note) => (note.released = true));
        Object.assign(item, { status: "perlu-revisi", updated_at: now() });
        record(item.id, "minta-revisi", "menunggu-review", "perlu-revisi", me.id);
        return item;
      }
      case "review_approve": {
        const item = assigned(me, body.p_id);
        const checked = (body.p_checklist as string[] | null) ?? [];
        if (!REVIEWER_CHECKLIST.every((id) => checked.includes(id))) throw new RuleError("checklist_belum_lengkap");
        state.notes.filter((note) => note.content_id === item.id).forEach((note) => Object.assign(note, { released: true, resolved: true }));
        Object.assign(item, { status: "disetujui", updated_at: now() });
        record(item.id, "setujui", "menunggu-review", "disetujui", me.id);
        return item;
      }
    }
    return undefined;
  };

  // Filter PostgREST sederhana: kolom=eq.nilai dan kolom=is.null.
  const applyFilters = (rows: object[], params: URLSearchParams) =>
    rows.filter((row) =>
      [...params.entries()].every(([column, value]) => {
        if (["select", "order", "limit", "offset"].includes(column)) return true;
        const field = (row as Record<string, unknown>)[column];
        if (value === "is.null") return field === null;
        if (value.startsWith("in.(")) return value.slice(4, -1).split(",").includes(String(field));
        if (value.startsWith("eq.")) return String(field) === value.slice(3);
        return true;
      })
    );

  const respondRows = (route: Route, request: Request, rows: unknown[]) => {
    if ((request.headers()["accept"] ?? "").includes("vnd.pgrst.object")) {
      if (rows.length !== 1) return route.fulfill(json({ code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned", details: null, hint: null }, 406));
      return route.fulfill(json(rows[0]));
    }
    return route.fulfill(json(rows));
  };

  const creatorRpc = (me: MockAccount, fn: string, body: Record<string, unknown>) => {
    if (!(me.roles ?? []).includes("creator")) throw new RuleError("bukan_creator");

    switch (fn) {
      case "content_create_draft": {
        const item: MockContentRow = {
          id: crypto.randomUUID(),
          slug: null,
          type: "artikel",
          judul: "",
          ringkasan: "",
          kategori: "",
          sampul_path: "",
          ajakan: null,
          sumber: [],
          body: { type: "doc", content: [{ type: "paragraph" }] },
          videos: [],
          author_id: me.id,
          reviewer_id: null,
          status: "draf",
          submission_count: 0,
          revision_of: null,
          superseded_at: null,
          submitted_at: null,
          published_at: null,
          created_at: now(),
          updated_at: now(),
        };
        applyInput(item, body.p_input as Record<string, unknown>);
        state.contents.push(item);
        record(item.id, "buat", null, "draf", me.id);
        return item;
      }
      case "content_update_draft": {
        const item = own(me, body.p_id, ["draf", "perlu-revisi"]);
        applyInput(item, body.p_input as Record<string, unknown>);
        return item;
      }
      case "content_delete_draft": {
        const item = own(me, body.p_id, ["draf"]);
        if (item.published_at) throw new RuleError("pernah_terbit");
        state.contents = state.contents.filter((row) => row.id !== item.id);
        return null;
      }
      case "content_submit": {
        const item = own(me, body.p_id, ["draf"]);
        requireComplete(item);
        const checked = (body.p_checklist as string[] | null) ?? [];
        if (!CREATOR_CHECKLIST.every((id) => checked.includes(id))) throw new RuleError("checklist_belum_lengkap");
        Object.assign(item, { status: "menunggu-review", submission_count: item.submission_count + 1, submitted_at: now(), updated_at: now() });
        record(item.id, "kirim", "draf", "menunggu-review", me.id);
        return item;
      }
      case "content_withdraw": {
        const item = own(me, body.p_id, ["menunggu-review"]);
        state.notes = state.notes.filter((note) => note.content_id !== item.id || note.released);
        Object.assign(item, { status: "draf", updated_at: now() });
        record(item.id, "tarik-kembali", "menunggu-review", "draf", me.id);
        return item;
      }
      case "content_resubmit": {
        const item = own(me, body.p_id, ["perlu-revisi"]);
        requireComplete(item);
        const released = state.notes.filter((note) => note.content_id === item.id && note.released);
        const latest = Math.max(0, ...released.map((note) => note.round));
        if (released.some((note) => note.round === latest && !note.marked_fixed)) throw new RuleError("catatan_belum_diperbaiki");
        Object.assign(item, { status: "menunggu-review", submission_count: item.submission_count + 1, submitted_at: now(), updated_at: now() });
        record(item.id, "kirim-ulang", "perlu-revisi", "menunggu-review", me.id);
        return item;
      }
      case "content_reply_note": {
        const note = ownNote(me, body.p_note);
        note.creator_reply = String(body.p_reply ?? "").trim();
        return note;
      }
      case "content_mark_note_fixed": {
        const note = ownNote(me, body.p_note);
        note.marked_fixed = Boolean(body.p_fixed);
        return note;
      }
      case "content_create_revision": {
        const source = own(me, body.p_id, ["terbit"]);
        if (state.contents.some((row) => row.revision_of === source.id && row.status !== "terbit")) throw new RuleError("revisi_sudah_ada");
        const copy: MockContentRow = { ...source, id: crypto.randomUUID(), slug: null, status: "draf", reviewer_id: null, submission_count: 0, revision_of: source.id, submitted_at: null, published_at: null, created_at: now(), updated_at: now() };
        state.contents.push(copy);
        record(copy.id, "buat-revisi", null, "draf", me.id);
        return copy;
      }
    }
    return undefined;
  };

  // Kebijakan Storage: <id pengguna>/<id konten miliknya yang Draf atau Perlu Revisi>/...
  const canWriteImage = (me: MockAccount, path: string) => {
    const [userFolder, contentFolder] = path.split("/");
    if (!(me.roles ?? []).includes("creator") || userFolder !== me.id) return false;
    const item = state.contents.find((row) => row.id === contentFolder);
    return Boolean(item && item.author_id === me.id && ["draf", "perlu-revisi"].includes(item.status));
  };

  // Mengembalikan true bila permintaan ditangani di sini.
  async function handle(route: Route, request: Request, path: string, body: Record<string, unknown> | null, me: MockAccount | null, aal: "aal1" | "aal2") {
    const url = new URL(request.url());
    currentAal = aal;

    // Daftar Reviewer untuk Admin: user_roles lalu nama di profiles (keduanya dibuka RLS Admin).
    if (me && request.method() === "GET" && (path === "/rest/v1/user_roles" || path === "/rest/v1/profiles" || path === "/rest/v1/creator_agreements")) {
      const admin = isAdmin(me);
      const rows: object[] =
        path === "/rest/v1/user_roles"
          ? people.flatMap((person) =>
              (person.roles ?? []).filter(() => admin || person.id === me.id).map((role) => ({ user_id: person.id, role, created_at: person.roleSince?.[role] ?? LONG_AGO }))
            )
          : path === "/rest/v1/profiles"
            ? people.filter((person) => admin || person.id === me.id).map((person) => ({ id: person.id, display_name: person.name, created_at: person.joinedAt ?? LONG_AGO }))
            : state.agreements.filter((row) => admin || row.user_id === me.id);
      await respondRows(route, request, applyFilters(rows, url.searchParams));
      return true;
    }

    // Gambar publik bisa dibaca siapa pun.
    const publicPrefix = `${STORAGE_PREFIX}public/${BUCKET}/`;
    if (path.startsWith(publicPrefix)) {
      const exists = state.files.has(decodeURIComponent(path.slice(publicPrefix.length)));
      if (!exists) await route.fulfill(json({ statusCode: "404", error: "not_found", message: "Object not found" }, 404));
      else await route.fulfill({ status: 200, contentType: "image/png", body: PNG_1X1 });
      return true;
    }

    const uploadPrefix = `${STORAGE_PREFIX}${BUCKET}/`;
    if (path.startsWith(uploadPrefix) && request.method() === "POST") {
      const objectPath = decodeURIComponent(path.slice(uploadPrefix.length));
      if (!me || !canWriteImage(me, objectPath)) {
        await route.fulfill(json({ statusCode: "403", error: "Unauthorized", message: "new row violates row-level security policy" }, 400));
        return true;
      }
      state.files.set(objectPath, request.postDataBuffer() ?? Buffer.alloc(0));
      await route.fulfill(json({ Id: crypto.randomUUID(), Key: `${BUCKET}/${objectPath}` }));
      return true;
    }

    const table = path.match(/^\/rest\/v1\/(content_items|content_review_notes|content_status_events)$/)?.[1];
    if (table && request.method() === "GET") {
      if (!me) {
        await route.fulfill(json([]));
        return true;
      }
      const rows: object[] =
        table === "content_items"
          ? visibleContents(me)
          : table === "content_review_notes"
            ? visibleNotes(me)
            : visibleEvents(me);
      await respondRows(route, request, applyFilters(rows, url.searchParams));
      return true;
    }

    const fn = path.match(/^\/rest\/v1\/rpc\/((?:content|review)_[a-z_]+|admin_assign_reviewer|admin_publish|admin_takedown)$/)?.[1];
    if (fn) {
      if (!me) {
        await route.fulfill(dbError("tidak_login"));
        return true;
      }
      try {
        const result =
          fn === "content_people"
            ? contentPeople(me)
            : fn.startsWith("admin_")
              ? adminRpc(me, fn, body ?? {})
              : fn.startsWith("review_")
                ? reviewerRpc(me, fn, body ?? {})
                : creatorRpc(me, fn, body ?? {});
        await route.fulfill(result === null ? { status: 204, body: "" } : json(result ?? null));
      } catch (error) {
        if (!(error instanceof RuleError)) throw error;
        await route.fulfill(dbError(error.message));
      }
      return true;
    }

    return false;
  }

  return { state, handle };
}
