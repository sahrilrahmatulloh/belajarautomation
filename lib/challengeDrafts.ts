"use client";

import { useSyncExternalStore } from "react";

import { activeChallengeAccount, loadedChallengeAccount, StoredChallengeDraft, subscribeChallengeAccount, writeAccountDrafts } from "@/lib/challengeSessionState";
import { useSession } from "@/lib/session";

// Jawaban latihan yang belum dikirim, disimpan setiap kali jawaban berubah agar tidak hilang saat
// maintenance (PRD FR-16 K). Akun sungguhan menyimpannya di database (lib/challengeSessionState.ts,
// PRD 7.5); akun demo dan tamu per akun di localStorage.
const STORAGE_KEY = "belajarautomation-challenge-drafts";
const GUEST = "tamu";

// summary: ringkasan untuk halaman maintenance, mis. "7 dari 10 soal terjawab". pendingSubmit:
// dikirim saat maintenance Aktif, lalu dikirim otomatis setelahnya. interruptedBy: jadwal
// maintenance yang memotong pengerjaan, untuk ajakan melanjutkan.
export type ChallengeDraft = StoredChallengeDraft;

type AccountDrafts = Record<string, ChallengeDraft>;
type Drafts = Record<string, AccountDrafts>;

const EMPTY: Drafts = {};
const NO_DRAFTS: AccountDrafts = {};

let cache: Drafts | null = null;
const listeners = new Set<() => void>();

function read(): Drafts {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}");
    return parsed && typeof parsed === "object" ? (parsed as Drafts) : {};
  } catch {
    return {};
  }
}

function getLocalSnapshot() {
  if (cache === null) cache = read();
  return cache;
}

// Draf akun sungguhan dari database menggantikan milik akun itu di browser.
let merged: { local: Drafts; account: AccountDrafts; key: string; value: Drafts } | null = null;

function getSnapshot(): Drafts {
  const local = getLocalSnapshot();
  const active = activeChallengeAccount();
  if (!active) return local;
  const { key, drafts: account } = active;
  if (merged?.local !== local || merged.account !== account || merged.key !== key) {
    merged = { local, account, key, value: { ...local, [key]: account } };
  }
  return merged.value;
}

export function readLocalChallengeDrafts(key: string) {
  return getLocalSnapshot()[key] ?? {};
}

export function removeLocalChallengeDrafts(key: string) {
  const all = getLocalSnapshot();
  if (!all[key]) return;
  const next = { ...all };
  delete next[key];
  write(next);
}

function write(next: Drafts) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Penyimpanan tidak tersedia; jawaban hanya bertahan di memori.
  }
  cache = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const unsubscribeAccount = subscribeChallengeAccount(listener);

  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) {
      cache = null;
      listener();
    }
  };
  window.addEventListener("storage", onStorage);

  return () => {
    listeners.delete(listener);
    unsubscribeAccount();
    window.removeEventListener("storage", onStorage);
  };
}

function updateAccount(account: string, change: (drafts: AccountDrafts) => AccountDrafts) {
  const stored = loadedChallengeAccount(account);
  if (stored) {
    writeAccountDrafts(change(stored.drafts));
    return;
  }
  const all = getLocalSnapshot();
  write({ ...all, [account]: change(all[account] ?? {}) });
}

// Dibaca langsung dari penyimpanan, mis. saat halaman baru dimuat dan hook belum menerima data.
export function hasChallengeDraft(account: string, slug: string) {
  return Boolean(getSnapshot()[account]?.[slug]);
}

export function useAccountKey() {
  return useSession()?.email ?? GUEST;
}

export function useChallengeDrafts(account: string) {
  const drafts = useSyncExternalStore(subscribe, getSnapshot, () => EMPTY);
  return drafts[account] ?? NO_DRAFTS;
}

// Menandai semua pekerjaan yang terpotong maintenance, untuk ajakan "Lanjutkan" setelahnya.
export function markDraftsInterrupted(account: string, windowId: string) {
  const drafts = getSnapshot()[account];
  if (!drafts || Object.values(drafts).every((draft) => draft.interruptedBy === windowId)) return;
  updateAccount(account, (current) => Object.fromEntries(Object.entries(current).map(([slug, draft]) => [slug, { ...draft, interruptedBy: windowId }])));
}

export function dismissInterrupted(account: string) {
  updateAccount(account, (current) => Object.fromEntries(Object.entries(current).map(([slug, draft]) => [slug, { ...draft, interruptedBy: null }])));
}

// Pengganti useState untuk jawaban latihan: setiap perubahan langsung tersimpan.
export function useChallengeDraft<T>(slug: string, initial: T, summarize: (state: T) => string) {
  const account = useAccountKey();
  const draft = useChallengeDrafts(account)[slug];
  const state = draft ? (draft.state as T) : initial;

  const setState = (next: T | ((current: T) => T)) => {
    const latest = getSnapshot()[account]?.[slug];
    const base = latest ? (latest.state as T) : initial;
    const value = typeof next === "function" ? (next as (current: T) => T)(base) : next;
    updateAccount(account, (current) => ({
      ...current,
      [slug]: { state: value, summary: summarize(value), updatedAt: new Date().toISOString(), pendingSubmit: false, interruptedBy: latest?.interruptedBy ?? null },
    }));
  };

  const setPendingSubmit = (pendingSubmit: boolean) => {
    const latest = getSnapshot()[account]?.[slug];
    if (latest) updateAccount(account, (current) => ({ ...current, [slug]: { ...latest, pendingSubmit } }));
  };

  // Dipanggil setelah jawaban terkirim atau saat mengulang dari awal.
  const clear = () => {
    if (!getSnapshot()[account]?.[slug]) return;
    updateAccount(account, (current) => Object.fromEntries(Object.entries(current).filter(([key]) => key !== slug)));
  };

  return { state, setState, clear, hasDraft: Boolean(draft), isPendingSubmit: draft?.pendingSubmit ?? false, setPendingSubmit };
}
