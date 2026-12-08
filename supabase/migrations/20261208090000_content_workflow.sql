-- Alur konten Admin -> Creator -> Reviewer -> Admin -> terbit (PRD FR-15, FR-16 B dan C).
-- Acuan: docs/PANDUAN_BACKEND_KONTEN.md Bagian B, lib/content/dummyRepository.ts (aturan yang sama
-- dengan tahap dummy), lib/content/rules.ts (checklist dan kolom wajib).
--
-- Satu arah: setiap perubahan status hanya lewat fungsi di bawah, yang memeriksa peran, pemilik,
-- dan status asal dalam satu transaksi, lalu mencatat content_status_events. Aksi Admin juga
-- dicatat di admin_audit_logs. Pengguna tidak punya izin insert, update, atau delete langsung.
--
-- Error berupa kode (mis. 'bukan_pemilik') yang diterjemahkan aplikasi ke Bahasa Indonesia.

-- ---------------------------------------------------------------------------
-- Tabel
-- ---------------------------------------------------------------------------

create table public.content_items (
  id uuid primary key default gen_random_uuid(),
  -- Alamat publik. Diisi saat pertama kali terbit, lalu tidak pernah berubah. Revisi yang terbit
  -- mewarisi slug konten aslinya.
  slug text check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 120),
  -- Tahap pertama hanya artikel blog (keputusan pemilik 17 November 2026).
  type text not null default 'artikel' check (type in ('artikel', 'lesson', 'soal')),
  judul text not null default '' check (char_length(judul) <= 200),
  ringkasan text not null default '' check (char_length(ringkasan) <= 500),
  kategori text not null default '' check (char_length(kategori) <= 60),
  -- Path di bucket content-images, atau alamat gambar bawaan.
  sampul_path text not null default '' check (char_length(sampul_path) <= 500),
  ajakan jsonb,
  sumber jsonb not null default '[]'::jsonb check (jsonb_typeof(sumber) = 'array'),
  -- Dokumen editor (ProseMirror JSON).
  body jsonb not null default '{"type":"doc","content":[{"type":"paragraph"}]}'::jsonb,
  videos jsonb not null default '[]'::jsonb check (jsonb_typeof(videos) = 'array'),
  author_id uuid references auth.users (id) on delete set null,
  reviewer_id uuid references auth.users (id) on delete set null,
  status text not null default 'draf'
    check (status in ('draf', 'menunggu-review', 'perlu-revisi', 'disetujui', 'terbit')),
  submission_count integer not null default 0 check (submission_count >= 0),
  revision_of uuid references public.content_items (id) on delete set null,
  -- Versi terbit yang sudah digantikan revisinya. Tidak tampil di daftar maupun di blog.
  superseded_at timestamptz,
  submitted_at timestamptz,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Slug unik di antara versi yang masih berlaku. Versi lama yang digantikan revisi tetap
-- menyimpan slug-nya sebagai riwayat.
create unique index content_items_slug_key on public.content_items (slug)
  where slug is not null and superseded_at is null;
create index content_items_author_idx on public.content_items (author_id, status);
create index content_items_queue_idx on public.content_items (status, submitted_at);
create index content_items_reviewer_idx on public.content_items (reviewer_id, status);
create index content_items_revision_idx on public.content_items (revision_of);

create trigger content_items_set_updated_at
  before update on public.content_items
  for each row execute function private.set_updated_at();

comment on table public.content_items is
  'Konten Creator (PRD 7.3, FR-15). Revisi konten terbit berupa baris baru dengan revision_of.';

create table public.content_review_notes (
  id uuid primary key default gen_random_uuid(),
  content_id uuid not null references public.content_items (id) on delete cascade,
  kind text not null check (kind in ('umum', 'bagian', 'video')),
  -- Id heading untuk catatan bagian, id video untuk catatan video.
  anchor text check (char_length(anchor) <= 200),
  isi text not null check (char_length(isi) between 1 and 2000),
  -- Pembuat catatan: Reviewer, atau Admin untuk alasan Tarik dari website.
  reviewer_id uuid references auth.users (id) on delete set null,
  -- Kiriman ke berapa saat catatan dibuat.
  round integer not null,
  -- Catatan baru terlihat Creator setelah Reviewer meminta revisi.
  released boolean not null default false,
  creator_reply text not null default '' check (char_length(creator_reply) <= 2000),
  marked_fixed boolean not null default false,
  -- Seluruh catatan selesai saat Reviewer menyetujui konten.
  resolved boolean not null default false,
  created_at timestamptz not null default now()
);

create index content_review_notes_content_idx on public.content_review_notes (content_id, round);

create table public.content_status_events (
  id bigint generated always as identity primary key,
  content_id uuid not null references public.content_items (id) on delete cascade,
  action text not null check (action in (
    'buat', 'kirim', 'kirim-ulang', 'tarik-kembali', 'ambil', 'tugaskan',
    'minta-revisi', 'setujui', 'terbitkan', 'tarik-website', 'buat-revisi'
  )),
  from_status text,
  to_status text not null,
  actor_id uuid references auth.users (id) on delete set null,
  -- Reviewer yang ditugaskan.
  target_user_id uuid references auth.users (id) on delete set null,
  reason text,
  created_at timestamptz not null default now()
);

create index content_status_events_content_idx on public.content_status_events (content_id, created_at);

comment on table public.content_status_events is 'Riwayat status konten. Hanya bisa ditambah lewat fungsi alur konten.';

create table public.creator_agreements (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  signed_on date not null,
  -- Tautan atau keterangan dokumen kesepakatan.
  document text not null check (char_length(document) between 1 and 500),
  recorded_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index creator_agreements_user_idx on public.creator_agreements (user_id, created_at desc);

comment on table public.creator_agreements is
  'Kesepakatan tertulis Creator (PRD 7.24), syarat terbit. Pembaruan menambah baris baru.';

-- ---------------------------------------------------------------------------
-- Hak akses tabel dan RLS: hanya membaca. Penulisan lewat fungsi di bawah.
-- ---------------------------------------------------------------------------

alter table public.content_items enable row level security;
alter table public.content_review_notes enable row level security;
alter table public.content_status_events enable row level security;
alter table public.creator_agreements enable row level security;

revoke all on public.content_items, public.content_review_notes, public.content_status_events, public.creator_agreements
  from anon, authenticated;
grant select on public.content_items, public.content_review_notes, public.content_status_events, public.creator_agreements
  to authenticated;

create policy "Creator membaca kontennya sendiri"
  on public.content_items for select to authenticated
  using (author_id = (select auth.uid()));

-- Antrean: Menunggu Review yang belum ditugaskan, kecuali tulisannya sendiri. Ditambah semua
-- konten yang pernah ditugaskan kepadanya.
create policy "Reviewer membaca antrean dan konten tugasnya"
  on public.content_items for select to authenticated
  using (
    (select public.has_role('reviewer'))
    and (
      reviewer_id = (select auth.uid())
      or (status = 'menunggu-review' and reviewer_id is null and author_id is distinct from (select auth.uid()))
    )
  );

create policy "Admin membaca semua konten"
  on public.content_items for select to authenticated
  using ((select public.has_role('admin')));

-- Creator hanya melihat catatan yang sudah dikirim Reviewer.
create policy "Creator membaca catatan yang sudah dikirim"
  on public.content_review_notes for select to authenticated
  using (
    released
    and exists (
      select 1 from public.content_items c
      where c.id = content_id and c.author_id = (select auth.uid())
    )
  );

create policy "Reviewer membaca catatan konten tugasnya"
  on public.content_review_notes for select to authenticated
  using (
    (select public.has_role('reviewer'))
    and exists (
      select 1 from public.content_items c
      where c.id = content_id and c.reviewer_id = (select auth.uid())
    )
  );

create policy "Admin membaca semua catatan"
  on public.content_review_notes for select to authenticated
  using ((select public.has_role('admin')));

create policy "Pemilik dan Reviewer membaca riwayat status"
  on public.content_status_events for select to authenticated
  using (
    exists (
      select 1 from public.content_items c
      where c.id = content_id
        and (c.author_id = (select auth.uid()) or c.reviewer_id = (select auth.uid()))
    )
  );

create policy "Admin membaca semua riwayat status"
  on public.content_status_events for select to authenticated
  using ((select public.has_role('admin')));

create policy "Creator membaca kesepakatannya sendiri"
  on public.creator_agreements for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Admin membaca semua kesepakatan"
  on public.creator_agreements for select to authenticated
  using ((select public.has_role('admin')));

-- ---------------------------------------------------------------------------
-- Artikel terbit untuk blog publik, termasuk tamu
-- ---------------------------------------------------------------------------

-- View berjalan dengan hak pemiliknya (bukan security_invoker), jadi tamu dapat membaca artikel
-- terbit tanpa membuka tabel. Alasan video hanya untuk Reviewer, jadi dibuang.
create view public.published_articles as
  select
    c.id,
    c.slug,
    c.judul,
    c.ringkasan,
    c.kategori,
    c.sampul_path,
    c.ajakan,
    c.sumber,
    c.body,
    coalesce((select jsonb_agg(v - 'alasan') from jsonb_array_elements(c.videos) v), '[]'::jsonb) as videos,
    p.display_name as author_name,
    p.username as author_username,
    c.published_at,
    c.updated_at
  from public.content_items c
  left join public.profiles p on p.id = c.author_id
  where c.type = 'artikel'
    and c.status = 'terbit'
    and c.superseded_at is null
    and c.slug is not null;

revoke all on public.published_articles from anon, authenticated;
grant select on public.published_articles to anon, authenticated;

comment on view public.published_articles is 'Artikel Creator yang terbit, dibaca blog publik (PRD FR-07, FR-15).';

-- ---------------------------------------------------------------------------
-- Pemeriksaan bersama
-- ---------------------------------------------------------------------------

-- Pengguna login, akunnya aktif, dan memiliki peran yang diminta.
create function private.require_role(p_role public.app_role)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then
    raise exception 'tidak_login' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = uid and status = 'active') then
    raise exception 'akun_tidak_aktif' using errcode = '42501';
  end if;
  if not public.has_role(p_role) then
    raise exception '%', 'bukan_' || p_role::text using errcode = '42501';
  end if;
  return uid;
end;
$$;

-- Mengambil konten dan menguncinya sampai transaksi selesai, agar dua aksi bersamaan tidak
-- saling menimpa.
create function private.lock_content(p_id uuid)
returns public.content_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  item public.content_items;
begin
  select * into item from public.content_items where id = p_id for update;
  if not found or item.superseded_at is not null then
    raise exception 'konten_tidak_ditemukan' using errcode = 'P0001';
  end if;
  return item;
end;
$$;

create function private.require_status(p_item public.content_items, p_allowed text[])
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if not (p_item.status = any (p_allowed)) then
    raise exception 'status_tidak_sesuai' using errcode = 'P0001';
  end if;
end;
$$;

create function private.require_author(p_item public.content_items, p_uid uuid)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_item.author_id is distinct from p_uid then
    raise exception 'bukan_pemilik' using errcode = '42501';
  end if;
end;
$$;

-- Reviewer yang ditugaskan pada konten yang sedang menunggu review.
create function private.require_assigned_reviewer(p_item public.content_items, p_uid uuid)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_item.reviewer_id is distinct from p_uid then
    raise exception 'bukan_reviewer_konten' using errcode = '42501';
  end if;
  if p_item.status <> 'menunggu-review' then
    raise exception 'status_tidak_sesuai' using errcode = 'P0001';
  end if;
end;
$$;

-- Isi dokumen editor memuat teks selain spasi.
create function private.body_has_text(p_body jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_path_exists(p_body, 'lax $.** ? (@.type == "text" && @.text like_regex "[^[:space:]]")'), false);
$$;

-- Kolom wajib sebelum dikirim (lib/content/rules.ts missingRequiredFields).
create function private.require_complete(p_item public.content_items)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if btrim(p_item.judul) = '' or btrim(p_item.ringkasan) = '' or btrim(p_item.kategori) = ''
    or btrim(p_item.sampul_path) = '' or not private.body_has_text(p_item.body) then
    raise exception 'kolom_wajib_kosong' using errcode = 'P0001';
  end if;
end;
$$;

-- Seluruh butir checklist dicentang. Daftar id harus sama dengan lib/content/rules.ts.
create function private.require_checklist(p_checked text[], p_required text[])
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_checked is null or not (p_required <@ p_checked) then
    raise exception 'checklist_belum_lengkap' using errcode = 'P0001';
  end if;
end;
$$;

-- Isian draf: hanya kolom yang dikirim yang diubah. Maksimal 3 video YouTube (lib/content/rules.ts).
create function private.apply_draft_input(p_item public.content_items, p_input jsonb)
returns public.content_items
language plpgsql
immutable
set search_path = ''
as $$
declare
  item public.content_items := p_item;
  video jsonb;
begin
  if p_input is null or jsonb_typeof(p_input) <> 'object' then
    raise exception 'isian_tidak_valid' using errcode = 'P0001';
  end if;
  if p_input ? 'judul' then item.judul := coalesce(p_input ->> 'judul', ''); end if;
  if p_input ? 'ringkasan' then item.ringkasan := coalesce(p_input ->> 'ringkasan', ''); end if;
  if p_input ? 'kategori' then item.kategori := coalesce(p_input ->> 'kategori', ''); end if;
  if p_input ? 'sampul' then item.sampul_path := coalesce(p_input ->> 'sampul', ''); end if;
  if p_input ? 'ajakan' then
    item.ajakan := nullif(p_input -> 'ajakan', 'null'::jsonb);
    if item.ajakan is not null and not (
      jsonb_typeof(item.ajakan) = 'object'
      and item.ajakan ->> 'type' in ('course', 'practice')
      and coalesce(item.ajakan ->> 'slug', '') ~ '^[a-z0-9-]{1,120}$'
    ) then
      raise exception 'isian_tidak_valid' using errcode = 'P0001';
    end if;
  end if;
  if p_input ? 'sumber' then
    item.sumber := coalesce(nullif(p_input -> 'sumber', 'null'::jsonb), '[]'::jsonb);
    if jsonb_typeof(item.sumber) <> 'array' or jsonb_array_length(item.sumber) > 20 then
      raise exception 'isian_tidak_valid' using errcode = 'P0001';
    end if;
  end if;
  if p_input ? 'body' then
    item.body := p_input -> 'body';
    if jsonb_typeof(item.body) <> 'object' or item.body ->> 'type' <> 'doc' then
      raise exception 'isian_tidak_valid' using errcode = 'P0001';
    end if;
  end if;
  if p_input ? 'videos' then
    item.videos := coalesce(nullif(p_input -> 'videos', 'null'::jsonb), '[]'::jsonb);
    if jsonb_typeof(item.videos) <> 'array' or jsonb_array_length(item.videos) > 3 then
      raise exception 'video_tidak_valid' using errcode = 'P0001';
    end if;
    for video in select value from jsonb_array_elements(item.videos) loop
      if coalesce(video ->> 'id', '') !~ '^[A-Za-z0-9_-]{11}$' then
        raise exception 'video_tidak_valid' using errcode = 'P0001';
      end if;
    end loop;
  end if;
  -- Dokumen sangat besar memperlambat halaman; gambar disimpan di Storage, bukan di isi.
  if pg_column_size(item.body) > 512 * 1024 then
    raise exception 'isi_terlalu_besar' using errcode = 'P0001';
  end if;
  return item;
end;
$$;

create function private.record_status(
  p_content uuid,
  p_action text,
  p_from text,
  p_to text,
  p_actor uuid,
  p_target uuid default null,
  p_reason text default null
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.content_status_events (content_id, action, from_status, to_status, actor_id, target_user_id, reason)
  values (p_content, p_action, p_from, p_to, p_actor, p_target, p_reason);
$$;

revoke all on function private.require_role(public.app_role) from public, anon, authenticated;
revoke all on function private.lock_content(uuid) from public, anon, authenticated;
revoke all on function private.require_status(public.content_items, text[]) from public, anon, authenticated;
revoke all on function private.require_author(public.content_items, uuid) from public, anon, authenticated;
revoke all on function private.require_assigned_reviewer(public.content_items, uuid) from public, anon, authenticated;
revoke all on function private.body_has_text(jsonb) from public, anon, authenticated;
revoke all on function private.require_complete(public.content_items) from public, anon, authenticated;
revoke all on function private.require_checklist(text[], text[]) from public, anon, authenticated;
revoke all on function private.apply_draft_input(public.content_items, jsonb) from public, anon, authenticated;
revoke all on function private.record_status(uuid, text, text, text, uuid, uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Creator
-- ---------------------------------------------------------------------------

create function public.content_create_draft(p_input jsonb default '{}'::jsonb)
returns public.content_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_role('creator');
  item public.content_items;
begin
  item.id := gen_random_uuid();
  item.type := 'artikel';
  item.judul := '';
  item.ringkasan := '';
  item.kategori := '';
  item.sampul_path := '';
  item.sumber := '[]'::jsonb;
  item.body := '{"type":"doc","content":[{"type":"paragraph"}]}'::jsonb;
  item.videos := '[]'::jsonb;
  item := private.apply_draft_input(item, coalesce(p_input, '{}'::jsonb));

  insert into public.content_items (id, type, judul, ringkasan, kategori, sampul_path, ajakan, sumber, body, videos, author_id)
  values (item.id, item.type, item.judul, item.ringkasan, item.kategori, item.sampul_path, item.ajakan, item.sumber, item.body, item.videos, uid)
  returning * into item;

  perform private.record_status(item.id, 'buat', null, 'draf', uid);
  return item;
end;
$$;

create function public.content_update_draft(p_id uuid, p_input jsonb)
returns public.content_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_role('creator');
  item public.content_items := private.lock_content(p_id);
begin
  perform private.require_author(item, uid);
  perform private.require_status(item, array['draf', 'perlu-revisi']);
  item := private.apply_draft_input(item, p_input);

  update public.content_items
  set judul = item.judul, ringkasan = item.ringkasan, kategori = item.kategori, sampul_path = item.sampul_path,
      ajakan = item.ajakan, sumber = item.sumber, body = item.body, videos = item.videos
  where id = p_id
  returning * into item;
  return item;
end;
$$;

create function public.content_delete_draft(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_role('creator');
  item public.content_items := private.lock_content(p_id);
begin
  perform private.require_author(item, uid);
  perform private.require_status(item, array['draf']);
  -- Konten yang pernah terbit lalu ditarik tidak dihapus, agar slug dan riwayatnya tetap ada.
  if item.published_at is not null then
    raise exception 'pernah_terbit' using errcode = 'P0001';
  end if;
  delete from public.content_items where id = p_id;
end;
$$;

create function public.content_submit(p_id uuid, p_checklist text[])
returns public.content_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_role('creator');
  item public.content_items := private.lock_content(p_id);
begin
  perform private.require_author(item, uid);
  perform private.require_status(item, array['draf']);
  perform private.require_complete(item);
  perform private.require_checklist(p_checklist, array['kode', 'sumber', 'bahasa', 'tanpa-video']);

  update public.content_items
  set status = 'menunggu-review', submission_count = submission_count + 1, submitted_at = now()
  where id = p_id
  returning * into item;

  perform private.record_status(p_id, 'kirim', 'draf', 'menunggu-review', uid);
  return item;
end;
$$;

create function public.content_withdraw(p_id uuid)
returns public.content_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_role('creator');
  item public.content_items := private.lock_content(p_id);
begin
  perform private.require_author(item, uid);
  perform private.require_status(item, array['menunggu-review']);

  -- Catatan yang belum dikirim Reviewer ikut dihapus, karena belum ada keputusan.
  delete from public.content_review_notes where content_id = p_id and not released;

  update public.content_items set status = 'draf' where id = p_id returning * into item;

  perform private.record_status(p_id, 'tarik-kembali', 'menunggu-review', 'draf', uid);
  return item;
end;
$$;

create function public.content_resubmit(p_id uuid)
returns public.content_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_role('creator');
  item public.content_items := private.lock_content(p_id);
  latest_round integer;
begin
  perform private.require_author(item, uid);
  perform private.require_status(item, array['perlu-revisi']);
  perform private.require_complete(item);

  select max(round) into latest_round from public.content_review_notes where content_id = p_id and released;
  if exists (
    select 1 from public.content_review_notes
    where content_id = p_id and released and round = latest_round and not marked_fixed
  ) then
    raise exception 'catatan_belum_diperbaiki' using errcode = 'P0001';
  end if;

  update public.content_items
  set status = 'menunggu-review', submission_count = submission_count + 1, submitted_at = now()
  where id = p_id
  returning * into item;

  perform private.record_status(p_id, 'kirim-ulang', 'perlu-revisi', 'menunggu-review', uid);
  return item;
end;
$$;

-- Catatan yang dapat diubah Creator: sudah dikirim, belum selesai, pada kontennya sendiri.
create function private.lock_note_for_author(p_note uuid, p_uid uuid)
returns public.content_review_notes
language plpgsql
security definer
set search_path = ''
as $$
declare
  note public.content_review_notes;
begin
  select n.* into note
  from public.content_review_notes n
  join public.content_items c on c.id = n.content_id
  where n.id = p_note and n.released and c.author_id = p_uid
  for update of n;
  if not found then
    raise exception 'catatan_tidak_ditemukan' using errcode = 'P0001';
  end if;
  if note.resolved then
    raise exception 'catatan_sudah_selesai' using errcode = 'P0001';
  end if;
  return note;
end;
$$;

revoke all on function private.lock_note_for_author(uuid, uuid) from public, anon, authenticated;

create function public.content_reply_note(p_note uuid, p_reply text)
returns public.content_review_notes
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_role('creator');
  note public.content_review_notes := private.lock_note_for_author(p_note, uid);
begin
  if char_length(coalesce(p_reply, '')) > 2000 then
    raise exception 'isian_tidak_valid' using errcode = 'P0001';
  end if;
  update public.content_review_notes set creator_reply = btrim(coalesce(p_reply, ''))
  where id = note.id
  returning * into note;
  return note;
end;
$$;

create function public.content_mark_note_fixed(p_note uuid, p_fixed boolean)
returns public.content_review_notes
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_role('creator');
  note public.content_review_notes := private.lock_note_for_author(p_note, uid);
begin
  update public.content_review_notes set marked_fixed = coalesce(p_fixed, false)
  where id = note.id
  returning * into note;
  return note;
end;
$$;

-- Salinan Draf dari konten terbit. Versi terbit tetap tayang sampai revisinya diterbitkan.
create function public.content_create_revision(p_id uuid)
returns public.content_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_role('creator');
  source public.content_items := private.lock_content(p_id);
  item public.content_items;
begin
  perform private.require_author(source, uid);
  perform private.require_status(source, array['terbit']);
  -- Satu revisi terbuka per konten, agar dua revisi tidak saling menimpa saat terbit.
  if exists (
    select 1 from public.content_items
    where revision_of = p_id and superseded_at is null and status <> 'terbit'
  ) then
    raise exception 'revisi_sudah_ada' using errcode = 'P0001';
  end if;

  insert into public.content_items (type, judul, ringkasan, kategori, sampul_path, ajakan, sumber, body, videos, author_id, revision_of)
  values (source.type, source.judul, source.ringkasan, source.kategori, source.sampul_path, source.ajakan, source.sumber, source.body, source.videos, uid, p_id)
  returning * into item;

  perform private.record_status(item.id, 'buat-revisi', null, 'draf', uid);
  return item;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reviewer
-- ---------------------------------------------------------------------------

create function public.review_claim(p_id uuid)
returns public.content_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_role('reviewer');
  item public.content_items := private.lock_content(p_id);
begin
  if item.author_id = uid then
    raise exception 'konten_sendiri' using errcode = '42501';
  end if;
  perform private.require_status(item, array['menunggu-review']);
  if item.reviewer_id is not null then
    raise exception 'sudah_ditugaskan' using errcode = 'P0001';
  end if;

  update public.content_items set reviewer_id = uid where id = p_id returning * into item;

  perform private.record_status(p_id, 'ambil', 'menunggu-review', 'menunggu-review', uid, uid);
  return item;
end;
$$;

create function public.review_add_note(p_id uuid, p_kind text, p_anchor text, p_isi text)
returns public.content_review_notes
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_role('reviewer');
  item public.content_items := private.lock_content(p_id);
  note public.content_review_notes;
begin
  perform private.require_assigned_reviewer(item, uid);
  if p_kind is null or p_kind not in ('umum', 'bagian', 'video') then
    raise exception 'isian_tidak_valid' using errcode = 'P0001';
  end if;
  if btrim(coalesce(p_isi, '')) = '' then
    raise exception 'catatan_kosong' using errcode = 'P0001';
  end if;
  if p_kind <> 'umum' and btrim(coalesce(p_anchor, '')) = '' then
    raise exception 'bagian_wajib' using errcode = 'P0001';
  end if;

  insert into public.content_review_notes (content_id, kind, anchor, isi, reviewer_id, round)
  values (p_id, p_kind, case when p_kind = 'umum' then null else btrim(p_anchor) end, btrim(p_isi), uid, item.submission_count)
  returning * into note;
  return note;
end;
$$;

create function public.review_remove_note(p_note uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_role('reviewer');
  note public.content_review_notes;
begin
  select * into note from public.content_review_notes where id = p_note for update;
  if not found or note.reviewer_id is distinct from uid then
    raise exception 'catatan_tidak_ditemukan' using errcode = 'P0001';
  end if;
  if note.released then
    raise exception 'catatan_sudah_dikirim' using errcode = 'P0001';
  end if;
  delete from public.content_review_notes where id = p_note;
end;
$$;

create function public.review_request_revision(p_id uuid)
returns public.content_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_role('reviewer');
  item public.content_items := private.lock_content(p_id);
begin
  perform private.require_assigned_reviewer(item, uid);

  update public.content_review_notes set released = true
  where content_id = p_id and round = item.submission_count and not released;
  if not found then
    raise exception 'catatan_baru_wajib' using errcode = 'P0001';
  end if;

  update public.content_items set status = 'perlu-revisi' where id = p_id returning * into item;

  perform private.record_status(p_id, 'minta-revisi', 'menunggu-review', 'perlu-revisi', uid);
  return item;
end;
$$;

create function public.review_approve(p_id uuid, p_checklist text[])
returns public.content_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_role('reviewer');
  item public.content_items := private.lock_content(p_id);
begin
  perform private.require_assigned_reviewer(item, uid);
  perform private.require_checklist(p_checklist, array['akurasi', 'kode', 'sumber', 'bahasa', 'video']);

  -- Seluruh catatan dinyatakan selesai saat Reviewer menyetujui konten.
  update public.content_review_notes set released = true, resolved = true where content_id = p_id;

  update public.content_items set status = 'disetujui' where id = p_id returning * into item;

  perform private.record_status(p_id, 'setujui', 'menunggu-review', 'disetujui', uid);
  return item;
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin
-- ---------------------------------------------------------------------------

create function public.admin_assign_reviewer(p_id uuid, p_reviewer uuid)
returns public.content_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  admin_id uuid := private.require_admin();
  item public.content_items := private.lock_content(p_id);
  previous uuid := item.reviewer_id;
begin
  perform private.require_status(item, array['menunggu-review']);
  if not exists (
    select 1 from public.user_roles r join public.profiles p on p.id = r.user_id
    where r.user_id = p_reviewer and r.role = 'reviewer' and p.status = 'active'
  ) then
    raise exception 'bukan_reviewer_target' using errcode = 'P0001';
  end if;
  if item.author_id = p_reviewer then
    raise exception 'konten_sendiri' using errcode = 'P0001';
  end if;

  update public.content_items set reviewer_id = p_reviewer where id = p_id returning * into item;

  perform private.record_status(p_id, 'tugaskan', 'menunggu-review', 'menunggu-review', admin_id, p_reviewer);
  insert into public.admin_audit_logs (admin_id, action, target_user, reason, details)
  values (admin_id, 'content_assign_reviewer', p_reviewer, null,
    jsonb_build_object('content_id', p_id, 'judul', item.judul, 'reviewer_before', previous));
  return item;
end;
$$;

-- p_slug dibuat aplikasi dari judul dan sudah dicek terhadap artikel file di content/blog.
-- Revisi memakai slug konten aslinya, jadi p_slug diabaikan.
create function public.admin_publish(p_id uuid, p_slug text)
returns public.content_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  admin_id uuid := private.require_admin();
  item public.content_items := private.lock_content(p_id);
  original public.content_items;
  new_slug text;
begin
  perform private.require_status(item, array['disetujui']);
  if not exists (select 1 from public.creator_agreements where user_id = item.author_id) then
    raise exception 'kesepakatan_belum_ada' using errcode = 'P0001';
  end if;

  if item.revision_of is not null then
    original := private.lock_content(item.revision_of);
    new_slug := original.slug;
    -- Versi lama digantikan dan berhenti tayang.
    update public.content_items set superseded_at = now() where id = original.id;
  else
    -- Konten yang pernah terbit lalu ditarik memakai slug lamanya.
    new_slug := coalesce(item.slug, lower(btrim(coalesce(p_slug, ''))));
  end if;

  if new_slug is null or new_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(new_slug) > 120 then
    raise exception 'slug_tidak_valid' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.content_items
    where slug = new_slug and superseded_at is null and id <> p_id
  ) then
    raise exception 'slug_sudah_dipakai' using errcode = 'P0001';
  end if;

  update public.content_items
  set status = 'terbit', slug = new_slug, published_at = now()
  where id = p_id
  returning * into item;

  perform private.record_status(p_id, 'terbitkan', 'disetujui', 'terbit', admin_id);
  insert into public.admin_audit_logs (admin_id, action, target_user, reason, details)
  values (admin_id, 'content_publish', item.author_id, null,
    jsonb_build_object('content_id', p_id, 'judul', item.judul, 'slug', new_slug, 'revision_of', item.revision_of));
  return item;
end;
$$;

-- Konten kembali menjadi Draf milik Creator, dan alasannya tampil sebagai catatan umum
-- (PRD FR-16 B).
create function public.admin_takedown(p_id uuid, p_reason text)
returns public.content_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  admin_id uuid := private.require_admin();
  clean_reason text := private.require_reason(p_reason);
  item public.content_items := private.lock_content(p_id);
begin
  perform private.require_status(item, array['terbit']);

  insert into public.content_review_notes (content_id, kind, anchor, isi, reviewer_id, round, released)
  values (p_id, 'umum', null, clean_reason, admin_id, item.submission_count, true);

  update public.content_items set status = 'draf' where id = p_id returning * into item;

  perform private.record_status(p_id, 'tarik-website', 'terbit', 'draf', admin_id, null, clean_reason);
  insert into public.admin_audit_logs (admin_id, action, target_user, reason, details)
  values (admin_id, 'content_takedown', item.author_id, clean_reason,
    jsonb_build_object('content_id', p_id, 'judul', item.judul, 'slug', item.slug));
  return item;
end;
$$;

-- Menambah atau mencabut peran Creator, Reviewer, atau Admin. Peran Pelajar dimiliki semua akun.
create function public.admin_set_role(p_user uuid, p_role public.app_role, p_action text, p_reason text)
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  admin_id uuid := private.require_admin();
  clean_reason text := private.require_reason(p_reason);
  roles_before text[];
  roles_after text[];
begin
  if p_role is null or p_role = 'student' then
    raise exception 'peran_tidak_valid' using errcode = 'P0001';
  end if;
  if p_action is null or p_action not in ('tambah', 'cabut') then
    raise exception 'isian_tidak_valid' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.profiles where id = p_user) then
    raise exception 'pengguna_tidak_ditemukan' using errcode = 'P0001';
  end if;

  -- Kunci daftar Admin agar dua pencabutan bersamaan tidak menghabiskan semua Admin.
  perform 1 from public.user_roles where role = 'admin' for update;
  select coalesce(array_agg(role::text order by role), '{}') into roles_before from public.user_roles where user_id = p_user;

  if p_action = 'tambah' then
    if p_role::text = any (roles_before) then
      raise exception 'peran_sudah_ada' using errcode = 'P0001';
    end if;
    insert into public.user_roles (user_id, role, granted_by) values (p_user, p_role, admin_id);
  else
    if not (p_role::text = any (roles_before)) then
      raise exception 'peran_tidak_ada' using errcode = 'P0001';
    end if;
    if p_role = 'admin' and (select count(*) from public.user_roles where role = 'admin') <= 1 then
      raise exception 'admin_terakhir' using errcode = 'P0001';
    end if;
    delete from public.user_roles where user_id = p_user and role = p_role;
  end if;

  select coalesce(array_agg(role::text order by role), '{}') into roles_after from public.user_roles where user_id = p_user;

  insert into public.admin_audit_logs (admin_id, action, target_user, reason, details)
  values (admin_id, case when p_action = 'tambah' then 'role_add' else 'role_remove' end, p_user, clean_reason,
    jsonb_build_object('role', p_role, 'roles_before', roles_before, 'roles_after', roles_after));
  return roles_after;
end;
$$;

create function public.admin_record_agreement(p_user uuid, p_signed_on date, p_document text)
returns public.creator_agreements
language plpgsql
security definer
set search_path = ''
as $$
declare
  admin_id uuid := private.require_admin();
  previous public.creator_agreements;
  entry public.creator_agreements;
begin
  if not exists (select 1 from public.user_roles where user_id = p_user and role = 'creator') then
    raise exception 'bukan_creator_target' using errcode = 'P0001';
  end if;
  if p_signed_on is null or p_signed_on > current_date then
    raise exception 'tanggal_tidak_valid' using errcode = 'P0001';
  end if;
  if btrim(coalesce(p_document, '')) = '' or char_length(p_document) > 500 then
    raise exception 'dokumen_wajib' using errcode = 'P0001';
  end if;

  select * into previous from public.creator_agreements where user_id = p_user order by created_at desc, id desc limit 1;

  insert into public.creator_agreements (user_id, signed_on, document, recorded_by)
  values (p_user, p_signed_on, btrim(p_document), admin_id)
  returning * into entry;

  insert into public.admin_audit_logs (admin_id, action, target_user, reason, details)
  values (admin_id, 'creator_agreement', p_user, null,
    jsonb_build_object(
      'before', case when previous.id is null then null
        else jsonb_build_object('signed_on', previous.signed_on, 'document', previous.document) end,
      'after', jsonb_build_object('signed_on', entry.signed_on, 'document', entry.document)
    ));
  return entry;
end;
$$;

-- ---------------------------------------------------------------------------
-- Izin menjalankan fungsi: hanya pengguna login. Peran dan status diperiksa di dalam fungsi.
-- ---------------------------------------------------------------------------

do $$
declare
  fn regprocedure;
begin
  for fn in
    select p.oid::regprocedure
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'content_create_draft', 'content_update_draft', 'content_delete_draft', 'content_submit',
        'content_withdraw', 'content_resubmit', 'content_reply_note', 'content_mark_note_fixed',
        'content_create_revision', 'review_claim', 'review_add_note', 'review_remove_note',
        'review_request_revision', 'review_approve', 'admin_assign_reviewer', 'admin_publish',
        'admin_takedown', 'admin_set_role', 'admin_record_agreement'
      )
  loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Gambar konten (Storage)
-- ---------------------------------------------------------------------------

-- Bucket publik: gambar dibaca lewat alamat publik agar blog tidak perlu kueri tambahan. Path
-- memakai id pengguna dan id konten (uuid acak), sehingga gambar draf tidak dapat ditebak.
-- Batas 2 MB dan hanya JPG, PNG, atau WebP.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('content-images', 'content-images', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- Creator hanya menulis ke content-images/<id pengguna>/<id konten miliknya>/...
create function public.can_write_content_image(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_role('creator')
    and (storage.foldername(p_name))[1] = (select auth.uid())::text
    and exists (
      select 1 from public.content_items c
      where c.id::text = (storage.foldername(p_name))[2]
        and c.author_id = (select auth.uid())
        and c.status in ('draf', 'perlu-revisi')
    );
$$;

revoke all on function public.can_write_content_image(text) from public, anon;
grant execute on function public.can_write_content_image(text) to authenticated;

create policy "Creator mengunggah gambar kontennya"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'content-images' and public.can_write_content_image(name));

create policy "Creator mengganti gambar kontennya"
  on storage.objects for update to authenticated
  using (bucket_id = 'content-images' and public.can_write_content_image(name))
  with check (bucket_id = 'content-images' and public.can_write_content_image(name));

create policy "Creator menghapus gambar kontennya"
  on storage.objects for delete to authenticated
  using (bucket_id = 'content-images' and public.can_write_content_image(name));

-- Dibutuhkan untuk unggah ulang (upsert) dan melihat daftar gambar di folder sendiri.
create policy "Creator melihat gambar di foldernya"
  on storage.objects for select to authenticated
  using (bucket_id = 'content-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
