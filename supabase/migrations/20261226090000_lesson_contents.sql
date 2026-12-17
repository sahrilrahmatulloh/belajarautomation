-- Isi lesson di database (PRD 6.3, FR-15 "Peralihan ke database", DATABASE.md 4.1).
--
-- - Satu baris per lesson, dikenali dari slug course dan slug lesson yang tidak pernah berubah.
--   Judul, modul, urutan, dan durasi tetap di data/courseDetails.ts.
-- - body berisi teks MDX yang diubah menjadi HTML saat halaman dibangun, sama seperti file
--   content/lessons/<course>/<lesson>.mdx.
-- - Diisi skrip impor (npm run import:lessons) dengan service role. Skrip aman dijalankan
--   berulang: lesson dengan slug yang sama diperbarui, bukan diduplikasi.
-- - Tamu dan pengguna hanya membaca lesson berstatus published. Draf dibaca server dengan service
--   role di DEV dan UAT (lib/env.ts showsDraftLearning).

create table public.lesson_contents (
  course_slug text not null check (course_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(course_slug) <= 100),
  lesson_slug text not null check (lesson_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(lesson_slug) <= 100),
  status text not null check (status in ('draft', 'published')),
  author text not null default '' check (char_length(author) <= 100),
  -- [{ "title": "...", "url": "https://..." }]
  sources jsonb not null default '[]'::jsonb check (jsonb_typeof(sources) = 'array'),
  body text not null check (char_length(body) between 1 and 200000),
  updated_at timestamptz not null default now(),
  primary key (course_slug, lesson_slug)
);

alter table public.lesson_contents enable row level security;
revoke all on public.lesson_contents from anon, authenticated;
grant select on public.lesson_contents to anon, authenticated;

create policy "Semua orang membaca lesson yang terbit"
  on public.lesson_contents for select to anon, authenticated using (status = 'published');
