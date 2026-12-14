-- Draf jawaban dan waktu mulai pengerjaan latihan per pengguna di database (PRD 7.5, FR-04,
-- FR-16 K), agar jawaban yang belum dikirim dan sisa waktu sama di semua perangkat.
--
-- Satu baris per pengguna dan latihan:
-- - state, summary, pending_submit: jawaban yang belum dikirim, ringkasannya untuk halaman
--   maintenance ("7 dari 10 soal terjawab"), dan tanda kiriman tertunda saat maintenance Aktif.
-- - interrupted_by: jadwal maintenance yang memotong pengerjaan, untuk ajakan "Lanjutkan".
-- - started_at: waktu mulai pengerjaan untuk batas waktu latihan.
-- Baris tanpa draf dan tanpa waktu mulai dihapus. Baris yang tidak berubah lebih dari 30 hari
-- dibersihkan setiap kali pengguna menyimpan draf. Penilaian tetap di server dan tidak membaca
-- tabel ini.

create table public.challenge_drafts (
  user_id uuid not null references auth.users (id) on delete cascade,
  challenge_slug text not null check (challenge_slug ~ '^[a-z0-9-]{1,100}$'),
  state jsonb,
  summary text check (char_length(summary) <= 120),
  pending_submit boolean not null default false,
  interrupted_by text check (char_length(interrupted_by) between 1 and 100),
  started_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, challenge_slug)
);

create index challenge_drafts_user_updated_idx on public.challenge_drafts (user_id, updated_at);

alter table public.challenge_drafts enable row level security;
revoke all on public.challenge_drafts from anon, authenticated;
grant select on public.challenge_drafts to authenticated;

create policy "Pengguna membaca draf latihannya"
  on public.challenge_drafts for select to authenticated using (user_id = (select auth.uid()));

create function private.require_challenge_user(p_slug text)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'belum_masuk' using errcode = '42501';
  end if;
  if p_slug is null or p_slug !~ '^[a-z0-9-]{1,100}$' then
    raise exception 'isian_tidak_valid' using errcode = 'P0001';
  end if;
  return me;
end;
$$;

revoke all on function private.require_challenge_user(text) from public, anon, authenticated;

-- Menyimpan jawaban yang belum dikirim. Waktu mulai dan tanda terpotong maintenance tetap.
create function public.save_challenge_draft(p_slug text, p_state jsonb, p_summary text, p_pending_submit boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := private.require_challenge_user(p_slug);
begin
  if p_state is null or octet_length(p_state::text) > 65536
    or p_summary is null or char_length(p_summary) > 120
    or p_pending_submit is null
  then
    raise exception 'isian_tidak_valid' using errcode = 'P0001';
  end if;

  insert into public.challenge_drafts (user_id, challenge_slug, state, summary, pending_submit, updated_at)
  values (me, p_slug, p_state, p_summary, p_pending_submit, now())
  on conflict (user_id, challenge_slug) do update
    set state = excluded.state,
        summary = excluded.summary,
        pending_submit = excluded.pending_submit,
        updated_at = excluded.updated_at;

  delete from public.challenge_drafts where user_id = me and updated_at < now() - interval '30 days';
end;
$$;

-- Menghapus draf setelah jawaban terkirim atau saat mengulang dari awal.
create function public.clear_challenge_draft(p_slug text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := private.require_challenge_user(p_slug);
begin
  update public.challenge_drafts
    set state = null, summary = null, pending_submit = false, interrupted_by = null, updated_at = now()
    where user_id = me and challenge_slug = p_slug;
  delete from public.challenge_drafts
    where user_id = me and challenge_slug = p_slug and state is null and started_at is null;
end;
$$;

-- Memulai (p_started_at berisi waktu) atau menghentikan (null) waktu pengerjaan. Waktu mulai
-- tidak boleh di masa depan atau lebih dari 7 hari lalu.
create function public.set_challenge_timer(p_slug text, p_started_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := private.require_challenge_user(p_slug);
begin
  if p_started_at is null then
    update public.challenge_drafts set started_at = null, updated_at = now()
      where user_id = me and challenge_slug = p_slug;
    delete from public.challenge_drafts
      where user_id = me and challenge_slug = p_slug and state is null and started_at is null;
    return;
  end if;
  if p_started_at > now() + interval '1 minute' or p_started_at < now() - interval '7 days' then
    raise exception 'isian_tidak_valid' using errcode = 'P0001';
  end if;

  insert into public.challenge_drafts (user_id, challenge_slug, started_at, updated_at)
  values (me, p_slug, p_started_at, now())
  on conflict (user_id, challenge_slug) do update
    set started_at = excluded.started_at, updated_at = excluded.updated_at;
end;
$$;

-- Menandai semua draf sebagai terpotong maintenance (p_window berisi id jadwal), atau menutup
-- ajakan "Lanjutkan" (null).
create function public.set_challenge_drafts_interrupted(p_window text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'belum_masuk' using errcode = '42501';
  end if;
  if p_window is not null and char_length(p_window) not between 1 and 100 then
    raise exception 'isian_tidak_valid' using errcode = 'P0001';
  end if;
  update public.challenge_drafts set interrupted_by = p_window
    where user_id = me and state is not null and interrupted_by is distinct from p_window;
end;
$$;

revoke all on function public.save_challenge_draft(text, jsonb, text, boolean) from public, anon;
revoke all on function public.clear_challenge_draft(text) from public, anon;
revoke all on function public.set_challenge_timer(text, timestamptz) from public, anon;
revoke all on function public.set_challenge_drafts_interrupted(text) from public, anon;
grant execute on function public.save_challenge_draft(text, jsonb, text, boolean) to authenticated;
grant execute on function public.clear_challenge_draft(text) to authenticated;
grant execute on function public.set_challenge_timer(text, timestamptz) to authenticated;
grant execute on function public.set_challenge_drafts_interrupted(text) to authenticated;
