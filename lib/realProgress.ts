"use client";

import { useEffect, useSyncExternalStore } from "react";

import { useSession } from "@/lib/session";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

// Progres belajar dan XP akun Supabase (PRD FR-05), dari fungsi database get_my_progress.
// Satu penyimpanan untuk dashboard, halaman Rank, profil, Playground, dan halaman lesson.
// Akun demo dan tamu tidak memakai modul ini (nilainya null).

export interface RealChallengeProgress {
  passed: boolean;
  bestScore: number;
  lastScore: number;
  attempts: number;
}

export interface RealProgress {
  totalXp: number;
  lessonsCompleted: number;
  challengesCompleted: number;
  // Urut dari yang paling lama selesai.
  lessons: { courseSlug: string; lessonSlug: string; completedAt: string }[];
  // Modul selesai: "<course>/modul-<id>" (PRD FR-05 v2.70).
  modules: string[];
  challenges: Record<string, RealChallengeProgress>;
}

interface ProgressDbRow {
  total_xp: number;
  lessons_completed: number;
  challenges_completed: number;
  lessons: { course_slug: string; lesson_slug: string; completed_at: string }[];
  modules?: string[] | null;
  challenges: { slug: string; passed: boolean; best_score: number; last_score: number; attempts: number }[];
}

interface State {
  userId: string | null;
  data: RealProgress | null;
}

let state: State = { userId: null, data: null };
let loadingFor: string | null = null;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

function toProgress(row: ProgressDbRow): RealProgress {
  return {
    totalXp: row.total_xp,
    lessonsCompleted: row.lessons_completed,
    challengesCompleted: row.challenges_completed,
    lessons: (row.lessons ?? []).map((item) => ({
      courseSlug: item.course_slug,
      lessonSlug: item.lesson_slug,
      completedAt: item.completed_at,
    })),
    modules: row.modules ?? [],
    challenges: Object.fromEntries(
      (row.challenges ?? []).map((item) => [
        item.slug,
        { passed: item.passed, bestScore: item.best_score, lastScore: item.last_score, attempts: Number(item.attempts) },
      ])
    ),
  };
}

async function load(userId: string) {
  const client = getSupabaseBrowserClient();
  if (!client) return;
  loadingFor = userId;
  const { data, error } = await client.rpc("get_my_progress");
  if (loadingFor !== userId) return;
  loadingFor = null;
  if (error || !data) return;
  const next = toProgress(data as ProgressDbRow);
  state = { userId, data: next };
  emit();
}

// Dipanggil setelah aksi yang mungkin menambah XP (lesson selesai, kuis atau challenge dinilai).
export async function refreshRealProgress() {
  if (state.userId) await load(state.userId);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// Mengembalikan null untuk akun demo dan tamu, atau selama progres belum termuat.
export function useRealProgress(): RealProgress | null {
  const session = useSession();
  const userId = session?.source === "supabase" ? (session.userId ?? null) : null;
  const snapshot = useSyncExternalStore(subscribe, () => state, () => state);

  useEffect(() => {
    if (!userId) return;
    if (state.userId === userId && state.data) return;
    if (loadingFor === userId) return;
    if (state.userId !== userId) {
      state = { userId, data: null };
      emit();
    }
    void load(userId);
  }, [userId]);

  return userId && snapshot.userId === userId ? snapshot.data : null;
}

// Benar untuk akun Supabase, walau progresnya belum termuat.
export function useIsRealAccount() {
  return useSession()?.source === "supabase";
}
