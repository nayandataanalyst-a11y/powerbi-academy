-- Certificates with a unique ID and a public verify page.
--
-- What this adds:
--   * certificates         : one row per student who earned a certificate. Written only by
--                            issue_certificate(), never directly from the browser.
--   * issue_certificate()  : checks on the server that the student finished every lesson and
--                            scored at least 8 on the quiz, then returns their certificate
--                            (creating it, with a new ID, the first time).
--   * verify_certificate() : anyone, signed in or not, can look up a certificate by its ID.
--                            It returns only the name, session, score and date.
--
-- Run it once in Supabase > SQL Editor (or `supabase db push`). It is safe to re-run.

create table if not exists public.certificates (
  id            text primary key,                 -- e.g. JBA-7F3K-Q9XD
  user_id       uuid not null unique references auth.users(id) on delete cascade,
  full_name     text not null,
  session_name  text not null,
  score         integer not null,
  total         integer not null,
  issued_at     timestamptz not null default now(),
  revoked       boolean not null default false
);

alter table public.certificates enable row level security;
revoke insert, update, delete on public.certificates from anon, authenticated;
drop policy if exists "certificates: read own or trainer" on public.certificates;
create policy "certificates: read own or trainer" on public.certificates
  for select to authenticated using (user_id = auth.uid() or public.is_course_trainer());

create or replace function public.issue_certificate()
returns public.certificates
language plpgsql volatile security definer set search_path = public as $$
declare
  uid      uuid := auth.uid();
  b_score  integer;
  b_total  integer;
  n_less   integer;
  n_done   integer;
  nm       text;
  cid      text;
  -- No 0/O or 1/I/L, so the ID is easy to read out and type.
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  r        public.certificates;
begin
  if uid is null then
    raise exception 'Please sign in first.';
  end if;
  if not public.has_course_access() then
    raise exception 'You need to be enrolled to get a certificate.';
  end if;

  select a.score, a.total into b_score, b_total
    from public.attempts a
   where a.user_id = uid and a.finished_at is not null
   order by a.score desc, a.finished_at asc
   limit 1;
  select count(*) into n_less from public.lessons;
  select count(distinct lp.lesson_id) into n_done
    from public.lesson_progress lp join public.lessons l on l.id = lp.lesson_id
   where lp.user_id = uid;

  if b_score is null or b_score < 8 or n_done < n_less then
    raise exception 'Not eligible yet: finish every lesson and score at least 8 on the quiz.';
  end if;

  select coalesce(nullif(trim(p.full_name), ''), p.email) into nm from public.profiles p where p.id = uid;

  -- Reuse the existing ID; only make a new one the first time.
  select c.id into cid from public.certificates c where c.user_id = uid;
  if cid is null then
    loop
      cid := 'JBA-';
      for i in 1..8 loop
        cid := cid || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
        if i = 4 then cid := cid || '-'; end if;
      end loop;
      exit when not exists (select 1 from public.certificates where id = cid);
    end loop;
  end if;

  insert into public.certificates (id, user_id, full_name, session_name, score, total)
  values (cid, uid, coalesce(nm, 'Student'), 'Power BI Business-First Demo Session', b_score, b_total)
  on conflict (user_id) do update
    set full_name = excluded.full_name,
        score     = greatest(public.certificates.score, excluded.score),
        total     = excluded.total
  returning * into r;
  return r;
end;
$$;
revoke all on function public.issue_certificate() from public, anon;
grant execute on function public.issue_certificate() to authenticated;

create or replace function public.verify_certificate(p_id text)
returns table (id text, full_name text, session_name text, score integer, total integer, issued_at timestamptz, revoked boolean)
language sql stable security definer set search_path = public as $$
  select c.id, c.full_name, c.session_name, c.score, c.total, c.issued_at, c.revoked
    from public.certificates c
   where c.id = upper(trim(p_id));
$$;
revoke all on function public.verify_certificate(text) from public;
grant execute on function public.verify_certificate(text) to anon, authenticated;
