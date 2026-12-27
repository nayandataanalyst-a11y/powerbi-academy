-- Automatic follow-up emails for people who asked for a free guide.
--
-- Three emails through Brevo, 1, 4 and 8 days after the guide request, sent once a day at
-- 10:00 AM India time. They offer only the PL-300 course.
--
--   * Only leads that arrive after this script first runs, and only if the guide email went out.
--   * Stops for anyone who has enrolled in a paid course other than the demo (course 1).
--   * Stops for anyone the trainer marks, for example after a reply or a "stop":
--       select public.stop_lead('person@example.com');
--   * One sequence per person, even if they asked for two guides. At most 50 emails a day.
--
-- Pause everything:   select cron.unschedule('lead-followups');
-- Start again:        run this script again.
-- See the progress:   select email, followup_step, last_followup_at, followup_stopped from public.leads order by id desc;
--
-- Needs 20261224000000_leads.sql and brevo_api_key in Vault.
-- Run it once in Supabase > SQL Editor. Safe to re-run.

create extension if not exists pg_cron;

-- Leads that exist before the first run are marked finished, so nobody gets a late sequence.
do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'leads' and column_name = 'followup_step') then
    alter table public.leads add column followup_step smallint not null default 3 check (followup_step between 0 and 3);
    alter table public.leads alter column followup_step set default 0;
  end if;
end $$;
alter table public.leads add column if not exists last_followup_at timestamptz;
alter table public.leads add column if not exists followup_stopped boolean not null default false;

create or replace function public.stop_lead(addr text)
returns integer language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  update public.leads set followup_stopped = true where lower(email) = lower(trim(addr));
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.stop_lead(text) from public, anon, authenticated;

create or replace function public.send_lead_followups()
returns integer language plpgsql security definer set search_path = public, extensions as $$
declare
  s     public.notification_settings;
  k     text;
  site  text;
  join_url text;
  today date := (now() at time zone 'Asia/Kolkata')::date;
  l     record;
  subj  text;
  body  text;
  sent  integer := 0;
begin
  select * into s from public.notification_settings where id = 1;
  if s is null or s.sender_email = '' then return 0; end if;
  begin
    select decrypted_secret into k from vault.decrypted_secrets where name = 'brevo_api_key' limit 1;
  exception when others then k := null;
  end;
  if k is null or k = '' then return 0; end if;
  site := rtrim(coalesce(nullif(s.site_url, ''), 'https://jayvanibiacademy.com/'), '/');
  join_url := site || '/?utm_source=email&utm_medium=followup&utm_campaign=pl300_sprint1#/join';

  for l in
    select x.id, x.email, x.followup_step,
           coalesce(nullif(trim(x.first_name), ''), 'there') as nm
      from public.leads x
     where x.emailed and not x.followup_stopped and x.followup_step < 3
       and (x.created_at at time zone 'Asia/Kolkata')::date + (array[1, 4, 8])[x.followup_step + 1] <= today
       and (x.last_followup_at is null or (x.last_followup_at at time zone 'Asia/Kolkata')::date + 3 <= today)
       and not exists (select 1 from public.leads o where lower(o.email) = lower(x.email)
                        and (o.id < x.id or o.followup_stopped))
       and not exists (select 1 from public.enrolments e join auth.users u on u.id = e.user_id
                        where lower(u.email) = lower(x.email) and e.course_id <> 1)
     order by x.id
     limit 50
     for update of x skip locked
  loop
    if l.followup_step = 0 then
      subj := 'Did you open the guide yet?';
      body := '<p>You asked for my free Power BI guide. Here is one way to use it today.</p>'
           || '<p>Pick one report you know. Write down the question it should answer, who asks it, and what they do with the answer. '
           || 'If you can''t fill in all three, a better chart won''t fix the report.</p>'
           || '<p>What report did you pick? Reply and tell me. I read every answer.</p>';
    elsif l.followup_step = 1 then
      subj := '“Why did sales drop?”';
      body := '<p>Managers rarely ask for a chart. They ask, "Why did sales drop?"</p>'
           || '<p>My PL-300 course is built around questions like that. In each topic you work from a business problem to an answer in Power BI, '
           || 'while preparing for the skill areas in Microsoft''s PL-300 exam. I review your homework.</p>'
           || '<p>The founding price is <b>₹1,999 in India or US$49 outside India</b>. You pay once and keep lifetime access.</p>'
           || '<p><a href="' || join_url || '" style="color:#0f2257;font-weight:bold">See the course and join</a></p>'
           || '<p>Not sure it fits you? Reply with your current role and your goal, and I''ll tell you honestly.</p>';
    else
      subj := 'Before you decide on PL-300';
      body := '<p>This is my last email about the PL-300 course. Here is what you should know before you decide.</p>'
           || '<p>What you get:</p><ul>'
           || '<li>Module 0 now, with new modules planned weekly until 7 March 2027</li>'
           || '<li>Homework reviewed by me</li>'
           || '<li>2 timed mock exams in the final module</li>'
           || '<li>A certificate anyone can verify, once you finish the lessons and pass the final quiz</li>'
           || '<li>Lifetime access</li></ul>'
           || '<p>What I don''t promise: a job, a salary or an exam result. The Microsoft exam fee is separate.</p>'
           || '<p>Founding price: <b>₹1,999 in India or US$49 outside India</b>. The later price will be ₹2,999 or US$79.</p>'
           || '<p><a href="' || join_url || '" style="color:#0f2257;font-weight:bold">Join here</a></p>'
           || '<p>Questions? Just reply.</p>';
    end if;

    begin
      perform net.http_post(
        url     := 'https://api.brevo.com/v3/smtp/email',
        headers := jsonb_build_object('api-key', k, 'content-type', 'application/json', 'accept', 'application/json'),
        body    := jsonb_build_object(
          'sender', jsonb_build_object('name', s.sender_name, 'email', s.sender_email),
          'to', jsonb_build_array(jsonb_build_object('email', l.email, 'name', l.nm)),
          'subject', subj,
          'htmlContent',
            '<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#071230;font-size:16px;line-height:1.5">'
            || '<p>Hi ' || public.html_escape(l.nm) || ',</p>' || body
            || '<p>Nayan Dholakia<br><span style="color:#555;font-size:14px">Trainer, Jayvani BI Academy</span></p>'
            || '<p style="color:#666;font-size:12px">You get this email because you asked for a free guide at ' || public.html_escape(site)
            || '. Reply "stop" and you won''t hear from us again.</p></div>'
        ),
        timeout_milliseconds := 5000
      );
      update public.leads set followup_step = l.followup_step + 1, last_followup_at = now() where id = l.id;
      sent := sent + 1;
    exception when others then
      raise warning 'lead follow-up failed: %', sqlerrm;
    end;
  end loop;
  return sent;
end;
$$;
revoke all on function public.send_lead_followups() from public, anon, authenticated;

-- 04:30 UTC = 10:00 AM in India. Scheduling the same name again replaces the old job.
select cron.schedule('lead-followups', '30 4 * * *', 'select public.send_lead_followups()');
