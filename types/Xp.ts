// Hasil pencatatan XP oleh server (PRD FR-05). Hanya ada untuk akun Supabase; akun demo
// memakai pencatatan lokal.
export interface XpOutcome {
  xpAwarded: number;
  totalXp: number;
}

// Penyelesaian modul setelah Kuis Modul lulus (PRD FR-05 v2.70).
export interface ModuleOutcome {
  xpAwarded: number;
  moduleBonus: boolean;
  courseBonus: boolean;
  totalXp: number;
}

export type LessonCompletionResult =
  | {
      ok: true;
      xpAwarded: number;
      // Lesson ini menuntaskan modulnya (XP modul, PRD FR-05 v2.70).
      moduleBonus: boolean;
      moduleTitle: string;
      courseBonus: boolean;
      totalXp: number;
      lessonsCompleted: number;
    }
  | { ok: false; message: string };
