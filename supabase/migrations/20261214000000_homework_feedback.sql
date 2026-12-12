-- Homework grading and feedback.
--
-- What this adds:
--   * Four review columns on submissions: review_status, grade, feedback, reviewed_at.
--   * review_submission(): the only way to write a review. It checks on the server
--     that the caller is the trainer.
--   * A guard so a student can never write or change a review on their own homework.
--
-- Students already read their own submissions, so they see the review with no new rules.
-- Run it once in Supabase > SQL Editor (or `supabase db push`). It is safe to re-run.

alter table public.submissions add column if not exists review_status text;
alter table public.submissions add column if not exists grade         text;
alter table public.submissions add column if not exists feedback      text;
alter table public.submissions add column if not exists reviewed_at   timestamptz;
alter table public.submissions add column if not exists reviewed_by   uuid references auth.users(id) on delete set null;

alter table public.submissions drop constraint if exists submissions_review_status_check;
alter table public.submissions add constraint submissions_review_status_check
  check (review_status is null or review_status in ('approved', 'needs_changes'));
alter table public.submissions drop constraint if exists submissions_review_len_check;
alter table public.submissions add constraint submissions_review_len_check
  check (coalesce(length(grade), 0) <= 40 and coalesce(length(feedback), 0) <= 4000);

-- Only the trainer (or the server itself) may set the review columns.
create or replace function public.guard_submission_review()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_course_trainer() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.review_status := null; new.grade := null; new.feedback := null;
    new.reviewed_at := null; new.reviewed_by := null;
  elsif (new.review_status, new.grade, new.feedback, new.reviewed_at, new.reviewed_by)
        is distinct from (old.review_status, old.grade, old.feedback, old.reviewed_at, old.reviewed_by) then
    raise exception 'Only the trainer can review homework';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_submission_review on public.submissions;
create trigger guard_submission_review before insert or update on public.submissions
  for each row execute function public.guard_submission_review();

-- The trainer saves a review. A submission is identified by its storage path,
-- which is unique per upload. Empty status clears the review.
create or replace function public.review_submission(
  p_file_path text, p_status text, p_grade text, p_feedback text)
returns void language plpgsql volatile security definer set search_path = public as $$
declare n integer;
begin
  if not public.is_course_trainer() then
    raise exception 'Only the trainer can review homework';
  end if;
  if p_status is not null and p_status not in ('approved', 'needs_changes') then
    raise exception 'Unknown review status';
  end if;
  update public.submissions
     set review_status = p_status,
         grade       = nullif(trim(coalesce(p_grade, '')), ''),
         feedback    = nullif(trim(coalesce(p_feedback, '')), ''),
         reviewed_at = case when p_status is null then null else now() end,
         reviewed_by = case when p_status is null then null else auth.uid() end
   where file_path = p_file_path;
  get diagnostics n = row_count;
  if n = 0 then
    raise exception 'Submission not found';
  end if;
end;
$$;
revoke all on function public.review_submission(text, text, text, text) from public, anon;
grant execute on function public.review_submission(text, text, text, text) to authenticated;
