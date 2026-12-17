import { CourseCategory } from "./Course";

export type ChallengeDifficulty =
  | "Beginner"
  | "Intermediate"
  | "Advanced";

// Empat jenis latihan di modul course (PRD FR-04 A v2.70). Kuis menjadi Kuis Modul yang wajib
// di akhir modul; Bug Hunt, Test Case Writing, dan Locator Challenge menjadi side quest opsional.
export type ChallengeType = "quiz" | "bug-hunt" | "test-case" | "locator";

// Data publik yang tampil di daftar latihan. Isi latihan dan kunci jawaban ada di
// data/challengeDetails.ts dan hanya boleh dibaca dari kode server.
export interface Challenge {
  slug: string;
  title: string;
  description: string;
  type: ChallengeType;
  // Kategori course terkait, sama dengan Learning Center.
  category: CourseCategory;
  // Course terkait di katalog (data/courses.ts).
  courseSlug: string;
  // Modul tempat latihan berada (id modul di data/courseDetails.ts). Kuis Modul selalu di akhir
  // modul; satu modul paling banyak punya satu Kuis Modul.
  moduleId: number;
  // Hanya side quest: lesson yang diikuti side quest ini. Side quest ditawarkan di akhir lesson
  // tersebut dan tampil setelahnya di halaman course.
  afterLesson?: string;
  difficulty: ChallengeDifficulty;
  duration: string;
  // Opsional; bila kosong memakai sampul course terkait.
  cover?: string;
  // Hanya untuk kuis.
  questionCount?: number;
  // Tanggal latihan baru tersedia (YYYY-MM-DD). Memunculkan notifikasi "Latihan baru tersedia"
  // selama 90 hari (PRD 4.4); latihan awal tidak perlu diisi.
  releasedAt?: string;
}
