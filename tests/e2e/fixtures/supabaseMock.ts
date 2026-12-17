import { Page, Request } from "@playwright/test";

import { getRank } from "@/data/ranks";

import { createContentMock, MockContentSeed, MockNoteSeed, MockPerson } from "./contentMock";

// Supabase tiruan untuk test. Build test diarahkan ke alamat ini lewat playwright.config.ts,
// jadi test tidak menyentuh project Supabase sungguhan dan tidak mengirim email.
// - Panggilan dari browser dijawab mockSupabase(page) di bawah.
// - Panggilan dari server Next.js (Server Action, proxy) dijawab tests/e2e/mock-supabase-server.mjs
//   yang berjalan di alamat yang sama.
export const SUPABASE_TEST_PORT = 54399;
export const SUPABASE_TEST_URL = `http://127.0.0.1:${SUPABASE_TEST_PORT}`;
// Kunci service role tiruan, sama dengan yang diterima mock-supabase-server.mjs.
export const SUPABASE_TEST_SERVICE_ROLE_KEY = "service-role-uji";
export const SUPABASE_TEST_KEY = "sb_publishable_uji";

// Masuk lewat halaman login dengan Supabase tiruan yang sudah dipasang. home: halaman tujuan
// setelah masuk, mis. "/admin" untuk akun berperan Admin.
export async function signInWithMock(page: Page, account: MockAccount, home = "/") {
  await page.goto("/login");
  await page.getByLabel("Email").fill(account.email);
  await page.getByRole("textbox", { name: "Password" }).fill(account.password);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await page.waitForURL(home);
}

export interface MockAccount {
  id: string;
  email: string;
  password: string;
  name: string;
  username: string | null;
  roles?: ("student" | "creator" | "reviewer" | "admin")[];
  status?: "active" | "deactivated";
  emailConfirmed?: boolean;
  bio?: string;
  usernameChangedAt?: string | null;
  newEmail?: string | null;
  avatarId?: string | null;
  themeId?: string | null;
  // Faktor MFA (authenticator) milik akun; kode yang diterima tiruan ini adalah MOCK_TOTP_CODE.
  factors?: MockFactor[];
  // Membership yang berlaku dari database (PRD FR-16 E); bawaannya basic.
  membership?: "basic" | "pro" | "premium";
  // Tanggal akhir membership di atas; null atau kosong berarti Lifetime.
  membershipEndsAt?: string | null;
  // Waktu akun dibuat dan peran diberikan (profiles.created_at, user_roles.created_at). Bawaannya
  // lebih dari 90 hari lalu, jadi notifikasi selamat datang dan peran baru tidak tampil.
  joinedAt?: string;
  roleSince?: Record<string, string>;
}

// Pemberian membership yang disimpan Supabase tiruan untuk fungsi Admin.
interface MockGrant {
  id: number;
  tier: "pro" | "premium";
  source: "manual";
  reason: string;
  starts_at: string;
  ends_at: string | null;
  revoked_at: string | null;
  revoke_reason: string | null;
}

export interface MockFactor {
  id: string;
  status: "verified" | "unverified";
}

// Kode authenticator yang diterima Supabase tiruan.
export const MOCK_TOTP_CODE = "123456";
export const MOCK_TOTP_SECRET = "JBSWY3DPEHPK3PXP";

export const MOCK_STUDENT: MockAccount = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "pelajar@contoh.id",
  password: "rahasia123",
  name: "Pelajar Uji",
  username: "pelajar_uji",
};

interface MockOptions {
  accounts?: MockAccount[];
  // Jawaban check_username per username; selain yang tercantum dianggap tersedia.
  usernames?: Record<string, "tersedia" | "format" | "cadangan" | "dipakai">;
  // Pengguna lain di leaderboard dan profil publik (selain akun yang login).
  others?: MockPublicUser[];
  // Konten dan catatan review awal di database tiruan.
  contents?: MockContentSeed[];
  notes?: MockNoteSeed[];
  // Nama tampilan dan peran pengguna lain di alur konten, mis. Reviewer pada catatan.
  people?: MockPerson[];
  // Creator yang sudah punya kesepakatan tercatat (syarat terbit).
  agreements?: string[];
  // Pengumuman Admin disimpan di server tiruan per scope. Isi nilai yang sama di konteks Admin dan
  // pengguna agar pengumuman yang dikirim Admin sampai; bawaannya unik per mock.
  announcementScope?: string;
  // Penandaan Moderasi awal (dibuat trigger database pada akun sungguhan).
  moderationFlags?: MockModerationFlag[];
  // Data Laporan (dihitung database pada akun sungguhan); tanggal dibaca sebagai WIB.
  report?: MockReport;
  // Draf jawaban dan waktu latihan (tabel challenge_drafts). Pakai createChallengeDraftStore() yang
  // sama di dua halaman untuk meniru dua perangkat.
  challengeDraftStore?: MockChallengeDraftStore;
  // Status dibaca dan preferensi notifikasi (tabel notification_reads dan notification_preferences).
  // Pakai createNotificationStore() yang sama di dua halaman untuk meniru dua perangkat.
  notificationStore?: MockNotificationStore;
}

export interface MockChallengeDraftRow {
  challenge_slug: string;
  state: unknown;
  summary: string | null;
  pending_submit: boolean;
  interrupted_by: string | null;
  started_at: string | null;
  updated_at: string;
}

// Per pengguna, per latihan.
export type MockChallengeDraftStore = Map<string, Map<string, MockChallengeDraftRow>>;

export function createChallengeDraftStore(): MockChallengeDraftStore {
  return new Map();
}

export interface MockNotificationStore {
  reads: Map<string, Set<string>>;
  preferences: Map<string, { muted_groups: string[]; email: boolean; role_muted: Record<string, string[]> }>;
}

export function createNotificationStore(): MockNotificationStore {
  return { reads: new Map(), preferences: new Map() };
}

export interface MockReport {
  joinedAt: string[];
  active7: number;
  active30: number;
  courses: { slug: string; startedAt: string[]; completedAt: string[] }[];
  published: { title: string; at: string }[];
}

export interface MockModerationFlag {
  id: number;
  userId: string;
  reason: "lonjakan-xp" | "lesson-terlalu-cepat" | "meowtype-tidak-wajar";
  flagDay: string;
  detail: { xp?: number; lessons?: number; avg_seconds?: number; wpm?: number; max_wpm?: number };
}

export interface MockPublicUser {
  id: string;
  username: string;
  name: string;
  bio?: string;
  avatarId?: string;
  totalXp?: number;
}

function dbError(message: string, details: string | null = null) {
  return { status: 400, contentType: "application/json", body: JSON.stringify({ code: "P0001", message, details, hint: null }) };
}

function base64Url(value: object) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function userJson(account: MockAccount) {
  return {
    factors: (account.factors ?? []).map((factor) => ({
      id: factor.id,
      friendly_name: "Authenticator Admin",
      factor_type: "totp",
      status: factor.status,
      created_at: "2026-11-01T00:00:00Z",
      updated_at: "2026-11-01T00:00:00Z",
    })),
    id: account.id,
    aud: "authenticated",
    role: "authenticated",
    email: account.email,
    email_confirmed_at: account.emailConfirmed === false ? null : "2026-11-01T00:00:00Z",
    new_email: account.newEmail ?? undefined,
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: { full_name: account.name },
    created_at: "2026-11-01T00:00:00Z",
  };
}

function sessionJson(account: MockAccount, aal: "aal1" | "aal2" = "aal1") {
  const expiresAt = Math.floor(Date.now() / 1000) + 3600;
  const accessToken = [
    base64Url({ alg: "HS256", typ: "JWT" }),
    // app_roles hanya ada di token tiruan: server tiruan memakainya untuk maintenance_bypass.
    base64Url({ sub: account.id, email: account.email, role: "authenticated", aal, exp: expiresAt, app_roles: account.roles ?? ["student"] }),
    "tanda-tangan-uji",
  ].join(".");
  return {
    access_token: accessToken,
    token_type: "bearer",
    expires_in: 3600,
    expires_at: expiresAt,
    refresh_token: `refresh-${account.id}`,
    user: userJson(account),
  };
}

function authError(status: number, code: string, msg: string) {
  return { status, contentType: "application/json", body: JSON.stringify({ code: status, error_code: code, msg }) };
}

function json(body: unknown, status = 200) {
  return { status, contentType: "application/json", body: JSON.stringify(body) };
}

// Memasang Supabase tiruan di halaman. Mengembalikan daftar permintaan yang
// diterima, agar test bisa memeriksa isi yang dikirim aplikasi.
export async function mockSupabase(page: Page, options: MockOptions = {}) {
  const accounts = options.accounts ?? [MOCK_STUDENT];
  const announcementScope = options.announcementScope ?? crypto.randomUUID();
  const requests: Request[] = [];
  let signedIn: MockAccount | null = null;
  // Tingkat sesi: aal2 setelah kode authenticator diverifikasi (PRD 8.3).
  let aal: "aal1" | "aal2" = "aal1";
  // Data fungsi Admin: total XP, riwayat koreksi, dan pemberian membership per pengguna.
  const xpTotals = new Map<string, number>((options.others ?? []).map((user) => [user.id, user.totalXp ?? 0]));
  // Alur konten (Panduan Backend Konten B): tabel, fungsi Creator, dan Storage gambar.
  const content = createContentMock(
    options.contents ?? [],
    options.notes ?? [],
    [
      ...accounts.map((account) => ({ id: account.id, name: account.name, roles: account.roles ?? ["student"], roleSince: account.roleSince, joinedAt: account.joinedAt })),
      ...(options.others ?? []).map((user) => ({ id: user.id, name: user.name, roles: ["student"] })),
      ...(options.people ?? []),
    ],
    options.agreements
  );
  // Authenticator per akun selama satu mock (PRD 8.3).
  const factorsById = new Map<string, MockFactor[] | undefined>();
  const corrections = new Map<string, { amount: number; reason: string; created_at: string }[]>();
  const grants = new Map<string, MockGrant[]>();
  // Peran per pengguna yang diubah Admin, beserta riwayat dan kesepakatan Creator (PRD FR-16 C).
  const rolesById = new Map<string, string[]>();
  const roleHistory = new Map<string, { action: string; role: string; reason: string; admin_name: string; created_at: string }[]>();
  const agreements = new Map<string, { id: number; signed_on: string; document: string; recorded_by_name: string; created_at: string }[]>();
  // Log Aktivitas Admin (PRD FR-16 J): setiap aksi Admin di mock ditambahkan di sini, terlama dulu.
  const auditLog: {
    id: number;
    action: string;
    reason: string | null;
    details: Record<string, unknown>;
    created_at: string;
    admin_id: string;
    admin_name: string;
    target_user: string;
    target_name: string | null;
    target_username: string | null;
  }[] = [];
  // Moderasi (PRD FR-16 D): penandaan, tindakan, dan akun yang disembunyikan dari leaderboard.
  const moderationFlags = (options.moderationFlags ?? []).map((flag) => ({ ...flag, status: "terbuka" as "terbuka" | "diabaikan" | "ditangani", createdAt: `${flag.flagDay}T05:00:00Z` }));
  const moderationActions: { id: number; user_id: string; flag_id: number | null; kind: string; reason: string | null; amount: number | null; created_at: string; admin_name: string }[] = [];
  const hiddenFromLeaderboard = new Set<string>();
  const challengeDrafts = options.challengeDraftStore ?? createChallengeDraftStore();
  const notificationStore = options.notificationStore ?? createNotificationStore();
  const activeGrants = (userId: string) =>
    (grants.get(userId) ?? []).filter((grant) => !grant.revoked_at && (!grant.ends_at || new Date(grant.ends_at) > new Date()));
  const tierOf = (userId: string, fallback: MockAccount["membership"] = "basic") => {
    const active = activeGrants(userId);
    if (active.some((grant) => grant.tier === "premium")) return "premium";
    if (active.length > 0) return "pro";
    return fallback ?? "basic";
  };

  await page.route(`${SUPABASE_TEST_URL}/**`, async (route) => {
    const request = route.request();
    requests.push(request);
    const url = new URL(request.url());
    const path = url.pathname;
    // Upload Storage berisi data biner, bukan JSON.
    let body: Record<string, unknown> | null = null;
    try {
      body = request.postDataJSON() as Record<string, unknown> | null;
    } catch {
      body = null;
    }

    if (await content.handle(route, request, path, body, signedIn, aal)) return;

    if (path === "/auth/v1/token" && url.searchParams.get("grant_type") === "password") {
      // Akun dicocokkan dengan email dan password, agar beberapa akun uji boleh memakai email yang
      // sama (popup promosi tetap dimatikan fixture) dan dibedakan lewat password.
      const account =
        accounts.find((item) => item.email === body?.email && item.password === body?.password) ?? accounts.find((item) => item.email === body?.email);
      if (!account || account.password !== body?.password) {
        return route.fulfill(authError(400, "invalid_credentials", "Invalid login credentials"));
      }
      if (account.emailConfirmed === false) {
        return route.fulfill(authError(400, "email_not_confirmed", "Email not confirmed"));
      }
      // Salinan, agar perubahan profil di satu test tidak bocor ke test lain.
      // Authenticator yang didaftarkan atau dihapus tetap berlaku saat login ulang dalam test yang sama.
      signedIn = { ...account, factors: factorsById.get(account.id) ?? account.factors };
      aal = "aal1";
      return route.fulfill(json(sessionJson(account)));
    }

    if (path === "/rest/v1/rpc/get_my_account") {
      if (!signedIn) return route.fulfill(json(null));
      return route.fulfill(
        json({
          display_name: signedIn.name,
          username: signedIn.username,
          bio: signedIn.bio ?? "",
          username_changed_at: signedIn.usernameChangedAt ?? null,
          avatar_id: signedIn.avatarId ?? null,
          theme_id: signedIn.themeId ?? null,
          status: signedIn.status ?? "active",
          roles: signedIn.roles ?? ["student"],
          membership: tierOf(signedIn.id, signedIn.membership),
        })
      );
    }

    // Fungsi Admin (PRD FR-16 C, D, E): hanya Admin dengan sesi aal2.
    if (path.startsWith("/rest/v1/rpc/admin_")) {
      if (!signedIn || !(signedIn.roles ?? []).includes("admin") || aal !== "aal2") {
        return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ code: "42501", message: "bukan_admin", details: null, hint: null }) });
      }
      const me = signedIn;
      const people = [
        { user_id: me.id, display_name: me.name, username: me.username, email: me.email, roles: rolesById.get(me.id) ?? me.roles ?? ["student"] },
        ...(options.others ?? []).map((user) => ({
          user_id: user.id,
          display_name: user.name,
          username: user.username,
          email: `${user.username}@contoh.id`,
          roles: rolesById.get(user.id) ?? ["student"],
        })),
      ];
      const rowOf = (person: (typeof people)[number]) => ({
        ...person,
        total_xp: xpTotals.get(person.user_id) ?? 0,
        tier: tierOf(person.user_id),
        status: "active",
        created_at: "2026-11-01T00:00:00Z",
      });
      const find = (userId: unknown) => people.find((person) => person.user_id === userId);
      const reason = String(body?.p_reason ?? "").trim();
      const log = (action: string, target: (typeof people)[number], details: Record<string, unknown>, logReason: string | null = reason) =>
        auditLog.push({
          id: auditLog.length + 1,
          action,
          reason: logReason,
          details,
          created_at: new Date().toISOString(),
          admin_id: me.id,
          admin_name: me.name,
          target_user: target.user_id,
          target_name: target.display_name,
          target_username: target.username,
        });

      // Mode Maintenance (PRD FR-16 K) disimpan di server tiruan, satu untuk semua test.
      if (path.includes("maintenance")) {
        return route.continue({ headers: { ...request.headers(), "x-test-scope": announcementScope, "x-test-admin-name": me.name } });
      }

      // Pengumuman (PRD FR-16 H) disimpan di server tiruan; perkiraan penerima dihitung di sini.
      if (path.includes("announcement")) {
        const headers = { ...request.headers(), "x-test-scope": announcementScope, "x-test-admin-name": me.name };
        if (path !== "/rest/v1/rpc/admin_announcements") return route.continue({ headers });
        const response = await route.fetch({ headers });
        const data = (await response.json()) as { rows: unknown[]; audience: Record<string, number> };
        const rows = people.map(rowOf);
        const count = (match: (row: (typeof rows)[number]) => boolean) => rows.filter(match).length;
        data.audience = {
          semua: rows.length,
          basic: count((row) => row.tier === "basic"),
          pro: count((row) => row.tier === "pro"),
          premium: count((row) => row.tier === "premium"),
          student: rows.length,
          creator: count((row) => row.roles.includes("creator")),
          reviewer: count((row) => row.roles.includes("reviewer")),
          admin: count((row) => row.roles.includes("admin")),
        };
        return route.fulfill(json(data));
      }

      if (path === "/rest/v1/rpc/admin_dashboard_stats") {
        const thresholds = (body?.p_rank_thresholds as number[] | undefined) ?? [0];
        const totals = people.map((person) => xpTotals.get(person.user_id) ?? 0);
        const rankCounts = thresholds.map((min, index) => {
          const next = thresholds[index + 1];
          return totals.filter((xp) => xp >= min && (next === undefined || xp < next)).length;
        });
        const tiers = people.map((person) => tierOf(person.user_id));
        return route.fulfill(
          json({
            total_users: people.length,
            new_users_7d: people.length,
            active_users: people.length,
            memberships: { pro: tiers.filter((tier) => tier === "pro").length, premium: tiers.filter((tier) => tier === "premium").length },
            total_xp: totals.reduce((sum, xp) => sum + xp, 0),
            flagged_accounts: new Set(moderationFlags.filter((flag) => flag.status === "terbuka").map((flag) => flag.userId)).size,
            ...(() => {
              const current = content.state.contents.filter((row) => !row.superseded_at);
              const count = (status: string) => current.filter((row) => row.status === status).length;
              const waiting = current.filter((row) => row.status === "menunggu-review");
              return {
                content_by_status: { draf: count("draf"), "menunggu-review": waiting.length, "perlu-revisi": count("perlu-revisi"), disetujui: count("disetujui"), terbit: count("terbit") },
                unassigned_review: waiting.filter((row) => !row.reviewer_id).length,
                long_waiting_review: waiting.filter((row) => row.submitted_at && Date.now() - Date.parse(row.submitted_at) >= 4 * 86_400_000).length,
              };
            })(),
            rank_counts: rankCounts,
            recent_actions: [...corrections.entries()].flatMap(([userId, items]) =>
              items.map((item) => ({ action: "xp_correction", reason: item.reason, created_at: item.created_at, target_name: find(userId)?.display_name ?? null, admin_name: me.name }))
            ),
          })
        );
      }

      if (path === "/rest/v1/rpc/admin_search_users") {
        const query = String(body?.p_query ?? "").toLowerCase();
        return route.fulfill(
          json(people.filter((person) => [person.display_name, person.username ?? "", person.email].some((value) => value.toLowerCase().includes(query))).map(rowOf))
        );
      }

      if (path === "/rest/v1/rpc/admin_audit_log") {
        const query = String(body?.p_query ?? "").trim().toLowerCase();
        const wib = (iso: string) => new Date(new Date(iso).getTime() + 7 * 3600000).toISOString().slice(0, 10);
        // Log dari fungsi yang dijalankan Server Action (mis. katalog) dicatat Supabase tiruan di server.
        const serverEntries = (await (await fetch(`${SUPABASE_TEST_URL}/__test/audit-log?admin=${me.id}`)).json()) as typeof auditLog;
        const merged = [...auditLog, ...serverEntries.map((entry) => ({ ...entry, admin_name: me.name }))].sort((a, b) => a.created_at.localeCompare(b.created_at));
        const filtered = [...merged].reverse().filter(
          (entry) =>
            (!query || [entry.target_name, entry.target_username, entry.admin_name, entry.reason].some((value) => (value ?? "").toLowerCase().includes(query))) &&
            (!body?.p_admin || entry.admin_id === body.p_admin) &&
            (!body?.p_action || entry.action === body.p_action) &&
            (!body?.p_from || wib(entry.created_at) >= String(body.p_from)) &&
            (!body?.p_to || wib(entry.created_at) <= String(body.p_to))
        );
        const pageNumber = Math.max(1, Number(body?.p_page ?? 1));
        const admins = [...new Map(merged.map((entry) => [entry.admin_id, { id: entry.admin_id, name: entry.admin_name }])).values()];
        return route.fulfill(json({ total: filtered.length, page_size: 20, rows: filtered.slice((pageNumber - 1) * 20, pageNumber * 20), admins }));
      }

      const flagOf = (id: unknown) => moderationFlags.find((flag) => flag.id === Number(id));
      const recordModeration = (userId: string, flagId: number | null, kind: string, actionReason: string | null, amount: number | null = null) =>
        moderationActions.push({ id: moderationActions.length + 1, user_id: userId, flag_id: flagId, kind, reason: actionReason, amount, created_at: new Date().toISOString(), admin_name: me.name });

      if (path === "/rest/v1/rpc/admin_report") {
        const data = options.report ?? { joinedAt: [], active7: 0, active30: 0, courses: [], published: [] };
        const wib = (iso: string) => new Date(Date.parse(iso) + 7 * 3600_000).toISOString().slice(0, 10);
        const from = typeof body?.p_from === "string" ? body.p_from : null;
        const to = typeof body?.p_to === "string" ? body.p_to : null;
        const inRange = (iso: string) => (!from || wib(iso) >= from) && (!to || wib(iso) <= to);
        const courses = data.courses
          .map((course) => ({ course_slug: course.slug, started: course.startedAt.filter(inRange).length, completed: course.completedAt.filter(inRange).length }))
          .filter((course) => course.started > 0 || course.completed > 0)
          .sort((a, b) => b.started - a.started || b.completed - a.completed);
        const published = data.published
          .map((item, index) => ({ id: index + 1, content_id: `konten-${index + 1}`, title: item.title, type: "artikel", published_at: item.at }))
          .filter((item) => inRange(item.published_at))
          .sort((a, b) => b.published_at.localeCompare(a.published_at));
        return route.fulfill(json({ new_users: data.joinedAt.filter(inRange).length, active_7d: data.active7, active_30d: data.active30, courses, published }));
      }

      if (path === "/rest/v1/rpc/admin_moderation") {
        const flags = moderationFlags.map((flag) => {
          const owner = find(flag.userId);
          return {
            id: flag.id,
            user_id: flag.userId,
            user_name: owner?.display_name ?? null,
            username: owner?.username ?? null,
            total_xp: xpTotals.get(flag.userId) ?? 0,
            hidden_from_leaderboard: hiddenFromLeaderboard.has(flag.userId),
            reason: flag.reason,
            flag_day: flag.flagDay,
            detail: flag.detail,
            status: flag.status,
            created_at: flag.createdAt,
            resolved_at: null,
          };
        });
        return route.fulfill(json({ thresholds: { daily_xp: 500, lesson_gap_seconds: 30, fast_lessons: 5 }, flags: flags.reverse() }));
      }

      if (path === "/rest/v1/rpc/admin_ignore_flag") {
        const flag = flagOf(body?.p_flag);
        if (!flag) return route.fulfill(dbError("penandaan_tidak_ditemukan"));
        if (flag.status !== "terbuka") return route.fulfill(dbError("penandaan_sudah_ditutup"));
        flag.status = "diabaikan";
        recordModeration(flag.userId, flag.id, "abaikan", null);
        const owner = find(flag.userId);
        if (owner) log("moderation_ignore", owner, { flag_id: flag.id, flag_reason: flag.reason, flag_day: flag.flagDay, detail: flag.detail }, null);
        return route.fulfill(json({ id: flag.id, status: "diabaikan" }));
      }

      if (path === "/rest/v1/rpc/admin_moderation_correct_xp") {
        const flag = flagOf(body?.p_flag);
        if (!flag) return route.fulfill(dbError("penandaan_tidak_ditemukan"));
        if (reason.length < 5) return route.fulfill(dbError("alasan_wajib"));
        const amount = Number(body?.p_amount);
        if (!Number.isInteger(amount) || amount === 0 || Math.abs(amount) > 100000) return route.fulfill(dbError("jumlah_tidak_valid"));
        const total = (xpTotals.get(flag.userId) ?? 0) + amount;
        if (total < 0) return route.fulfill(dbError("xp_negatif"));
        xpTotals.set(flag.userId, total);
        const owner = find(flag.userId);
        if (owner) log("xp_correction", owner, { amount, total_after: total });
        corrections.set(flag.userId, [...(corrections.get(flag.userId) ?? []), { amount, reason, created_at: new Date().toISOString() }]);
        if (flag.status === "terbuka") flag.status = "ditangani";
        recordModeration(flag.userId, flag.id, "koreksi-xp", reason, amount);
        return route.fulfill(json(total));
      }

      const person = find(body?.p_user);
      if (!person) return route.fulfill(dbError("pengguna_tidak_ditemukan"));

      if (path === "/rest/v1/rpc/admin_moderation_history") {
        const actions = moderationActions
          .filter((item) => item.user_id === person.user_id)
          .reverse()
          .map(({ id, kind, reason: actionReason, amount, created_at, admin_name, flag_id }) => ({ id, kind, reason: actionReason, amount, created_at, admin_name, flag_reason: flagOf(flag_id)?.reason ?? null }));
        return route.fulfill(json({ hidden_from_leaderboard: hiddenFromLeaderboard.has(person.user_id), actions }));
      }

      if (path === "/rest/v1/rpc/admin_set_leaderboard_hidden") {
        if (reason.length < 5) return route.fulfill(dbError("alasan_wajib"));
        const hide = body?.p_hidden === true;
        if (hide && hiddenFromLeaderboard.has(person.user_id)) return route.fulfill(dbError("sudah_disembunyikan"));
        if (!hide && !hiddenFromLeaderboard.has(person.user_id)) return route.fulfill(dbError("sudah_tampil"));
        if (hide) hiddenFromLeaderboard.add(person.user_id);
        else hiddenFromLeaderboard.delete(person.user_id);
        const flag = flagOf(body?.p_flag);
        if (hide && flag?.status === "terbuka") flag.status = "ditangani";
        recordModeration(person.user_id, flag?.id ?? null, hide ? "sembunyikan" : "tampilkan", reason);
        log(hide ? "moderation_hide" : "moderation_show", person, { flag_id: flag?.id ?? null });
        return route.fulfill(json(hide));
      }

      if (path === "/rest/v1/rpc/admin_get_user") {
        return route.fulfill(
          json({
            ...rowOf(person),
            lessons_completed: 0,
            challenges_completed: 0,
            xp_corrections: [...(corrections.get(person.user_id) ?? [])].reverse(),
            memberships: [...(grants.get(person.user_id) ?? [])].reverse(),
            role_history: [...(roleHistory.get(person.user_id) ?? [])].reverse(),
            agreements: [...(agreements.get(person.user_id) ?? [])].reverse(),
          })
        );
      }

      if (path === "/rest/v1/rpc/admin_record_agreement") {
        if (!person.roles.includes("creator")) return route.fulfill(dbError("bukan_creator_target"));
        const signedOn = String(body?.p_signed_on ?? "");
        if (!signedOn || signedOn > new Date().toISOString().slice(0, 10)) return route.fulfill(dbError("tanggal_tidak_valid"));
        const document = String(body?.p_document ?? "").trim();
        if (!document) return route.fulfill(dbError("dokumen_wajib"));
        const list = agreements.get(person.user_id) ?? [];
        const entry = { id: list.length + 1, signed_on: signedOn, document, recorded_by_name: me.name, created_at: new Date().toISOString() };
        agreements.set(person.user_id, [...list, entry]);
        const previous = list.at(-1);
        log("creator_agreement", person, {
          before: previous ? { signed_on: previous.signed_on, document: previous.document } : null,
          after: { signed_on: signedOn, document },
        }, null);
        return route.fulfill(json(entry));
      }

      if (reason.length < 5) return route.fulfill(dbError("alasan_wajib"));

      if (path === "/rest/v1/rpc/admin_set_role") {
        const role = String(body?.p_role ?? "");
        const action = String(body?.p_action ?? "");
        if (!["creator", "reviewer", "admin"].includes(role)) return route.fulfill(dbError("peran_tidak_valid"));
        const owned = person.roles.includes(role);
        if (action === "tambah" && owned) return route.fulfill(dbError("peran_sudah_ada"));
        if (action === "cabut" && !owned) return route.fulfill(dbError("peran_tidak_ada"));
        if (action === "cabut" && role === "admin" && people.filter((item) => item.roles.includes("admin")).length <= 1) {
          return route.fulfill(dbError("admin_terakhir"));
        }
        const next = action === "tambah" ? [...person.roles, role] : person.roles.filter((item) => item !== role);
        rolesById.set(person.user_id, next);
        log(action === "tambah" ? "role_add" : "role_remove", person, { role, roles_before: person.roles, roles_after: next });
        roleHistory.set(person.user_id, [
          ...(roleHistory.get(person.user_id) ?? []),
          { action, role, reason, admin_name: me.name, created_at: new Date().toISOString() },
        ]);
        return route.fulfill(json(next));
      }

      if (path === "/rest/v1/rpc/admin_adjust_xp") {
        const amount = Number(body?.p_amount);
        if (!Number.isInteger(amount) || amount === 0 || Math.abs(amount) > 100000) return route.fulfill(dbError("jumlah_tidak_valid"));
        const total = (xpTotals.get(person.user_id) ?? 0) + amount;
        if (total < 0) return route.fulfill(dbError("xp_negatif"));
        xpTotals.set(person.user_id, total);
        log("xp_correction", person, { amount, total_after: total });
        corrections.set(person.user_id, [...(corrections.get(person.user_id) ?? []), { amount, reason, created_at: new Date().toISOString() }]);
        return route.fulfill(json(total));
      }

      if (path === "/rest/v1/rpc/admin_grant_membership") {
        const now = new Date();
        const days = body?.p_days === null || body?.p_days === undefined ? null : Number(body.p_days);
        for (const grant of activeGrants(person.user_id)) {
          grant.revoked_at = now.toISOString();
          grant.revoke_reason = "Diganti pemberian manual baru";
        }
        const list = grants.get(person.user_id) ?? [];
        list.push({
          id: list.length + 1,
          tier: body?.p_tier === "pro" ? "pro" : "premium",
          source: "manual",
          reason,
          starts_at: now.toISOString(),
          ends_at: days ? new Date(now.getTime() + days * 86400000).toISOString() : null,
          revoked_at: null,
          revoke_reason: null,
        });
        grants.set(person.user_id, list);
        log("membership_grant", person, { tier: list.at(-1)!.tier, days });
        return route.fulfill(json({ tier: tierOf(person.user_id), ends_at: list.at(-1)!.ends_at }));
      }

      if (path === "/rest/v1/rpc/admin_revoke_membership") {
        const active = activeGrants(person.user_id);
        if (active.length === 0) return route.fulfill(dbError("tidak_ada_membership_manual"));
        for (const grant of active) {
          grant.revoked_at = new Date().toISOString();
          grant.revoke_reason = reason;
        }
        log("membership_revoke", person, {});
        return route.fulfill(json(tierOf(person.user_id)));
      }
    }

    // Status maintenance dibaca semua orang dari server tiruan (sama dengan yang dibaca proxy).
    if (path === "/rest/v1/rpc/maintenance_status") return route.continue();

    // Draf jawaban dan waktu latihan milik pengguna yang login (PRD 7.5).
    if (path === "/rest/v1/challenge_drafts" && request.method() === "GET") {
      return route.fulfill(json(signedIn ? [...(challengeDrafts.get(signedIn.id)?.values() ?? [])] : []));
    }
    const draftRpc = path.match(/^\/rest\/v1\/rpc\/(save_challenge_draft|clear_challenge_draft|set_challenge_timer|set_challenge_drafts_interrupted)$/)?.[1];
    if (draftRpc) {
      if (!signedIn) return route.fulfill(dbError("belum_masuk"));
      const own = challengeDrafts.get(signedIn.id) ?? new Map<string, MockChallengeDraftRow>();
      challengeDrafts.set(signedIn.id, own);
      const slug = typeof body?.p_slug === "string" ? body.p_slug : "";
      if (draftRpc !== "set_challenge_drafts_interrupted" && !/^[a-z0-9-]{1,100}$/.test(slug)) return route.fulfill(dbError("isian_tidak_valid"));
      const row = own.get(slug) ?? { challenge_slug: slug, state: null, summary: null, pending_submit: false, interrupted_by: null, started_at: null, updated_at: new Date().toISOString() };
      const updatedAt = new Date().toISOString();
      if (draftRpc === "save_challenge_draft") {
        own.set(slug, { ...row, state: body?.p_state ?? null, summary: String(body?.p_summary ?? ""), pending_submit: Boolean(body?.p_pending_submit), updated_at: updatedAt });
      } else if (draftRpc === "clear_challenge_draft") {
        const next = { ...row, state: null, summary: null, pending_submit: false, interrupted_by: null, updated_at: updatedAt };
        if (next.started_at) own.set(slug, next);
        else own.delete(slug);
      } else if (draftRpc === "set_challenge_timer") {
        const startedAt = typeof body?.p_started_at === "string" ? body.p_started_at : null;
        const next = { ...row, started_at: startedAt, updated_at: updatedAt };
        if (next.started_at || next.state !== null) own.set(slug, next);
        else own.delete(slug);
      } else {
        const windowId = typeof body?.p_window === "string" ? body.p_window : null;
        own.forEach((item, key) => {
          if (item.state !== null) own.set(key, { ...item, interrupted_by: windowId });
        });
      }
      return route.fulfill(json(null));
    }

    // Status dibaca dan preferensi notifikasi milik pengguna yang login (PRD 4.4).
    if (path === "/rest/v1/notification_reads" && request.method() === "GET") {
      if (!signedIn) return route.fulfill(json([]));
      return route.fulfill(json([...(notificationStore.reads.get(signedIn.id) ?? [])].map((id) => ({ notification_id: id }))));
    }
    if (path === "/rest/v1/notification_preferences" && request.method() === "GET") {
      const saved = signedIn ? notificationStore.preferences.get(signedIn.id) : undefined;
      return route.fulfill(json(saved ? [saved] : []));
    }
    if (path === "/rest/v1/rpc/mark_notifications_read") {
      if (!signedIn) return route.fulfill(dbError("belum_masuk"));
      const ids = Array.isArray(body?.p_ids) ? (body.p_ids as unknown[]) : null;
      if (!ids || ids.length > 500 || ids.some((id) => typeof id !== "string" || id.length === 0 || id.length > 200)) return route.fulfill(dbError("isian_tidak_valid"));
      const own = notificationStore.reads.get(signedIn.id) ?? new Set<string>();
      const before = own.size;
      ids.forEach((id) => own.add(id as string));
      notificationStore.reads.set(signedIn.id, own);
      return route.fulfill(json(own.size - before));
    }
    if (path === "/rest/v1/rpc/save_notification_preferences") {
      if (!signedIn) return route.fulfill(dbError("belum_masuk"));
      const muted = Array.isArray(body?.p_muted_groups) ? (body.p_muted_groups as string[]) : null;
      if (!muted || muted.some((group) => !["progress", "content", "role"].includes(group)) || typeof body?.p_email !== "boolean") return route.fulfill(dbError("isian_tidak_valid"));
      const row = { muted_groups: [...new Set(muted)].sort(), email: body.p_email, role_muted: (body.p_role_muted ?? {}) as Record<string, string[]> };
      notificationStore.preferences.set(signedIn.id, row);
      return route.fulfill(json(row));
    }

    // Pengumuman terkirim untuk pengguna yang login, sesuai membership dan perannya.
    if (path === "/rest/v1/rpc/my_announcements") {
      if (!signedIn) return route.fulfill(dbError("tidak_login"));
      return route.continue({
        headers: {
          ...request.headers(),
          "x-test-scope": announcementScope,
          "x-test-tier": tierOf(signedIn.id, signedIn.membership) ?? "basic",
          "x-test-roles": (rolesById.get(signedIn.id) ?? signedIn.roles ?? ["student"]).join(","),
        },
      });
    }

    if (path === "/rest/v1/rpc/update_profile") {
      if (!signedIn) return route.fulfill(dbError("tidak_login"));
      signedIn.name = String(body?.new_display_name ?? "").trim();
      signedIn.bio = String(body?.new_bio ?? "").trim();
      return route.fulfill({ status: 204, body: "" });
    }

    if (path === "/rest/v1/rpc/set_appearance") {
      if (!signedIn) return route.fulfill(dbError("tidak_login"));
      signedIn.avatarId = String(body?.new_avatar_id ?? "");
      signedIn.themeId = String(body?.new_theme_id ?? "");
      return route.fulfill({ status: 204, body: "" });
    }

    if (path === "/rest/v1/rpc/change_username") {
      if (!signedIn) return route.fulfill(dbError("tidak_login"));
      const candidate = String(body?.new_username ?? "");
      const changedAt = signedIn.usernameChangedAt ? new Date(signedIn.usernameChangedAt).getTime() : 0;
      const nextAt = changedAt + 30 * 24 * 60 * 60 * 1000;
      if (signedIn.username && changedAt && nextAt > Date.now()) {
        return route.fulfill(dbError("username_jeda", new Date(nextAt).toISOString()));
      }
      const availability = options.usernames?.[candidate] ?? "tersedia";
      if (availability !== "tersedia") return route.fulfill(dbError(`username_${availability}`));
      signedIn.username = candidate;
      signedIn.usernameChangedAt = new Date().toISOString();
      return route.fulfill(json(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()));
    }

    // Progres dan XP dicatat server Next.js di server tiruan; browser membacanya dari sana.
    if (path === "/rest/v1/rpc/get_my_progress") return route.continue();
    if (path === "/rest/v1/xp_transactions") return route.continue();
    if (path === "/rest/v1/rpc/get_my_meowtype") return route.continue();
    // Achievement sendiri dari server tiruan; profil publik pengguna lain tanpa riwayat.
    if (path === "/rest/v1/rpc/get_achievement_data") {
      if (!signedIn) return route.fulfill(dbError("tidak_login"));
      if (!body?.candidate || String(body.candidate).toLowerCase() === signedIn.username?.toLowerCase()) return route.continue();
      return route.fulfill(json({ lessons: [], attempts: [], xp: [] }));
    }

    if (path === "/rest/v1/rpc/get_leaderboard") {
      if (!signedIn) return route.fulfill(dbError("tidak_login"));
      const me = signedIn;
      const myXp = 0;
      const myRank = getRank(myXp).name;
      const noPosition = { global_position: null, rank_position: null, global_total: null, rank_total: null };
      // Seperti snapshot di database: peserta lain diurutkan, lalu hanya 51 teratas Global dan
      // 51 teratas rank pengguna yang dikirim, ditambah posisi pengguna sendiri.
      const others = (options.others ?? [])
        .map((user) => ({
          user_id: user.id,
          username: user.username,
          display_name: user.name,
          avatar_id: user.avatarId ?? null,
          total_xp: xpTotals.get(user.id) ?? user.totalXp ?? 0,
          show_on_leaderboard: true,
          is_current_user: false,
          ...noPosition,
        }))
        .filter((row) => !hiddenFromLeaderboard.has(row.user_id))
        .sort((a, b) => b.total_xp - a.total_xp);
      const sameRank = others.filter((row) => getRank(row.total_xp).name === myRank);
      const sent = others.filter((row, index) => index < 51 || (sameRank.includes(row) && sameRank.indexOf(row) < 51));
      const rows = [
        ...sent,
        {
          user_id: me.id,
          username: me.username,
          display_name: me.name,
          avatar_id: me.avatarId ?? null,
          total_xp: myXp,
          show_on_leaderboard: true,
          is_current_user: true,
          global_position: others.filter((row) => row.total_xp > myXp).length + 1,
          rank_position: sameRank.filter((row) => row.total_xp > myXp).length + 1,
          global_total: others.length,
          rank_total: sameRank.length,
        },
      ];
      return route.fulfill(json(rows));
    }

    if (path === "/rest/v1/rpc/get_public_profile") {
      if (!signedIn) return route.fulfill(dbError("tidak_login"));
      const candidate = String(body?.candidate ?? "").toLowerCase();
      const me = signedIn;
      const user = (options.others ?? []).find((item) => item.username.toLowerCase() === candidate);
      const row = user
        ? { username: user.username, display_name: user.name, bio: user.bio ?? "", avatar_id: user.avatarId ?? null, theme_id: null, total_xp: user.totalXp ?? 0, is_current_user: false }
        : me.username?.toLowerCase() === candidate
          ? { username: me.username, display_name: me.name, bio: me.bio ?? "", avatar_id: me.avatarId ?? null, theme_id: me.themeId ?? null, total_xp: 0, is_current_user: true }
          : null;
      return route.fulfill(json(row ? [{ ...row, lessons_completed: 0, challenges_completed: 0, profile_public: true }] : []));
    }

    if (path === "/rest/v1/rpc/check_username") {
      const candidate = String(body?.candidate ?? "");
      return route.fulfill(json(options.usernames?.[candidate] ?? "tersedia"));
    }

    // MFA (PRD 8.3): daftar authenticator, tantangan, dan verifikasi kode.
    if (path === "/auth/v1/factors" && request.method() === "POST") {
      if (!signedIn) return route.fulfill(authError(401, "session_not_found", "Session not found"));
      const id = `faktor-${(signedIn.factors?.length ?? 0) + 1}`;
      factorsById.set(signedIn.id, signedIn.factors);
      signedIn.factors = [...(signedIn.factors ?? []), { id, status: "unverified" }];
      return route.fulfill(
        json({
          id,
          type: "totp",
          friendly_name: body?.friendly_name ?? "",
          totp: {
            qr_code: '<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180"><rect width="180" height="180" fill="#000"/></svg>',
            secret: MOCK_TOTP_SECRET,
            uri: `otpauth://totp/belajarautomation.com:${signedIn.email}?secret=${MOCK_TOTP_SECRET}`,
          },
        })
      );
    }

    const factorPath = path.match(/^\/auth\/v1\/factors\/([^/]+)(?:\/(challenge|verify))?$/);
    if (factorPath) {
      if (!signedIn) return route.fulfill(authError(401, "session_not_found", "Session not found"));
      const [, factorId, action] = factorPath;
      if (!action && request.method() === "DELETE") {
        signedIn.factors = (signedIn.factors ?? []).filter((factor) => factor.id !== factorId);
        factorsById.set(signedIn.id, signedIn.factors);
        return route.fulfill(json({ id: factorId }));
      }
      if (action === "challenge") {
        return route.fulfill(json({ id: `tantangan-${factorId}`, type: "totp", expires_at: Math.floor(Date.now() / 1000) + 300 }));
      }
      if (action === "verify") {
        if (body?.code !== MOCK_TOTP_CODE) return route.fulfill(authError(422, "mfa_verification_failed", "Invalid TOTP code entered"));
        signedIn.factors = (signedIn.factors ?? []).map((factor) => (factor.id === factorId ? { ...factor, status: "verified" } : factor));
        factorsById.set(signedIn.id, signedIn.factors);
        aal = "aal2";
        return route.fulfill(json(sessionJson(signedIn, "aal2")));
      }
    }

    if (path === "/auth/v1/signup") {
      const account: MockAccount = { id: "00000000-0000-4000-8000-000000000099", email: String(body?.email), password: "", name: "", username: null, emailConfirmed: false };
      return route.fulfill(json(userJson(account)));
    }

    if (path === "/auth/v1/recover" || path === "/auth/v1/resend") return route.fulfill(json({}));

    if (path === "/auth/v1/logout") {
      signedIn = null;
      return route.fulfill({ status: 204, body: "" });
    }

    // Pemberian membership milik pengguna sendiri (RLS). Membership bawaan akun dianggap satu
    // pemberian yang berlaku, di samping pemberian yang ditambahkan selama test.
    if (path === "/rest/v1/membership_grants" && request.method() === "GET") {
      if (!signedIn) return route.fulfill(json([]));
      const base = signedIn.membership && signedIn.membership !== "basic"
        ? [{ tier: signedIn.membership, starts_at: "2026-01-01T00:00:00Z", ends_at: signedIn.membershipEndsAt ?? null, revoked_at: null }]
        : [];
      return route.fulfill(json([...base, ...(grants.get(signedIn.id) ?? [])]));
    }

    if (path === "/auth/v1/user") {
      if (!signedIn) return route.fulfill(authError(401, "session_not_found", "Session not found"));
      if (request.method() === "PUT" && typeof body?.email === "string") signedIn.newEmail = body.email;
      return route.fulfill(json(userJson(signedIn)));
    }

    return route.fulfill(authError(404, "not_found", `Tidak ditiru: ${request.method()} ${path}`));
  });

  return {
    requests,
    // Permintaan pertama ke path tertentu, mis. "/auth/v1/signup".
    find(path: string) {
      return requests.find((request) => new URL(request.url()).pathname === path);
    },
    // Isi database konten tiruan, untuk memeriksa hasil aksi.
    content: content.state,
    // Admin memberi membership saat pengguna sedang login; endsAt null berarti Lifetime.
    grantMembership(userId: string, tier: "pro" | "premium", endsAt: string | null) {
      const list = grants.get(userId) ?? [];
      list.push({ id: list.length + 1, tier, source: "manual", reason: "Pemberian uji", starts_at: new Date(Date.now() - 60_000).toISOString(), ends_at: endsAt, revoked_at: null, revoke_reason: null });
      grants.set(userId, list);
    },
    // Admin mencabut semua membership yang berlaku saat pengguna sedang login.
    revokeMembership(userId: string) {
      for (const grant of activeGrants(userId)) {
        grant.revoked_at = new Date().toISOString();
        grant.revoke_reason = "Pencabutan uji";
      }
    },
  };
}

// Akun uji dengan id unik, agar progres XP tidak bercampur antar test yang berjalan paralel.
// Email tetap sama agar popup promosi tetap dimatikan oleh fixture.
export function uniqueMockAccount(overrides: Partial<MockAccount> = {}): MockAccount {
  return { ...MOCK_STUDENT, id: crypto.randomUUID(), ...overrides };
}
