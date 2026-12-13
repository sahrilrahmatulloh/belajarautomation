-- Nama orang di alur konten (Panduan Backend Konten B, PR 4). Profil hanya dapat dibaca
-- pemiliknya dan Admin, padahal Reviewer perlu nama Creator dan Creator perlu nama Reviewer.
-- Fungsi ini hanya mengembalikan id dan nama tampilan (tanpa email atau data lain) untuk Creator
-- dan Reviewer pada konten yang boleh dibaca pemanggil, dengan aturan yang sama seperti RLS
-- content_items dan content_review_notes di 20261208090000_content_workflow.sql.

create function public.content_people()
returns table (user_id uuid, display_name text)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select
      (select auth.uid()) as uid,
      public.has_role('reviewer') as is_reviewer,
      public.has_role('admin') as is_admin
  ),
  visible as (
    select c.id, c.author_id, c.reviewer_id
    from public.content_items c, me
    where me.uid is not null
      and (
        c.author_id = me.uid
        or me.is_admin
        or (me.is_reviewer and (
          c.reviewer_id = me.uid
          or (c.status = 'menunggu-review' and c.reviewer_id is null and c.author_id is distinct from me.uid)
        ))
      )
  ),
  people as (
    select author_id as id from visible
    union
    select reviewer_id from visible where reviewer_id is not null
    -- Pembuat catatan yang terlihat: Reviewer, atau Admin untuk alasan Tarik dari website.
    union
    select n.reviewer_id
    from public.content_review_notes n
    join visible v on v.id = n.content_id
    cross join me
    where n.reviewer_id is not null
      and (me.is_admin or v.reviewer_id = me.uid or (v.author_id = me.uid and n.released))
  )
  select p.id, p.display_name
  from public.profiles p
  join people on people.id = p.id;
$$;

revoke all on function public.content_people() from public, anon;
grant execute on function public.content_people() to authenticated;
