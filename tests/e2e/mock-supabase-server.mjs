// Server Supabase tiruan untuk test e2e. Melayani panggilan dari server Next.js (Server Action,
// proxy) yang tidak bisa ditiru dengan page.route di browser:
// - GET  /auth/v1/user                  : pengguna dari token JWT tiruan (tanpa verifikasi tanda tangan).
// - POST /rest/v1/rpc/record_lesson_completion, record_challenge_attempt, record_module_completion :
//   logika XP seperti di supabase/migrations/20261109090000_xp_progress.sql dan
//   20261227090000_kuis_modul.sql, disimpan di memori per pengguna.
// - GET  /rest/v1/lesson_progress       : service role saja; lesson selesai milik p_user untuk satu
//   course (pemeriksaan Kuis Modul terbuka di Server Action).
// - POST /rest/v1/rpc/get_my_progress   : progres pengguna dari token (diteruskan dari browser).
// - GET  /rest/v1/xp_transactions       : riwayat XP milik pengguna dari token, terbaru lebih dulu
//   (seperti RLS di database; diteruskan dari browser untuk Ringkasan profil).
// - POST /rest/v1/rpc/has_role         : benar untuk peran admin bila token bersesi aal2 (token tiruan
//   tidak memuat daftar peran), dipakai Server Action revalidateBlog.
// - GET  /rest/v1/published_articles    : artikel database untuk blog. Daftar tanpa filter slug
//   hanya memuat artikel yang ditambahkan dengan listed: true, dipakai content-full-flow.spec
//   yang berjalan setelah test lain agar jumlah artikel file di blog.spec tidak berubah.
// - POST/DELETE /__test/blog-articles   : khusus test, menambah atau menghapus artikel terbit.
// - POST /__test/xp-transaction         : khusus test, menambah baris riwayat XP (mis. koreksi Admin).
// - POST /rest/v1/rpc/get_achievement_data : riwayat lesson, percobaan, dan XP milik pengguna dari token.
// - POST /__test/history                : khusus test, menambah riwayat lesson dan percobaan bertanggal.
// - POST /__test/meowtype-session       : khusus test, menambah sesi MeowType selesai (mis. kuota penuh).
// - POST /rest/v1/rpc/start_typing_session, finish_typing_session, GET /rest/v1/typing_sessions :
//   sesi MeowType (service role); POST /rest/v1/rpc/get_my_meowtype : ringkasan dari token.
// - GET  /rest/v1/course_catalog        : status katalog course yang diubah Admin (dibaca tamu).
// - POST /rest/v1/rpc/admin_set_course_catalog : service role saja; logika seperti
//   supabase/migrations/20261216090000_course_catalog.sql (tanpa pemeriksaan peran, yang sudah
//   dilakukan Server Action lewat has_role).
// - GET  /rest/v1/lesson_contents       : isi lesson hasil impor. Tamu hanya melihat yang terbit,
//   service role melihat draf juga. Berisi satu lesson contoh (DATABASE_LESSON) yang tidak punya file.
// - GET  /rest/v1/catalog_items         : status roadmap dan latihan yang diubah Admin (dibaca tamu).
// - POST /rest/v1/rpc/admin_set_catalog_item : service role saja; seperti
//   supabase/migrations/20261221090000_catalog_items_flag_stats.sql.
// - GET  /__test/audit-log?admin=<id>   : khusus test, log Admin yang dicatat fungsi di atas, untuk
//   digabung dengan log di tiruan browser (tests/e2e/fixtures/supabaseMock.ts).
// - POST /rest/v1/rpc/admin_announcements, admin_save_announcement, admin_cancel_announcement :
//   pengumuman Admin seperti supabase/migrations/20261217090000_announcements.sql. Peran Admin dan
//   aal2 diperiksa tiruan browser, yang meneruskan nama Admin lewat header x-test-admin-name.
// - POST /rest/v1/rpc/my_announcements  : pengumuman terkirim untuk pengguna; membership dan peran
//   dikirim tiruan browser lewat header x-test-tier dan x-test-roles.
//   Pengumuman dipisah per header x-test-scope agar test paralel tidak saling melihat.
// - POST /rest/v1/rpc/maintenance_status : jadwal maintenance yang berjalan dan yang terakhir selesai
//   (dibaca proxy Next.js dan browser). maintenance_bypass: benar bila token tiruan memuat peran admin.
// - POST /rest/v1/rpc/admin_maintenance_windows, admin_save_maintenance, admin_cancel_maintenance,
//   admin_end_maintenance : seperti supabase/migrations/20261218090000_maintenance.sql (peran Admin
//   dan aal2 diperiksa tiruan browser). Pengumumannya masuk ke scope test Admin.
// - POST /__test/maintenance-reset dan /__test/maintenance-shift : khusus test, menghapus jadwal atau
//   memindahkan waktu mulai jadwal berjalan ke saat ini ditambah startInMs.
// Jalankan: node tests/e2e/mock-supabase-server.mjs (otomatis lewat playwright.config.ts).
import http from "node:http";

const PORT = Number(process.env.MOCK_SUPABASE_PORT ?? 54399);
const SERVICE_ROLE_KEY = process.env.MOCK_SUPABASE_SERVICE_ROLE_KEY ?? "service-role-uji";

/** @type {Map<string, {lessons: Map<string, string>, attempts: {slug: string, score: number, passed: boolean, at: string}[], xp: Set<string>, transactions: {id: number, source_type: string, source_id: string, xp: number, created_at: string}[], totalXp: number, lessonsCompleted: number, challengesCompleted: number}>} */
const users = new Map();
let nextTransactionId = 1;
// Artikel terbit di view published_articles, per slug.
const publishedArticles = new Map();
// Isi lesson di database (tabel lesson_contents), per "course/lesson". Diisi sebelum build karena
// halaman lesson dibuat saat build.
const lessonContents = new Map([
  [
    "playwright/installation-setup",
    {
      course_slug: "playwright",
      lesson_slug: "installation-setup",
      status: "published",
      author: "Rina Penulis",
      sources: [{ title: "Dokumentasi Playwright", url: "https://playwright.dev/docs/intro" }],
      body: "## Isi dari database\n\nLesson ini dibaca dari tabel lesson_contents, bukan dari file repo.\n",
    },
  ],
]);
// Status katalog course per slug (tabel course_catalog).
const courseCatalog = new Map();
// Status roadmap dan latihan per "kind:id" (tabel catalog_items).
const catalogItems = new Map();
// Log Admin dari fungsi yang dijalankan server (tabel admin_audit_logs).
const auditLog = [];
// Pengumuman Admin (tabel announcements), masing-masing dengan scope test.
const announcements = [];

// Jadwal yang waktunya lewat dianggap terkirim pada waktu jadwalnya.
function effectiveAnnouncement(item) {
  const due = item.status === "terjadwal" && Date.parse(item.scheduled_at) <= Date.now();
  const row = { ...item };
  delete row.scope;
  return due ? { ...row, status: "terkirim", sent_at: item.scheduled_at } : row;
}

// Jadwal maintenance (tabel maintenance_windows), terlama dulu.
let maintenanceWindows = [];

const ANNOUNCEMENT_TARGETS = { semua: [null], membership: ["basic", "pro", "premium"], peran: ["student", "creator", "reviewer", "admin"] };

function userState(id) {
  if (!users.has(id)) {
    users.set(id, { lessons: new Map(), attempts: [], xp: new Set(), transactions: [], totalXp: 0, lessonsCompleted: 0, challengesCompleted: 0, typing: [] });
  }
  return users.get(id);
}

// MeowType (migrasi 20261228090000_meowtype.sql): hari dan minggu (Senin) WIB sebagai nomor hari.
const wibDay = (time) => Math.floor((time + 7 * 3_600_000) / 86_400_000);
const wibWeek = (time) => wibDay(time) - ((wibDay(time) + 3) % 7);

function meowtypeLedger(state, now) {
  const done = state.typing.filter((item) => item.status === "selesai");
  return {
    dayBest: Math.max(0, ...done.filter((item) => wibDay(item.finishedAt) === wibDay(now)).map((item) => item.score)),
    weekXp: done.filter((item) => wibDay(item.finishedAt) >= wibWeek(now)).reduce((sum, item) => sum + item.xp, 0),
    lifetimeXp: done.reduce((sum, item) => sum + item.xp, 0),
  };
}

const beats = (a, b) => !b || a.score > b.score || (a.score === b.score && (a.wpm > b.wpm || (a.wpm === b.wpm && a.accuracy > b.accuracy)));

function meowtypeRecords(state) {
  const best = new Map();
  for (const item of state.typing.filter((row) => row.status === "selesai")) {
    const key = `${item.mode}/${item.language}/${item.level}`;
    if (beats(item, best.get(key))) best.set(key, item);
  }
  return [...best.values()].map(({ mode, language, level, score, wpm, accuracy }) => ({ mode, language, level, score, wpm, accuracy }));
}

function decodeJwt(token) {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
    return payload && typeof payload.sub === "string" ? payload : null;
  } catch {
    return null;
  }
}

function bearer(req) {
  const header = req.headers.authorization ?? "";
  return header.startsWith("Bearer ") ? header.slice(7) : "";
}

function addXp(state, type, source, xp) {
  const key = `${type}:${source}`;
  if (xp <= 0 || state.xp.has(key)) return 0;
  state.xp.add(key);
  state.totalXp += xp;
  state.transactions.push({ id: nextTransactionId++, source_type: type, source_id: source, xp, created_at: new Date().toISOString() });
  return xp;
}

// Penyelesaian modul (migrasi 20261227090000_kuis_modul.sql): XP modul bila seluruh lesson selesai
// dan Kuis Modul (bila ada) lulus, lalu bonus course bila seluruh modul course selesai.
function completeModule(state, body) {
  const moduleLessons = Array.isArray(body.p_module_lessons) ? body.p_module_lessons : [];
  const quizPassed = !body.p_module_quiz || state.attempts.some((item) => item.slug === body.p_module_quiz && item.passed);
  let moduleXp = 0;
  let courseXp = 0;
  if (moduleLessons.length > 0 && moduleLessons.every((slug) => state.lessons.has(`${body.p_course}/${slug}`)) && quizPassed) {
    moduleXp = addXp(state, "module", `${body.p_course}/${body.p_module}`, body.p_module_xp);
  }
  const courseModules = Array.isArray(body.p_course_modules) ? body.p_course_modules : [];
  if (courseModules.length > 0 && courseModules.every((key) => state.xp.has(`module:${body.p_course}/${key}`))) {
    courseXp = addXp(state, "course", body.p_course, body.p_course_xp);
  }
  return [moduleXp, courseXp];
}

function send(res, status, body) {
  res.writeHead(status, {
    "content-type": "application/json",
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "*",
  });
  res.end(body === undefined ? "" : JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
  });
}

function progressOf(id) {
  const state = userState(id);
  const bySlug = new Map();
  for (const attempt of state.attempts) {
    const current = bySlug.get(attempt.slug) ?? { slug: attempt.slug, passed: false, best_score: 0, last_score: 0, attempts: 0 };
    current.passed ||= attempt.passed;
    current.best_score = Math.max(current.best_score, attempt.score);
    current.last_score = attempt.score;
    current.attempts += 1;
    bySlug.set(attempt.slug, current);
  }
  return {
    total_xp: state.totalXp,
    lessons_completed: state.lessonsCompleted,
    challenges_completed: state.challengesCompleted,
    lessons: [...state.lessons].map(([key, at]) => {
      const [course_slug, lesson_slug] = key.split("/");
      return { course_slug, lesson_slug, completed_at: at };
    }),
    modules: state.transactions.filter((item) => item.source_type === "module").map((item) => item.source_id),
    challenges: [...bySlug.values()],
  };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${PORT}`);
  if (req.method === "OPTIONS") return send(res, 204);
  if (url.pathname === "/health") return send(res, 200, { ok: true });

  // Khusus test: menetapkan total XP awal pengguna, mis. untuk menguji naik rank.
  if (url.pathname === "/__test/seed" && req.method === "POST") {
    const body = await readBody(req);
    if (typeof body.user !== "string") return send(res, 400, { message: "user wajib diisi" });
    userState(body.user).totalXp = Number(body.totalXp ?? 0);
    return send(res, 200, { ok: true });
  }

  // Khusus test: menambah baris riwayat XP, mis. koreksi XP oleh Admin (source_type correction).
  if (url.pathname === "/__test/xp-transaction" && req.method === "POST") {
    const body = await readBody(req);
    if (typeof body.user !== "string") return send(res, 400, { message: "user wajib diisi" });
    const state = userState(body.user);
    const xp = Number(body.xp ?? 0);
    state.totalXp += xp;
    state.transactions.push({ id: nextTransactionId++, source_type: String(body.type), source_id: String(body.source), xp, created_at: new Date().toISOString() });
    return send(res, 200, { ok: true });
  }

  // Khusus test: menambah riwayat lesson dan percobaan latihan dengan waktu tertentu, untuk
  // achievement yang bergantung pada hari dan jam (mis. 3 hari berturut-turut).
  if (url.pathname === "/__test/history" && req.method === "POST") {
    const body = await readBody(req);
    if (typeof body.user !== "string") return send(res, 400, { message: "user wajib diisi" });
    const state = userState(body.user);
    for (const lesson of body.lessons ?? []) {
      const key = `${lesson.course}/${lesson.lesson}`;
      if (!state.lessons.has(key)) state.lessonsCompleted += 1;
      state.lessons.set(key, lesson.at);
    }
    for (const attempt of body.attempts ?? []) {
      state.attempts.push({ slug: attempt.slug, type: attempt.type, score: attempt.score, passed: Boolean(attempt.passed), at: attempt.at });
    }
    return send(res, 200, { ok: true });
  }

  // Khusus test: artikel terbit untuk blog.
  if (url.pathname === "/__test/blog-articles" && req.method === "POST") {
    const body = await readBody(req);
    if (typeof body.slug !== "string") return send(res, 400, { message: "slug wajib diisi" });
    publishedArticles.set(body.slug, body);
    return send(res, 200, { ok: true });
  }
  if (url.pathname === "/__test/blog-articles" && req.method === "DELETE") {
    publishedArticles.delete(url.searchParams.get("slug") ?? "");
    return send(res, 200, { ok: true });
  }

  if (url.pathname === "/rest/v1/published_articles" && req.method === "GET") {
    const filter = url.searchParams.get("slug");
    if (!filter?.startsWith("eq.")) return send(res, 200, [...publishedArticles.values()].filter((article) => article.listed));
    const article = publishedArticles.get(filter.slice(3));
    return send(res, 200, article ? [article] : []);
  }

  const token = bearer(req);

  if (url.pathname === "/rest/v1/rpc/has_role" && req.method === "POST") {
    const body = await readBody(req);
    const payload = decodeJwt(token);
    return send(res, 200, Boolean(payload && body.required_role === "admin" && payload.aal === "aal2"));
  }
  const isServiceRole = token === SERVICE_ROLE_KEY || req.headers.apikey === SERVICE_ROLE_KEY;

  if (url.pathname === "/rest/v1/lesson_contents" && req.method === "GET") {
    const course = url.searchParams.get("course_slug")?.replace(/^eq\./, "");
    const lesson = url.searchParams.get("lesson_slug")?.replace(/^eq\./, "");
    const rows = [...lessonContents.values()].filter(
      (row) => (!course || row.course_slug === course) && (!lesson || row.lesson_slug === lesson) && (isServiceRole || row.status === "published")
    );
    return send(res, 200, rows);
  }

  if (url.pathname === "/__test/audit-log" && req.method === "GET") {
    const admin = url.searchParams.get("admin");
    return send(res, 200, auditLog.filter((entry) => entry.admin_id === admin));
  }

  if (url.pathname === "/rest/v1/course_catalog" && req.method === "GET") {
    return send(res, 200, [...courseCatalog.values()]);
  }

  if (url.pathname === "/rest/v1/catalog_items" && req.method === "GET") {
    return send(res, 200, [...catalogItems.values()]);
  }

  if (url.pathname === "/rest/v1/rpc/admin_set_catalog_item" && req.method === "POST") {
    if (!isServiceRole) return send(res, 401, { code: "42501", message: "permission denied" });
    const body = await readBody(req);
    const reason = String(body.p_reason ?? "").trim();
    if (reason.length < 5) return send(res, 400, { code: "P0001", message: "alasan_wajib" });
    if (body.p_before === body.p_active) return send(res, 400, { code: "P0001", message: "status_sama" });
    const row = { kind: body.p_kind, item_id: body.p_id, active: body.p_active };
    catalogItems.set(`${row.kind}:${row.item_id}`, row);
    auditLog.push({
      id: 100000 + auditLog.length,
      action: "catalog_item_update",
      reason,
      details: { kind: body.p_kind, item_id: body.p_id, judul: body.p_title, before: body.p_before, after: body.p_active },
      created_at: new Date().toISOString(),
      admin_id: body.p_admin,
      target_user: null,
      target_name: null,
      target_username: null,
    });
    return send(res, 200, row);
  }

  if (url.pathname === "/rest/v1/rpc/admin_set_course_catalog" && req.method === "POST") {
    if (!isServiceRole) return send(res, 401, { code: "42501", message: "permission denied" });
    const body = await readBody(req);
    const reason = String(body.p_reason ?? "").trim();
    if (reason.length < 5) return send(res, 400, { code: "P0001", message: "alasan_wajib" });
    const before = body.p_before ?? {};
    const slug = String(body.p_slug);
    const studied = [...users.values()].some((state) => [...state.lessons.keys()].some((key) => key.startsWith(`${slug}/`)));
    if (before.access === "free" && body.p_access === "premium" && studied) {
      return send(res, 400, { code: "P0001", message: "course_sudah_dipelajari" });
    }
    const previous = courseCatalog.get(slug);
    const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
    const released_at =
      body.p_availability === "coming-soon" ? null : before.availability === "coming-soon" ? today : (previous?.released_at ?? null);
    const row = { course_slug: slug, availability: body.p_availability, content_status: body.p_content_status, access: body.p_access, released_at };
    courseCatalog.set(slug, row);
    auditLog.push({
      id: 100000 + auditLog.length,
      action: "catalog_course_update",
      reason,
      details: {
        course_slug: slug,
        judul: body.p_title,
        before,
        after: { availability: body.p_availability, content_status: body.p_content_status, access: body.p_access },
      },
      created_at: new Date().toISOString(),
      admin_id: body.p_admin,
      target_user: null,
      target_name: null,
      target_username: null,
    });
    return send(res, 200, row);
  }

  if (url.pathname === "/__test/maintenance-reset" && req.method === "POST") {
    maintenanceWindows = [];
    return send(res, 200, { ok: true });
  }

  if (url.pathname === "/__test/maintenance-shift" && req.method === "POST") {
    const body = await readBody(req);
    const current = maintenanceWindows.find((item) => item.status === "terjadwal");
    if (!current) return send(res, 404, { message: "tidak ada jadwal" });
    const duration = Date.parse(current.estimated_end_at) - Date.parse(current.start_at);
    const start = Date.now() + Number(body.startInMs ?? 0);
    current.start_at = new Date(start).toISOString();
    current.estimated_end_at = new Date(start + duration).toISOString();
    return send(res, 200, current);
  }

  if (url.pathname === "/rest/v1/rpc/maintenance_status") {
    const current = maintenanceWindows.find((item) => item.status === "terjadwal");
    const ended = maintenanceWindows.filter((item) => item.status === "selesai").at(-1);
    return send(res, 200, {
      current: current ? { id: current.id, start_at: current.start_at, estimated_end_at: current.estimated_end_at, prep_minutes: current.prep_minutes, message: current.message } : null,
      last_ended: ended ? { id: ended.id, start_at: ended.start_at, ended_at: ended.ended_at } : null,
    });
  }

  if (url.pathname === "/rest/v1/rpc/maintenance_bypass") {
    const payload = decodeJwt(token);
    if (!payload) return send(res, 401, { code: "42501", message: "permission denied" });
    return send(res, 200, Array.isArray(payload.app_roles) && payload.app_roles.includes("admin"));
  }

  if (url.pathname.startsWith("/rest/v1/rpc/admin_") && url.pathname.includes("maintenance")) {
    const payload = decodeJwt(token);
    if (!payload) return send(res, 401, { code: "42501", message: "permission denied" });
    const body = await readBody(req);
    const fail = (message) => send(res, 400, { code: "P0001", message });
    const adminName = String(req.headers["x-test-admin-name"] ?? "");
    const scope = String(req.headers["x-test-scope"] ?? "");
    const snapshot = (item) => ({ start_at: item.start_at, estimated_end_at: item.estimated_end_at, prep_minutes: item.prep_minutes, message: item.message, status: item.status });
    const logMaintenance = (action, item, before) =>
      auditLog.push({
        id: 100000 + auditLog.length,
        action,
        reason: String(body.p_reason).trim(),
        details: { maintenance_id: item.id, before, after: snapshot(item) },
        created_at: new Date().toISOString(),
        admin_id: payload.sub,
        target_user: null,
        target_name: null,
        target_username: null,
      });
    const announce = () => {
      const now = new Date().toISOString();
      announcements.push({ id: crypto.randomUUID(), scope, title: body.p_notice_title, body: body.p_notice_body, href: "", group: "system", target_type: "semua", target_value: null, status: "terkirim", scheduled_at: null, sent_at: now, created_by: payload.sub, created_by_name: adminName, created_at: now });
    };
    const find = () => maintenanceWindows.find((item) => item.id === body.p_id);
    const isActive = (item) => Date.parse(item.start_at) <= Date.now();

    if (url.pathname === "/rest/v1/rpc/admin_maintenance_windows") {
      return send(res, 200, [...maintenanceWindows].reverse());
    }
    if (String(body.p_reason ?? "").trim().length < 5) return fail("alasan_wajib");

    if (url.pathname === "/rest/v1/rpc/admin_save_maintenance") {
      const prep = Number(body.p_prep_minutes);
      if (![5, 10, 20, 30, 60].includes(prep)) return fail("persiapan_tidak_valid");
      if (!body.p_start_at) return fail("mulai_wajib");
      if (Date.parse(body.p_start_at) < Date.now() + (prep - 1) * 60_000) return fail("mulai_terlalu_cepat");
      if (!body.p_estimated_end_at || Date.parse(body.p_estimated_end_at) <= Date.parse(body.p_start_at)) return fail("selesai_tidak_valid");
      const message = String(body.p_message ?? "").trim();
      if (!message) return fail("pesan_wajib");
      const fields = { start_at: new Date(body.p_start_at).toISOString(), estimated_end_at: new Date(body.p_estimated_end_at).toISOString(), prep_minutes: prep, message };
      if (body.p_id) {
        const item = find();
        if (!item) return fail("maintenance_tidak_ditemukan");
        if (item.status !== "terjadwal") return fail("maintenance_sudah_berakhir");
        if (isActive(item)) return fail("maintenance_aktif");
        const before = snapshot(item);
        Object.assign(item, fields);
        announce();
        logMaintenance("maintenance_update", item, before);
        return send(res, 200, item);
      }
      if (maintenanceWindows.some((item) => item.status === "terjadwal")) return fail("maintenance_sudah_dijadwalkan");
      const item = { id: crypto.randomUUID(), ...fields, status: "terjadwal", created_by: payload.sub, created_by_name: adminName, created_at: new Date().toISOString(), ended_at: null, ended_by_name: null };
      maintenanceWindows.push(item);
      announce();
      logMaintenance("maintenance_schedule", item, null);
      return send(res, 200, item);
    }

    const item = find();
    if (!item) return fail("maintenance_tidak_ditemukan");
    const before = snapshot(item);

    if (url.pathname === "/rest/v1/rpc/admin_cancel_maintenance") {
      if (item.status !== "terjadwal") return fail("maintenance_sudah_berakhir");
      if (isActive(item)) return fail("maintenance_aktif");
      item.status = "dibatalkan";
      announce();
      logMaintenance("maintenance_cancel", item, before);
      return send(res, 200, item);
    }

    if (url.pathname === "/rest/v1/rpc/admin_end_maintenance") {
      if (item.status !== "terjadwal" || !isActive(item)) return fail("maintenance_belum_aktif");
      Object.assign(item, { status: "selesai", ended_at: new Date().toISOString(), ended_by_name: adminName });
      logMaintenance("maintenance_end", item, before);
      return send(res, 200, item);
    }
  }

  if (url.pathname.startsWith("/rest/v1/rpc/") && url.pathname.includes("announcement")) {
    const payload = decodeJwt(token);
    if (!payload) return send(res, 401, { code: "42501", message: "permission denied" });
    const scope = String(req.headers["x-test-scope"] ?? "");
    const inScope = announcements.filter((item) => item.scope === scope);
    const body = await readBody(req);
    const fail = (message) => send(res, 400, { code: "P0001", message });
    const logAnnouncement = (action, item, extra = {}) =>
      auditLog.push({
        id: 100000 + auditLog.length,
        action,
        reason: null,
        details: { announcement_id: item.id, judul: item.title, target_type: item.target_type, target_value: item.target_value, scheduled_at: item.scheduled_at, ...extra },
        created_at: new Date().toISOString(),
        admin_id: payload.sub,
        target_user: null,
        target_name: null,
        target_username: null,
      });

    if (url.pathname === "/rest/v1/rpc/admin_announcements") {
      const rows = inScope.map(effectiveAnnouncement).sort((a, b) => b.created_at.localeCompare(a.created_at));
      return send(res, 200, { rows, audience: {} });
    }

    if (url.pathname === "/rest/v1/rpc/admin_save_announcement") {
      const mode = body.p_mode;
      const title = String(body.p_title ?? "").trim();
      const text = String(body.p_body ?? "").trim();
      const href = String(body.p_href ?? "").trim();
      if (!["draf", "kirim", "jadwal"].includes(mode)) return fail("isian_tidak_valid");
      if (!title) return fail("judul_wajib");
      if (mode !== "draf" && !text) return fail("isi_wajib");
      if (href && !/^\/([^/\s][^\s]*)?$/.test(href)) return fail("tautan_tidak_valid");
      if (!(ANNOUNCEMENT_TARGETS[body.p_target_type] ?? []).includes(body.p_target_value ?? null)) return fail("target_tidak_valid");
      if (mode === "jadwal" && !body.p_scheduled_at) return fail("jadwal_wajib");
      if (mode === "jadwal" && Date.parse(body.p_scheduled_at) <= Date.now()) return fail("jadwal_lewat");
      const existing = body.p_id ? inScope.find((item) => item.id === body.p_id) : undefined;
      if (body.p_id && !existing) return fail("pengumuman_tidak_ditemukan");
      if (existing && existing.status !== "draf") return fail("bukan_draf");
      const now = new Date().toISOString();
      const fields = {
        title,
        body: text,
        href,
        group: body.p_group,
        target_type: body.p_target_type,
        target_value: body.p_target_value ?? null,
        status: mode === "kirim" ? "terkirim" : mode === "jadwal" ? "terjadwal" : "draf",
        scheduled_at: mode === "jadwal" ? new Date(body.p_scheduled_at).toISOString() : null,
        sent_at: mode === "kirim" ? now : null,
      };
      const item = existing
        ? Object.assign(existing, fields)
        : { id: crypto.randomUUID(), scope, ...fields, created_by: payload.sub, created_by_name: String(req.headers["x-test-admin-name"] ?? ""), created_at: now };
      if (!existing) announcements.push(item);
      logAnnouncement(mode === "kirim" ? "announcement_send" : mode === "jadwal" ? "announcement_schedule" : "announcement_draft", item, { edited_draft: Boolean(existing) });
      return send(res, 200, effectiveAnnouncement(item));
    }

    if (url.pathname === "/rest/v1/rpc/admin_cancel_announcement") {
      const item = inScope.find((entry) => entry.id === body.p_id);
      if (!item) return fail("pengumuman_tidak_ditemukan");
      if (effectiveAnnouncement(item).status === "terkirim" && item.status === "terjadwal") return fail("sudah_terkirim");
      if (item.status !== "terjadwal") return fail("bukan_terjadwal");
      item.status = "dibatalkan";
      logAnnouncement("announcement_cancel", item);
      return send(res, 200, effectiveAnnouncement(item));
    }

    if (url.pathname === "/rest/v1/rpc/my_announcements") {
      const tier = String(req.headers["x-test-tier"] ?? "basic");
      const roles = String(req.headers["x-test-roles"] ?? "student").split(",");
      const rows = inScope
        .map(effectiveAnnouncement)
        .filter((item) => item.status === "terkirim")
        .filter((item) => item.target_type === "semua" || (item.target_type === "membership" ? item.target_value === tier : roles.includes(item.target_value)))
        .sort((a, b) => b.sent_at.localeCompare(a.sent_at))
        .map((item) => ({ id: item.id, title: item.title, body: item.body, href: item.href, group: item.group, sent_at: item.sent_at }));
      return send(res, 200, rows);
    }
  }

  if (url.pathname === "/auth/v1/user" && req.method === "GET") {
    const payload = decodeJwt(token);
    if (!payload) return send(res, 401, { code: 401, error_code: "bad_jwt", msg: "invalid JWT" });
    return send(res, 200, { id: payload.sub, aud: "authenticated", role: "authenticated", email: payload.email ?? "" });
  }

  if (url.pathname === "/rest/v1/rpc/get_my_progress") {
    const payload = decodeJwt(token);
    if (!payload) return send(res, 401, { code: "42501", message: "permission denied" });
    return send(res, 200, progressOf(payload.sub));
  }

  // Data achievement milik pengguna dari token (migrasi 20261214090000_achievement_data.sql).
  if (url.pathname === "/rest/v1/rpc/get_achievement_data") {
    const payload = decodeJwt(token);
    if (!payload) return send(res, 401, { code: "42501", message: "permission denied" });
    const state = userState(payload.sub);
    return send(res, 200, {
      lessons: [...state.lessons].map(([key, at]) => {
        const [course_slug, lesson_slug] = key.split("/");
        return { course_slug, lesson_slug, completed_at: at };
      }),
      modules: state.transactions.filter((item) => item.source_type === "module").map((item) => ({ module: item.source_id, completed_at: item.created_at })),
      attempts: state.attempts.map((item) => ({ challenge_slug: item.slug, challenge_type: item.type, score: item.score, passed: item.passed, created_at: item.at })),
      xp: state.transactions.map((item) => ({ xp: item.xp, created_at: item.created_at })),
    });
  }

  if (url.pathname === "/rest/v1/xp_transactions" && req.method === "GET") {
    const payload = decodeJwt(token);
    if (!payload) return send(res, 401, { code: "42501", message: "permission denied" });
    const limit = Number(url.searchParams.get("limit") ?? 1000);
    const rows = [...userState(payload.sub).transactions].reverse().slice(0, limit);
    return send(res, 200, rows);
  }

  // Khusus test: riwayat MeowType selesai dengan XP tertentu, mis. kuota minggu ini sudah penuh.
  if (url.pathname === "/__test/meowtype-session" && req.method === "POST") {
    const body = await readBody(req);
    if (typeof body.user !== "string") return send(res, 400, { message: "user wajib diisi" });
    const state = userState(body.user);
    const at = body.finishedAt ? Date.parse(body.finishedAt) : Date.now();
    const xp = Number(body.xp ?? 0);
    state.typing.push({ id: `lama-${state.typing.length}`, mode: body.mode ?? "code-sprint", language: body.language ?? "javascript", level: body.level ?? "mudah", score: Number(body.score ?? 0), wpm: Number(body.wpm ?? 0), accuracy: Number(body.accuracy ?? 0), xp, status: "selesai", startedAt: at, finishedAt: at });
    if (xp > 0) addXp(state, "meowtype", `sesi/lama-${state.typing.length}`, xp);
    return send(res, 200, { ok: true });
  }

  if (url.pathname === "/rest/v1/rpc/start_typing_session") {
    if (!isServiceRole) return send(res, 401, { code: "42501", message: "permission denied" });
    const body = await readBody(req);
    const state = userState(body.p_user);
    const now = Date.now();
    if (state.typing.filter((item) => item.startedAt > now - 60_000).length >= Number(body.p_max_per_minute)) return send(res, 200, { error: "terlalu-sering" });
    const id = crypto.randomUUID();
    state.typing.push({ id, text_id: body.p_text_id, mode: body.p_mode, language: body.p_language, level: body.p_level, time_limit_seconds: body.p_time_limit, status: "berjalan", startedAt: now });
    return send(res, 200, { id, started_at: new Date(now).toISOString() });
  }

  if (url.pathname === "/rest/v1/typing_sessions" && req.method === "GET") {
    if (!isServiceRole) return send(res, 401, { code: "42501", message: "permission denied" });
    const id = (url.searchParams.get("id") ?? "").replace(/^eq\./, "");
    const user = (url.searchParams.get("user_id") ?? "").replace(/^eq\./, "");
    const row = userState(user).typing.find((item) => item.id === id);
    return send(res, 200, row ? [{ id: row.id, text_id: row.text_id, mode: row.mode, language: row.language, level: row.level, time_limit_seconds: row.time_limit_seconds, status: row.status }] : []);
  }

  if (url.pathname === "/rest/v1/rpc/finish_typing_session") {
    if (!isServiceRole) return send(res, 401, { code: "42501", message: "permission denied" });
    const body = await readBody(req);
    const state = userState(body.p_user);
    const session = state.typing.find((item) => item.id === body.p_session);
    if (!session) return send(res, 400, { code: "P0001", message: "sesi_tidak_ditemukan", details: null, hint: null });
    if (session.status !== "berjalan") return send(res, 400, { code: "P0001", message: "sesi_sudah_dikirim", details: null, hint: null });
    const now = Date.now();
    let reason = body.p_reject ?? null;
    if (!reason && body.p_wpm > body.p_max_wpm) reason = "wpm-tidak-wajar";
    const ledger = meowtypeLedger(state, now);
    const recordBefore = meowtypeRecords(state).find((item) => item.mode === session.mode && item.language === session.language && item.level === session.level);
    const room = Math.max(0, Math.min(body.p_weekly_cap - ledger.weekXp, body.p_lifetime_cap - ledger.lifetimeXp));
    const awarded = reason ? 0 : Math.min(Math.max(0, body.p_score - ledger.dayBest), room);
    Object.assign(session, { status: reason ? "ditolak" : "selesai", finishedAt: now, score: body.p_score, wpm: body.p_wpm, accuracy: body.p_accuracy, xp: awarded });
    if (awarded > 0) addXp(state, "meowtype", `sesi/${session.id}`, awarded);
    return send(res, 200, {
      status: session.status,
      reason,
      xp_awarded: awarded,
      day_best_before: ledger.dayBest,
      day_best: reason ? ledger.dayBest : Math.max(ledger.dayBest, body.p_score),
      week_xp: ledger.weekXp + awarded,
      lifetime_xp: ledger.lifetimeXp + awarded,
      personal_best: !reason && beats(session, recordBefore),
      total_xp: state.totalXp,
    });
  }

  if (url.pathname === "/rest/v1/rpc/get_my_meowtype") {
    const payload = decodeJwt(token);
    if (!payload) return send(res, 401, { code: "42501", message: "permission denied" });
    const state = userState(payload.sub);
    const ledger = meowtypeLedger(state, Date.now());
    return send(res, 200, { week_xp: ledger.weekXp, lifetime_xp: ledger.lifetimeXp, today_best: ledger.dayBest, records: meowtypeRecords(state) });
  }

  if (url.pathname === "/rest/v1/rpc/record_lesson_completion") {
    if (!isServiceRole) return send(res, 401, { code: "42501", message: "permission denied" });
    const body = await readBody(req);
    const state = userState(body.p_user);
    const key = `${body.p_course}/${body.p_lesson}`;
    const isNew = !state.lessons.has(key);
    if (isNew) {
      state.lessons.set(key, new Date().toISOString());
      state.lessonsCompleted += 1;
    }
    const [moduleXp, courseXp] = completeModule(state, body);
    return send(res, 200, {
      is_new: isNew,
      xp_awarded: moduleXp + courseXp,
      module_bonus: moduleXp > 0,
      course_bonus: courseXp > 0,
      total_xp: state.totalXp,
      lessons_completed: state.lessonsCompleted,
    });
  }

  if (url.pathname === "/rest/v1/rpc/record_challenge_attempt") {
    if (!isServiceRole) return send(res, 401, { code: "42501", message: "permission denied" });
    const body = await readBody(req);
    const state = userState(body.p_user);
    const firstPass = Boolean(body.p_passed) && !state.attempts.some((item) => item.slug === body.p_slug && item.passed);
    state.attempts.push({ slug: body.p_slug, type: String(body.p_type), score: body.p_score, passed: Boolean(body.p_passed), at: new Date().toISOString() });
    let awarded = 0;
    if (firstPass) {
      state.challengesCompleted += 1;
      awarded = addXp(state, body.p_type === "quiz" ? "quiz" : "challenge", body.p_slug, body.p_xp);
    }
    return send(res, 200, { first_pass: firstPass, xp_awarded: awarded, total_xp: state.totalXp, challenges_completed: state.challengesCompleted });
  }

  if (url.pathname === "/rest/v1/rpc/record_module_completion") {
    if (!isServiceRole) return send(res, 401, { code: "42501", message: "permission denied" });
    const body = await readBody(req);
    const state = userState(body.p_user);
    const [moduleXp, courseXp] = completeModule(state, body);
    return send(res, 200, { xp_awarded: moduleXp + courseXp, module_bonus: moduleXp > 0, course_bonus: courseXp > 0, total_xp: state.totalXp });
  }

  if (url.pathname === "/rest/v1/lesson_progress" && req.method === "GET") {
    if (!isServiceRole) return send(res, 401, { code: "42501", message: "permission denied" });
    const user = (url.searchParams.get("user_id") ?? "").replace(/^eq\./, "");
    const course = (url.searchParams.get("course_slug") ?? "").replace(/^eq\./, "");
    const rows = [...userState(user).lessons.keys()]
      .filter((item) => item.startsWith(`${course}/`))
      .map((item) => ({ lesson_slug: item.slice(course.length + 1) }));
    return send(res, 200, rows);
  }

  return send(res, 404, { code: "PGRST404", message: `Tidak ditiru: ${req.method} ${url.pathname}` });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Supabase tiruan berjalan di http://127.0.0.1:${PORT}`);
});
