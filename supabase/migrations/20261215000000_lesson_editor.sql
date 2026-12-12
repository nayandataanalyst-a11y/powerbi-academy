-- Lesson editor for the trainer.
--
-- What this adds:
--   * lessons.position and lessons.published, so the trainer can reorder lessons and keep
--     drafts hidden from students. Existing lessons keep their order and stay published.
--   * Automatic ids for new lessons and quiz questions.
--   * Trainer-only write access to quiz questions and their answer keys.
--   * save_question() and reorder_lessons(): the editor's two server-side helpers.
--   * The certificate now counts published lessons only, and the pass mark is 80% of the
--     quiz (8 out of 10 today, so nothing changes for current students).
--   * Makes sure quiz answers (question_keys) can never be read from the browser.
--
-- Run it once in Supabase > SQL Editor (or `supabase db push`). It is safe to re-run.

-- ---------- quiz answers stay secret ----------
-- Only the quiz functions (which run on the server) read this table. Students never can.
alter table public.question_keys enable row level security;
revoke all on public.question_keys from anon;
drop policy if exists "question_keys: trainer all" on public.question_keys;
create policy "question_keys: trainer all" on public.question_keys
  for all to authenticated using (public.is_course_trainer()) with check (public.is_course_trainer());
alter table public.questions enable row level security;
alter table public.attempt_answers enable row level security;

-- ---------- lessons: order and drafts ----------
alter table public.lessons add column if not exists position  integer;
alter table public.lessons add column if not exists published boolean not null default true;
update public.lessons set position = id where position is null;
alter table public.lessons alter column position set default 1000;

create sequence if not exists public.lessons_id_seq owned by public.lessons.id;
select setval('public.lessons_id_seq', greatest((select coalesce(max(id), 0) from public.lessons), 1));
alter table public.lessons alter column id set default nextval('public.lessons_id_seq');
grant usage on sequence public.lessons_id_seq to authenticated;

-- Students see published lessons only; the trainer sees everything.
drop policy if exists "lessons: enrolled read" on public.lessons;
create policy "lessons: enrolled read" on public.lessons
  for select to authenticated using (public.has_course_access() and (published or public.is_course_trainer()));

create or replace function public.course_outline()
returns table (id integer, title text, mins integer)
language sql stable security definer set search_path = public as $$
  select id, title, mins from public.lessons where published order by position, id;
$$;

create or replace function public.reorder_lessons(p_ids integer[])
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.is_course_trainer() then raise exception 'Only the trainer can reorder lessons'; end if;
  update public.lessons l set position = x.ord
    from unnest(p_ids) with ordinality as x(id, ord)
   where l.id = x.id;
end;
$$;
revoke all on function public.reorder_lessons(integer[]) from public, anon;
grant execute on function public.reorder_lessons(integer[]) to authenticated;

-- ---------- quiz questions ----------
create sequence if not exists public.questions_id_seq owned by public.questions.id;
select setval('public.questions_id_seq', greatest((select coalesce(max(id), 0) from public.questions), 1));
alter table public.questions alter column id set default nextval('public.questions_id_seq');
grant usage on sequence public.questions_id_seq to authenticated;

drop policy if exists "questions: trainer write" on public.questions;
create policy "questions: trainer write" on public.questions
  for all to authenticated using (public.is_course_trainer()) with check (public.is_course_trainer());

-- Saves a question and its answer key together. p_id null creates a new question.
create or replace function public.save_question(
  p_id integer, p_question text, p_options jsonb, p_correct integer, p_explanation text)
returns integer language plpgsql volatile security definer set search_path = public as $$
declare v_id integer := p_id; n integer;
begin
  if not public.is_course_trainer() then raise exception 'Only the trainer can edit the quiz'; end if;
  if coalesce(trim(p_question), '') = '' then raise exception 'The question is empty'; end if;
  if jsonb_typeof(p_options) <> 'array' then raise exception 'Options must be a list'; end if;
  n := jsonb_array_length(p_options);
  if n < 2 or n > 6 then raise exception 'A question needs 2 to 6 options'; end if;
  if exists (select 1 from jsonb_array_elements(p_options) e where jsonb_typeof(e) <> 'string' or trim(e #>> '{}') = '') then
    raise exception 'Every option needs some text';
  end if;
  if p_correct is null or p_correct < 0 or p_correct >= n then raise exception 'Pick the correct option'; end if;

  if v_id is null then
    insert into public.questions (question, options) values (trim(p_question), p_options) returning id into v_id;
  else
    update public.questions set question = trim(p_question), options = p_options where id = v_id;
    if not found then raise exception 'Question not found'; end if;
  end if;
  insert into public.question_keys (question_id, correct, explanation)
  values (v_id, p_correct, coalesce(trim(p_explanation), ''))
  on conflict (question_id) do update set correct = excluded.correct, explanation = excluded.explanation;
  return v_id;
end;
$$;
revoke all on function public.save_question(integer, text, jsonb, integer, text) from public, anon;
grant execute on function public.save_question(integer, text, jsonb, integer, text) to authenticated;

-- ---------- certificate: published lessons only, pass mark 80% ----------
-- Only runs if the certificates table exists (from 20261213000000_certificates.sql).
do $outer$
begin
  if to_regclass('public.certificates') is null then
    raise notice 'Certificates are not set up yet. Run 20261213000000_certificates.sql, then run this file again.';
    return;
  end if;
  execute $cert$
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
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  r        public.certificates;
begin
  if uid is null then
    raise exception 'Please sign in first.';
  end if;
  if not public.has_course_access() then
    raise exception 'You need to be enrolled to get a certificate.';
  end if;

  -- Best attempt by percentage, so changing the number of questions is fair.
  select a.score, a.total into b_score, b_total
    from public.attempts a
   where a.user_id = uid and a.finished_at is not null and a.total > 0
   order by a.score::numeric / a.total desc, a.finished_at asc
   limit 1;
  select count(*) into n_less from public.lessons where published;
  select count(distinct lp.lesson_id) into n_done
    from public.lesson_progress lp join public.lessons l on l.id = lp.lesson_id
   where lp.user_id = uid and l.published;

  if b_score is null or b_score * 10 < b_total * 8 or n_done < n_less then
    raise exception 'Not eligible yet: finish every lesson and score at least 80%% on the quiz.';
  end if;

  select coalesce(nullif(trim(p.full_name), ''), p.email) into nm from public.profiles p where p.id = uid;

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
  $cert$;
  revoke all on function public.issue_certificate() from public, anon;
  grant execute on function public.issue_certificate() to authenticated;
end;
$outer$;
