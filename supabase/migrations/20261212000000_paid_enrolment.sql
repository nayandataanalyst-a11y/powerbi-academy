-- Paid enrolment for Jayvani BI Academy.
--
-- What this adds:
--   * orders      : one row per Razorpay (INR) or PayPal (international) order. Written only by Edge Functions (service role).
--   * enrolments  : who may see the course. Students can read their own row and never write.
--                   The trainer can add or remove manual (free) enrolments.
--   * lessons     : lesson content, moved out of the public lessons.js file.
--   * course-files: private storage bucket for the handout PDF.
--   * Restrictive policies so quiz questions, progress and homework need an enrolment.
--   * A guard so nobody can promote themselves to trainer.
--
-- Run it once in Supabase > SQL Editor (or `supabase db push`). It is safe to re-run.

-- ---------- helpers ----------
create or replace function public.is_course_trainer()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'trainer');
$$;

create table if not exists public.orders (
  id          text primary key,                 -- gateway order id
  provider    text not null check (provider in ('razorpay', 'paypal')),
  user_id     uuid not null references auth.users(id) on delete cascade,
  amount      integer not null check (amount > 0), -- smallest unit: paise for INR, cents for USD
  currency    text not null,
  status      text not null default 'created' check (status in ('created', 'paid', 'failed')),
  payment_id  text unique,
  created_at  timestamptz not null default now(),
  paid_at     timestamptz
);
create index if not exists orders_user_idx on public.orders(user_id);

create table if not exists public.enrolments (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  source      text not null default 'razorpay' check (source in ('razorpay', 'paypal', 'manual')),
  order_id    text references public.orders(id),
  created_at  timestamptz not null default now()
);

create or replace function public.has_course_access()
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_course_trainer()
      or exists (select 1 from public.enrolments where user_id = auth.uid());
$$;

revoke all on function public.is_course_trainer() from public, anon;
revoke all on function public.has_course_access() from public, anon;
grant execute on function public.is_course_trainer() to authenticated;
grant execute on function public.has_course_access() to authenticated;

-- ---------- orders: read own, never write from the browser ----------
alter table public.orders enable row level security;
revoke insert, update, delete on public.orders from anon, authenticated;
drop policy if exists "orders: read own or trainer" on public.orders;
create policy "orders: read own or trainer" on public.orders
  for select to authenticated using (user_id = auth.uid() or public.is_course_trainer());

-- ---------- enrolments: read own; trainer manages manual ones ----------
alter table public.enrolments enable row level security;
revoke update on public.enrolments from anon, authenticated;
drop policy if exists "enrolments: read own or trainer" on public.enrolments;
create policy "enrolments: read own or trainer" on public.enrolments
  for select to authenticated using (user_id = auth.uid() or public.is_course_trainer());
drop policy if exists "enrolments: trainer adds manual" on public.enrolments;
create policy "enrolments: trainer adds manual" on public.enrolments
  for insert to authenticated with check (public.is_course_trainer() and source = 'manual' and order_id is null);
drop policy if exists "enrolments: trainer removes manual" on public.enrolments;
create policy "enrolments: trainer removes manual" on public.enrolments
  for delete to authenticated using (public.is_course_trainer() and source = 'manual');

-- Keep everyone who signed up before payments existed: they get a free (manual) enrolment.
-- Delete this statement before running if you want existing students to pay too.
insert into public.enrolments (user_id, source)
select p.id, 'manual' from public.profiles p
 where p.role = 'student' and not exists (select 1 from public.enrolments e where e.user_id = p.id);

-- ---------- lessons ----------
create table if not exists public.lessons (
  id     integer primary key,
  title  text not null,
  mins   integer not null default 10,
  html   text not null
);
alter table public.lessons enable row level security;
drop policy if exists "lessons: enrolled read" on public.lessons;
create policy "lessons: enrolled read" on public.lessons
  for select to authenticated using (public.has_course_access());
drop policy if exists "lessons: trainer write" on public.lessons;
create policy "lessons: trainer write" on public.lessons
  for all to authenticated using (public.is_course_trainer()) with check (public.is_course_trainer());

-- Titles and durations only, so the enrol page can show what is inside the course.
create or replace function public.course_outline()
returns table (id integer, title text, mins integer)
language sql stable security definer set search_path = public as $$
  select id, title, mins from public.lessons order by id;
$$;
revoke all on function public.course_outline() from public, anon;
grant execute on function public.course_outline() to authenticated;

-- ---------- private bucket for the handout ----------
insert into storage.buckets (id, name, public)
values ('course-files', 'course-files', false)
on conflict (id) do update set public = false;

drop policy if exists "course-files: enrolled read" on storage.objects;
create policy "course-files: enrolled read" on storage.objects
  for select to authenticated using (bucket_id = 'course-files' and public.has_course_access());
drop policy if exists "course-files: trainer write" on storage.objects;
create policy "course-files: trainer write" on storage.objects
  for all to authenticated
  using (bucket_id = 'course-files' and public.is_course_trainer())
  with check (bucket_id = 'course-files' and public.is_course_trainer());

-- ---------- gate existing features on enrolment ----------
-- RESTRICTIVE policies are ANDed with whatever permissive policies already exist,
-- so they only take access away from people without an enrolment.
drop policy if exists "enrolled only" on public.questions;
create policy "enrolled only" on public.questions
  as restrictive for select to authenticated using (public.has_course_access());

drop policy if exists "enrolled only" on public.lesson_progress;
create policy "enrolled only" on public.lesson_progress
  as restrictive for insert to authenticated with check (public.has_course_access());

drop policy if exists "enrolled only" on public.submissions;
create policy "enrolled only" on public.submissions
  as restrictive for insert to authenticated with check (public.has_course_access());

drop policy if exists "homework: enrolled upload" on storage.objects;
create policy "homework: enrolled upload" on storage.objects
  as restrictive for insert to authenticated
  with check (bucket_id <> 'homework' or public.has_course_access());

-- ---------- nobody can make themselves a trainer ----------
create or replace function public.guard_profile_role()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- auth.uid() is null for the SQL editor, the service role and the signup trigger.
  if auth.uid() is null or public.is_course_trainer() then
    return new;
  end if;
  if tg_op = 'INSERT' and coalesce(new.role, 'student') <> 'student' then
    raise exception 'Only a trainer can assign roles';
  end if;
  if tg_op = 'UPDATE' and new.role is distinct from old.role then
    raise exception 'Only a trainer can change roles';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_profile_role on public.profiles;
create trigger guard_profile_role before insert or update on public.profiles
  for each row execute function public.guard_profile_role();
