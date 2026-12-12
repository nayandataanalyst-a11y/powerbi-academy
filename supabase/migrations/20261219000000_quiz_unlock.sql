-- Final quiz unlocks only after the student has completed every lesson and viewed every slide.
-- Needs the courses migration (20261218000000_courses_batches.sql) to have run first.
-- Safe to run more than once. Trainers are never locked out.

-- ---------- how many slides each course's deck has ----------
-- The editor sets this when the trainer uploads slides. For decks that are already uploaded,
-- count the slide images in storage (slides/ for course 1, courses/<id>/slides/ for others).
alter table public.courses add column if not exists slide_count integer not null default 0;
alter table public.courses drop constraint if exists courses_slide_count_check;
alter table public.courses add constraint courses_slide_count_check check (slide_count between 0 and 999);

update public.courses c set slide_count = s.n
from (
  select c2.id, count(o.*)::int as n
  from public.courses c2
  left join storage.objects o on o.bucket_id = 'course-files'
    and o.name ~ ('^' || case when c2.id = 1 then '' else 'courses/' || c2.id || '/' end || 'slides/slide-[0-9]{2}\.webp$')
  group by c2.id
) s
where s.id = c.id and c.slide_count = 0;

-- ---------- which slides each student has seen ----------
create table if not exists public.slide_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id integer not null references public.courses(id) on delete cascade,
  seen integer[] not null default '{}',
  updated_at timestamptz not null default now(),
  primary key (user_id, course_id)
);
alter table public.slide_progress enable row level security;
revoke all on public.slide_progress from anon;
revoke insert, update, delete on public.slide_progress from authenticated;
grant select on public.slide_progress to authenticated;
drop policy if exists "slide_progress: own or trainer" on public.slide_progress;
create policy "slide_progress: own or trainer" on public.slide_progress
  for select to authenticated using (user_id = auth.uid() or public.is_course_trainer());

-- The slides page calls this each time a student opens a slide.
create or replace function public.mark_slide_seen(p_course integer, p_slide integer)
returns void language plpgsql volatile security definer set search_path = public as $$
declare v_total int;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not public.has_access(p_course) then raise exception 'You need to be enrolled in this course.'; end if;
  select slide_count into v_total from public.courses where id = p_course;
  if p_slide is null or p_slide < 1 or p_slide > coalesce(v_total, 0) then return; end if;
  insert into public.slide_progress (user_id, course_id, seen) values (auth.uid(), p_course, array[p_slide])
  on conflict (user_id, course_id) do update
    set seen = case when p_slide = any(slide_progress.seen) then slide_progress.seen
                    else slide_progress.seen || p_slide end,
        updated_at = now();
end;
$$;
revoke all on function public.mark_slide_seen(integer, integer) from public, anon;
grant execute on function public.mark_slide_seen(integer, integer) to authenticated;

-- What is still left before the quiz opens (for the signed-in user, or any student for the trainer).
create or replace function public.quiz_status(p_course integer default 1, p_user uuid default null)
returns json language plpgsql stable security definer set search_path = public as $$
declare
  v_user uuid := coalesce(p_user, auth.uid());
  v_lessons int[]; v_left int[]; v_slides int; v_seen int[]; v_missing int[];
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if v_user <> auth.uid() and not public.is_course_trainer() then raise exception 'not allowed'; end if;
  select coalesce(array_agg(l.id order by l.position, l.id), '{}') into v_lessons
    from public.lessons l where l.course_id = p_course and l.published;
  select coalesce(array_agg(x order by ord), '{}') into v_left
    from unnest(v_lessons) with ordinality as u(x, ord)
    where not exists (select 1 from public.lesson_progress p where p.user_id = v_user and p.lesson_id = x);
  select coalesce(slide_count, 0) into v_slides from public.courses where id = p_course;
  select coalesce(seen, '{}') into v_seen from public.slide_progress where user_id = v_user and course_id = p_course;
  select coalesce(array_agg(n order by n), '{}') into v_missing
    from generate_series(1, coalesce(v_slides, 0)) n where not (n = any(coalesce(v_seen, '{}')));
  return json_build_object(
    'lessons_total', cardinality(v_lessons),
    'lessons_left', v_left,
    'slides_total', coalesce(v_slides, 0),
    'slides_missing', v_missing,
    'unlocked', cardinality(v_left) = 0 and cardinality(v_missing) = 0);
end;
$$;
revoke all on function public.quiz_status(integer, uuid) from public, anon;
grant execute on function public.quiz_status(integer, uuid) to authenticated;

-- ---------- the quiz itself refuses to start until everything is done ----------
create or replace function public.start_attempt(p_course integer default 1)
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare v_id uuid; v_total int; v_st json;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not public.has_access(p_course) then raise exception 'You need to be enrolled to take this quiz.'; end if;
  if not public.is_course_trainer() then
    v_st := public.quiz_status(p_course);
    if not (v_st->>'unlocked')::boolean then
      raise exception 'The final quiz opens after you complete all lessons and view all slides.';
    end if;
  end if;
  select count(*) into v_total from public.questions where course_id = p_course;
  insert into public.attempts (user_id, total, course_id) values (auth.uid(), v_total, p_course) returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.start_attempt(integer) from public, anon;
grant execute on function public.start_attempt(integer) to authenticated;
