-- Notifications: in-app alerts, plus optional emails through Brevo.
--
-- What this adds:
--   * notifications       : one row per alert. Created only by the triggers below; each person
--                           reads only their own.
--   * Triggers that notify a student when their homework is reviewed, when they get access,
--     and when a new lesson is published, and notify the trainer when homework is uploaded.
--   * notification_settings: emails on/off and the sender name and address (trainer only).
--   * Emails go out through the Brevo API using pg_net. The Brevo API key is read from
--     Supabase Vault (secret name: brevo_api_key), so it is never stored in a table or in
--     this repo. With no key, or emails switched off, only in-app alerts are created.
--   * profiles.email_notifications: each person can turn their own emails off.
--
-- Run it once in Supabase > SQL Editor (or `supabase db push`). It is safe to re-run.

create extension if not exists pg_net with schema extensions;

-- ---------- tables ----------
create table if not exists public.notifications (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  kind        text not null,
  title       text not null,
  body        text not null default '',
  link        text not null default '#/home',
  created_at  timestamptz not null default now(),
  read_at     timestamptz,
  emailed     boolean not null default false
);
create index if not exists notifications_user_idx on public.notifications(user_id, created_at desc);
alter table public.notifications enable row level security;
revoke insert, update, delete on public.notifications from anon, authenticated;
revoke all on public.notifications from anon;
drop policy if exists "notifications: read own" on public.notifications;
create policy "notifications: read own" on public.notifications
  for select to authenticated using (user_id = auth.uid());

create table if not exists public.notification_settings (
  id            integer primary key default 1 check (id = 1),
  email_enabled boolean not null default false,
  sender_email  text not null default '',
  sender_name   text not null default 'Jayvani BI Academy',
  site_url      text not null default 'https://nayandataanalyst-a11y.github.io/powerbi-academy/'
);
insert into public.notification_settings (id) values (1) on conflict (id) do nothing;
alter table public.notification_settings enable row level security;
revoke all on public.notification_settings from anon;
revoke insert, delete on public.notification_settings from authenticated;
drop policy if exists "notification settings: trainer" on public.notification_settings;
create policy "notification settings: trainer" on public.notification_settings
  for all to authenticated using (public.is_course_trainer()) with check (public.is_course_trainer());

alter table public.profiles add column if not exists email_notifications boolean not null default true;

-- ---------- browser helpers ----------
create or replace function public.mark_notifications_read()
returns void language sql volatile security definer set search_path = public as $$
  update public.notifications set read_at = now() where user_id = auth.uid() and read_at is null;
$$;
create or replace function public.set_email_notifications(p_on boolean)
returns void language sql volatile security definer set search_path = public as $$
  update public.profiles set email_notifications = coalesce(p_on, true) where id = auth.uid();
$$;
revoke all on function public.mark_notifications_read() from public, anon;
revoke all on function public.set_email_notifications(boolean) from public, anon;
grant execute on function public.mark_notifications_read() to authenticated;
grant execute on function public.set_email_notifications(boolean) to authenticated;

-- ---------- email ----------
create or replace function public.html_escape(t text)
returns text language sql immutable as $$
  select replace(replace(replace(replace(coalesce(t, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;');
$$;

-- Sends one notification by email. Never raises: a mail problem must not block the action
-- (for example saving a homework review) that created the notification.
create or replace function public.email_notification()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare
  s     public.notification_settings;
  k     text;
  addr  text;
  nm    text;
  wants boolean;
begin
  select * into s from public.notification_settings where id = 1;
  if s is null or not s.email_enabled or s.sender_email = '' then return new; end if;
  -- The sign-in email from auth.users, which students cannot change from the browser.
  select u.email, coalesce(nullif(p.full_name, ''), u.email), coalesce(p.email_notifications, true)
    into addr, nm, wants
    from auth.users u left join public.profiles p on p.id = u.id where u.id = new.user_id;
  if addr is null or addr = '' or not wants then return new; end if;
  begin
    select decrypted_secret into k from vault.decrypted_secrets where name = 'brevo_api_key' limit 1;
  exception when others then k := null;
  end;
  if k is null or k = '' then return new; end if;

  begin
    perform net.http_post(
      url     := 'https://api.brevo.com/v3/smtp/email',
      headers := jsonb_build_object('api-key', k, 'content-type', 'application/json', 'accept', 'application/json'),
      body    := jsonb_build_object(
        'sender', jsonb_build_object('name', s.sender_name, 'email', s.sender_email),
        'to', jsonb_build_array(jsonb_build_object('email', addr, 'name', nm)),
        'subject', new.title,
        'htmlContent',
          '<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#071230">'
          || '<h2 style="color:#0f2257">' || public.html_escape(new.title) || '</h2>'
          || '<p style="font-size:16px;line-height:1.5">' || replace(public.html_escape(new.body), E'\n', '<br>') || '</p>'
          || '<p><a href="' || public.html_escape(rtrim(s.site_url, '/') || '/' || new.link) || '" style="display:inline-block;background:#f2c811;color:#071230;padding:10px 22px;border-radius:22px;font-weight:bold;text-decoration:none">Open the academy</a></p>'
          || '<p style="color:#666;font-size:12px">You get this email from ' || public.html_escape(s.sender_name)
          || '. You can turn emails off on the Notifications page in the academy.</p></div>'
      ),
      timeout_milliseconds := 5000
    );
    update public.notifications set emailed = true where id = new.id;
  exception when others then
    raise warning 'notification email failed: %', sqlerrm;
  end;
  return new;
end;
$$;
drop trigger if exists email_notification on public.notifications;
create trigger email_notification after insert on public.notifications
  for each row execute function public.email_notification();

-- ---------- what creates notifications ----------
create or replace function public.notify_homework_reviewed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.review_status is not null
     and (new.review_status, new.grade, new.feedback) is distinct from (old.review_status, old.grade, old.feedback) then
    insert into public.notifications (user_id, kind, title, body, link)
    values (new.user_id, 'homework_reviewed',
      case new.review_status when 'approved' then 'Your homework was approved'
                             else 'Your trainer asked for changes to your homework' end,
      'File: ' || new.file_name || coalesce(E'\nGrade: ' || new.grade, '')
        || coalesce(E'\n\n' || left(new.feedback, 600), ''),
      '#/homework');
  end if;
  return new;
end;
$$;
drop trigger if exists notify_homework_reviewed on public.submissions;
create trigger notify_homework_reviewed after update on public.submissions
  for each row execute function public.notify_homework_reviewed();

create or replace function public.notify_homework_uploaded()
returns trigger language plpgsql security definer set search_path = public as $$
declare who text;
begin
  select coalesce(nullif(full_name, ''), email) into who from public.profiles where id = new.user_id;
  insert into public.notifications (user_id, kind, title, body, link)
  select p.id, 'homework_uploaded', 'New homework from ' || coalesce(who, 'a student'),
         'File: ' || new.file_name || coalesce(E'\nNote: ' || nullif(new.note, ''), ''), '#/trainer'
    from public.profiles p where p.role = 'trainer';
  return new;
end;
$$;
drop trigger if exists notify_homework_uploaded on public.submissions;
create trigger notify_homework_uploaded after insert on public.submissions
  for each row execute function public.notify_homework_uploaded();

create or replace function public.notify_access_granted()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications (user_id, kind, title, body, link)
  values (new.user_id, 'access_granted', 'Your course access is ready',
          'You can now open all the lessons, slides, quiz and homework. Welcome!', '#/home');
  return new;
end;
$$;
drop trigger if exists notify_access_granted on public.enrolments;
create trigger notify_access_granted after insert on public.enrolments
  for each row execute function public.notify_access_granted();

create or replace function public.notify_lesson_published()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.published and (tg_op = 'INSERT' or not old.published) then
    insert into public.notifications (user_id, kind, title, body, link)
    select e.user_id, 'lesson_published', 'New lesson: ' || new.title,
           'A new lesson is ready for you (' || new.mins || ' min).', '#/lesson/' || new.id
      from public.enrolments e;
  end if;
  return new;
end;
$$;
drop trigger if exists notify_lesson_published on public.lessons;
create trigger notify_lesson_published after insert or update of published on public.lessons
  for each row execute function public.notify_lesson_published();

-- Trigger functions are not meant to be called directly.
revoke all on function public.email_notification(), public.notify_homework_reviewed(), public.notify_homework_uploaded(),
  public.notify_access_granted(), public.notify_lesson_published() from public, anon, authenticated;
