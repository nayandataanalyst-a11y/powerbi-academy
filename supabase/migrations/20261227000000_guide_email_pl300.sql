-- The free-guide email now offers only the PL-300 course (no demo session).
--
-- Replaces email_lead() from 20261224000000_leads.sql and keeps the sending limits
-- from 20261225000000_security_hardening.sql (30 an hour, 200 a day). Only the wording
-- and the button change. Existing leads are not emailed again.
--
-- Run it once in Supabase > SQL Editor. Safe to re-run.

create or replace function public.email_lead()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare
  s      public.notification_settings;
  k      text;
  list   integer;
  today  integer;
  site   text;
  nm     text := coalesce(nullif(trim(new.first_name), ''), 'there');
  subj   text;
  intro  text;
  guide  text;
  btn    text;
  course text;
begin
  select * into s from public.notification_settings where id = 1;
  if s is null or s.sender_email = '' then return new; end if;
  select count(*) into today from public.leads where emailed and created_at >= date_trunc('day', now());
  if today >= 200 then return new; end if;
  if (select count(*) from public.leads where emailed and created_at > now() - interval '1 hour') >= 30 then return new; end if;
  begin
    select decrypted_secret into k from vault.decrypted_secrets where name = 'brevo_api_key' limit 1;
  exception when others then k := null;
  end;
  if k is null or k = '' then return new; end if;
  site := rtrim(coalesce(nullif(s.site_url, ''), 'https://jayvanibiacademy.com/'), '/');
  course := site || '/?utm_source=email&utm_medium=welcome&utm_campaign='
          || case new.segment when 'student' then 's1_students' when 'graduate' then 's2_freshers' else 's3_pros' end
          || '&seg=' || new.segment || '#/join';

  if new.segment = 'student' then
    subj  := 'Your Business Departments 101 guide';
    guide := site || '/guides/business-departments-101.pdf';
    btn   := 'Download the guide';
    intro := 'Here is your guide. Start with the Sales page: the one number every sales team checks each Monday. '
          || 'Then open the free retail dashboard on our site and see if you can find the fastest-growing category in under 10 minutes.'
          || '<br><br>If you want to learn to answer questions like that yourself, my PL-300 course teaches Power BI through business problems, and I review your homework. '
          || 'Founding price <b>₹1,999 in India or US$49 outside India</b>.';
  elsif new.segment = 'graduate' then
    subj  := 'Your Power BI Fresher Kit: 25 interview questions inside';
    guide := site || '/guides/power-bi-fresher-kit.pdf';
    btn   := 'Download the Fresher Kit';
    intro := 'Your kit is ready. Before anything else, read question 1: "A manager says sales are down. What do you do first?" '
          || 'Most freshers describe a chart. The answer employers want starts with the business.'
          || '<br><br>That is how my PL-300 course teaches, through business problems. Founding price <b>₹1,999 in India or US$49 outside India</b>.';
  else
    subj  := 'Your Report Automation Checklist (start with #3)';
    guide := site || '/guides/report-automation-checklist.pdf';
    btn   := 'Download the checklist';
    intro := 'Here are the checklist and the 10-measure DAX pack. If you only do one thing this week, automate #3, Sales vs target: '
          || 'it is the report most teams rebuild by hand and the easiest to fix.'
          || '<br><br>My PL-300 course teaches the skills behind reports like these at your own pace, and I review your homework. '
          || 'Founding price <b>₹1,999 in India or US$49 outside India</b>.';
  end if;

  begin
    perform net.http_post(
      url     := 'https://api.brevo.com/v3/smtp/email',
      headers := jsonb_build_object('api-key', k, 'content-type', 'application/json', 'accept', 'application/json'),
      body    := jsonb_build_object(
        'sender', jsonb_build_object('name', s.sender_name, 'email', s.sender_email),
        'to', jsonb_build_array(jsonb_build_object('email', new.email, 'name', nm)),
        'subject', subj,
        'htmlContent',
          '<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#071230;font-size:16px;line-height:1.5">'
          || '<p>Hi ' || public.html_escape(nm) || ',</p><p>' || intro || '</p>'
          || '<p><a href="' || guide || '" style="display:inline-block;background:#f2c811;color:#071230;padding:10px 22px;border-radius:22px;font-weight:bold;text-decoration:none">' || btn || '</a></p>'
          || '<p><a href="' || course || '" style="color:#0f2257;font-weight:bold">See the PL-300 course</a></p>'
          || '<p style="font-size:14px">Module 0 is open now, and new modules are planned weekly until 7 March 2027. The Microsoft exam fee is separate.</p>'
          || '<p>Nayan Dholakia<br><span style="color:#555;font-size:14px">Power Platform Solution Architect &amp; Trainer, Jayvani BI Academy</span></p>'
          || '<p style="color:#666;font-size:12px">You get this email because you asked for this guide at ' || public.html_escape(site)
          || '. Reply "stop" and you will not hear from us again.</p></div>'
      ),
      timeout_milliseconds := 5000
    );
    select brevo_list_id into list from public.lead_lists where segment = new.segment;
    perform net.http_post(
      url     := 'https://api.brevo.com/v3/contacts',
      headers := jsonb_build_object('api-key', k, 'content-type', 'application/json', 'accept', 'application/json'),
      body    := jsonb_strip_nulls(jsonb_build_object(
        'email', new.email,
        'attributes', jsonb_build_object('FIRSTNAME', new.first_name),
        'listIds', case when list is not null then jsonb_build_array(list) end,
        'updateEnabled', true)),
      timeout_milliseconds := 5000
    );
    update public.leads set emailed = true where id = new.id;
  exception when others then
    raise warning 'lead email failed: %', sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function public.email_lead() from public, anon, authenticated;
