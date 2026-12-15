"use client";

import { getSupabaseBrowserClient } from "@/lib/supabase/client";

// Draf jawaban dan waktu mulai latihan akun sungguhan, dari database (PRD 7.5, FR-16 K), agar
// jawaban yang belum dikirim dan sisa waktu sama di semua perangkat. Akun demo dan tamu tetap
// memakai localStorage (lib/challengeDrafts.ts, lib/challengeTimer.ts), yang membaca store ini
// selama akun sungguhan aktif.
//
// Akun diisi ChallengeStateSync (components/providers) dari sesi. Selama data belum termuat,
// modul pemakai tetap memakai browser; isinya dipindahkan ke database setelah termuat.

export interface StoredChallengeDraft {
  state: unknown;
  summary: string;
  updatedAt: string;
  pendingSubmit: boolean;
  interruptedBy: string | null;
}

export type StoredDrafts = Record<string, StoredChallengeDraft>;
export type StoredTimers = Record<string, number>;

interface AccountState {
  userId: string;
  // Kunci akun di localStorage (email), sama dengan useAccountKey().
  key: string;
  loaded: boolean;
  drafts: StoredDrafts;
  timers: StoredTimers;
}

export interface LocalChallengeState {
  read: (key: string) => { drafts: StoredDrafts; timers: StoredTimers };
  // Menghapus data browser akun ini setelah dipindahkan, agar draf lama tidak muncul lagi.
  remove: (key: string) => void;
}

interface DraftRow {
  challenge_slug: string;
  state: unknown;
  summary: string | null;
  pending_submit: boolean;
  interrupted_by: string | null;
  started_at: string | null;
  updated_at: string;
}

// Jeda simpan saat jawaban diketik, agar tidak memanggil database di setiap ketukan.
const SAVE_DELAY_MS = 600;
// Batas waktu mulai yang diterima database (set_challenge_timer).
const MAX_TIMER_AGE_MS = 7 * 24 * 60 * 60 * 1000;

let state: AccountState | null = null;
const listeners = new Set<() => void>();
const pendingSaves = new Map<string, number>();
let queue: Promise<void> = Promise.resolve();

function emit() {
  listeners.forEach((listener) => listener());
}

export function subscribeChallengeAccount(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// Akun sungguhan yang datanya sudah termuat, apa pun kuncinya.
export function activeChallengeAccount(): AccountState | null {
  return state?.loaded ? state : null;
}

// Data akun sungguhan untuk kunci ini bila sudah termuat; null untuk akun demo, tamu, atau saat memuat.
export function loadedChallengeAccount(key: string): AccountState | null {
  return state?.loaded && state.key === key ? state : null;
}

// Panggilan database dijalankan berurutan agar simpan, hapus, dan waktu tidak saling mendahului.
function enqueue(fn: string, args: Record<string, unknown>) {
  const client = getSupabaseBrowserClient();
  if (!client) return;
  queue = queue.then(async () => {
    const { error } = await client.rpc(fn, args);
    if (error) console.error(`Draf latihan: ${fn} gagal:`, error.message);
  });
}

function saveNow(slug: string) {
  const timer = pendingSaves.get(slug);
  if (timer !== undefined) window.clearTimeout(timer);
  pendingSaves.delete(slug);
  const draft = state?.drafts[slug];
  if (!draft) return;
  enqueue("save_challenge_draft", { p_slug: slug, p_state: draft.state, p_summary: draft.summary.slice(0, 120), p_pending_submit: draft.pendingSubmit });
}

function scheduleSave(slug: string) {
  const timer = pendingSaves.get(slug);
  if (timer !== undefined) window.clearTimeout(timer);
  pendingSaves.set(slug, window.setTimeout(() => saveNow(slug), SAVE_DELAY_MS));
}

function flushSaves() {
  [...pendingSaves.keys()].forEach(saveNow);
}

if (typeof window !== "undefined") window.addEventListener("pagehide", flushSaves);

// Mengganti draf akun sungguhan. Perubahan dikirim ke database: jawaban dengan jeda, sedangkan
// kiriman tertunda, hapus, dan tanda maintenance langsung.
export function writeAccountDrafts(next: StoredDrafts) {
  if (!state?.loaded) return;
  const previous = state.drafts;
  state = { ...state, drafts: next };
  emit();

  const interrupted = new Set<string | null>();
  for (const [slug, draft] of Object.entries(next)) {
    const before = previous[slug];
    if (before?.interruptedBy !== draft.interruptedBy && before) interrupted.add(draft.interruptedBy);
    if (before && before.state === draft.state && before.summary === draft.summary && before.pendingSubmit === draft.pendingSubmit) continue;
    if (!before || before.pendingSubmit !== draft.pendingSubmit) saveNow(slug);
    else scheduleSave(slug);
  }
  for (const slug of Object.keys(previous)) {
    if (next[slug]) continue;
    const timer = pendingSaves.get(slug);
    if (timer !== undefined) window.clearTimeout(timer);
    pendingSaves.delete(slug);
    enqueue("clear_challenge_draft", { p_slug: slug });
  }
  // Tanda maintenance selalu diubah untuk semua draf sekaligus.
  interrupted.forEach((windowId) => enqueue("set_challenge_drafts_interrupted", { p_window: windowId }));
}

export function writeAccountTimer(slug: string, startedAt: number | null) {
  if (!state?.loaded) return;
  const timers = { ...state.timers };
  if (startedAt === null) delete timers[slug];
  else timers[slug] = startedAt;
  state = { ...state, timers };
  emit();
  enqueue("set_challenge_timer", { p_slug: slug, p_started_at: startedAt === null ? null : new Date(startedAt).toISOString() });
}

// Dipanggil saat sesi berubah. Data browser akun ini dipindahkan sekali ke database setelah termuat.
export async function setChallengeAccount(account: { userId: string; key: string } | null, local: LocalChallengeState) {
  if (state?.userId === account?.userId && state?.key === account?.key) return;
  flushSaves();
  state = account ? { ...account, loaded: false, drafts: {}, timers: {} } : null;
  emit();
  const client = getSupabaseBrowserClient();
  if (!account || !client) return;

  const { data, error } = await client
    .from("challenge_drafts")
    .select("challenge_slug, state, summary, pending_submit, interrupted_by, started_at, updated_at");
  // Gagal memuat (mis. tabel belum dipasang): tetap memakai browser.
  if (error || state?.userId !== account.userId) {
    if (state?.userId === account.userId) state = null;
    emit();
    return;
  }

  const drafts: StoredDrafts = {};
  const timers: StoredTimers = {};
  for (const row of (data ?? []) as DraftRow[]) {
    if (row.state !== null) {
      drafts[row.challenge_slug] = { state: row.state, summary: row.summary ?? "", updatedAt: row.updated_at, pendingSubmit: row.pending_submit, interruptedBy: row.interrupted_by };
    }
    if (row.started_at) timers[row.challenge_slug] = new Date(row.started_at).getTime();
  }

  const browser = local.read(account.key);
  const now = Date.now();
  const movedDrafts = Object.entries(browser.drafts).filter(([slug]) => !drafts[slug]);
  const movedTimers = Object.entries(browser.timers).filter(([slug, startedAt]) => timers[slug] === undefined && now - startedAt < MAX_TIMER_AGE_MS && startedAt <= now);
  movedDrafts.forEach(([slug, draft]) => {
    drafts[slug] = { ...draft, interruptedBy: null };
  });
  movedTimers.forEach(([slug, startedAt]) => {
    timers[slug] = startedAt;
  });

  state = { ...account, loaded: true, drafts, timers };
  emit();

  movedTimers.forEach(([slug, startedAt]) => enqueue("set_challenge_timer", { p_slug: slug, p_started_at: new Date(startedAt).toISOString() }));
  movedDrafts.forEach(([slug]) => saveNow(slug));
  if (Object.keys(browser.drafts).length > 0 || Object.keys(browser.timers).length > 0) local.remove(account.key);
}
