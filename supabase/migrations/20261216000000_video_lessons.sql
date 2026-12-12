-- Video lessons.
--
-- Adds lessons.video_url: a YouTube or Vimeo link, or "storage:videos/<file>" for a short
-- video uploaded to the private course-files bucket (played with a signed URL, so only
-- enrolled students and the trainer can watch it). Existing lessons have no video.
--
-- Run it once in Supabase > SQL Editor (or `supabase db push`). It is safe to re-run.

alter table public.lessons add column if not exists video_url text;
alter table public.lessons drop constraint if exists lessons_video_url_check;
alter table public.lessons add constraint lessons_video_url_check
  check (video_url is null or (length(video_url) <= 500 and video_url ~ '^(https://|storage:videos/)'));
