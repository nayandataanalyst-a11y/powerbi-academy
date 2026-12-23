-- Alerts for new leads and payments, and an optional WhatsApp number on the guide forms.
--
--   * leads.whatsapp : optional. Saved as +<country code><number> when the country code is
--                      known (typed by the visitor, or a 10-digit number from India).
--   * notify_new_lead : tells the trainer about each new free-guide request.
--   * notify_payment  : tells the trainer when an order is paid.
--
-- Alerts appear under the bell. They also go out by email when emails are switched on in
-- Trainer > Email settings, like every other notification. Lead alerts stop at 20 an hour
-- and 60 a day, so the public form cannot flood the inbox or use up the Brevo quota; the
-- leads themselves are still saved. A problem with an alert never blocks a lead or a payment.
--
-- Needs 20261217000000_notifications.sql, 20261218000000_courses_batches.sql,
-- 20261224000000_leads.sql and 20261225000000_security_hardening.sql.
-- Run it once in Supabase > SQL Editor. Safe to re-run.

-- ---------- optional WhatsApp number ----------
alter table public.leads add column if not exists whatsapp text not null default '';
alter table public.leads drop constraint if exists leads_whatsapp_check;
alter table public.leads add constraint leads_whatsapp_check check (whatsapp = '' or whatsapp ~ '^\+?[0-9]{7,15}$');
grant insert (whatsapp) on public.leads to anon, authenticated;

-- Same as in 20261225000000_security_hardening.sql, plus the WhatsApp number.
create or replace function public.clean_lead()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  raw    text := trim(coalesce(new.whatsapp, ''));
  digits text := regexp_replace(raw, '[^0-9]', '', 'g');
  intl   boolean := raw like '+%' or raw like '00%';
begin
  -- Letters, spaces, hyphens and apostrophes only: no links or markup in "Hi <name>".
  new.first_name := left(trim(regexp_replace(coalesce(new.first_name, ''), '[^[:alpha:] ''-]', '', 'g')), 40);
  new.country    := left(regexp_replace(coalesce(new.country, ''), '[^[:alpha:] ''-]', '', 'g'), 40);
  new.email      := lower(trim(new.email));
  new.emailed    := false;

  if raw like '00%' then digits := substr(digits, 3); end if;
  if not intl and new.country = 'India' then
    digits := ltrim(digits, '0');
    if length(digits) = 10 then digits := '91' || digits; intl := true;
    elsif length(digits) = 12 and digits like '91%' then intl := true; end if;
  end if;
  -- An unusable number is dropped rather than losing the lead.
  new.whatsapp := case when length(digits) between 7 and 15 then case when intl then '+' else '' end || digits else '' end;
  return new;
end;
$$;
revoke all on function public.clean_lead() from public, anon, authenticated;

-- ---------- new lead ----------
create or replace function public.notify_new_lead()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    insert into public.notifications (user_id, kind, title, body, link)
    select p.id, 'new_lead',
           'New lead: ' || coalesce(nullif(new.first_name, ''), new.email),
           case new.segment when 'student' then 'College student' when 'graduate' then 'Graduate or job seeker' else 'Working professional' end
             || coalesce(', ' || nullif(new.country, ''), '')
             || E'\nEmail: ' || new.email
             || case when new.whatsapp like '+%' then E'\nWhatsApp: https://wa.me/' || substr(new.whatsapp, 2)
                     when new.whatsapp <> '' then E'\nWhatsApp (no country code given): ' || new.whatsapp else '' end
             || coalesce(E'\nCame from: ' || nullif(concat_ws(' / ', new.utm_source, new.utm_campaign), ''), ''),
           '#/trainer'
      from public.profiles p
     where p.role = 'trainer'
       and (select count(*) from public.notifications n where n.user_id = p.id and n.kind = 'new_lead'
             and n.created_at > now() - interval '1 hour') < 20
       and (select count(*) from public.notifications n where n.user_id = p.id and n.kind = 'new_lead'
             and n.created_at > now() - interval '1 day') < 60;
  exception when others then
    raise warning 'lead alert failed: %', sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function public.notify_new_lead() from public, anon, authenticated;
drop trigger if exists notify_new_lead on public.leads;
create trigger notify_new_lead after insert on public.leads
  for each row execute function public.notify_new_lead();

-- ---------- payment received ----------
-- Fires once, when an order first becomes paid (the webhook and the browser may both report it).
create or replace function public.notify_payment()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  buyer  text;
  addr   text;
  course text;
begin
  if new.status <> 'paid' or (tg_op = 'UPDATE' and old.status = 'paid') then return new; end if;
  begin
    select coalesce(nullif(p.full_name, ''), u.email), u.email into buyer, addr
      from auth.users u left join public.profiles p on p.id = u.id where u.id = new.user_id;
    select title into course from public.courses where id = new.course_id;
    insert into public.notifications (user_id, kind, title, body, link)
    select p.id, 'payment_received',
           'Payment received: ' || case new.currency when 'INR' then '₹' when 'USD' then 'US$' else new.currency || ' ' end
             || regexp_replace(trim(to_char(new.amount / 100.0, 'FM999999990.00')), '\.00$', ''),
           coalesce(buyer, 'A student') || ' joined ' || coalesce(course, 'a course') || '.'
             || coalesce(E'\nEmail: ' || addr, '') || coalesce(E'\nCode used: ' || nullif(new.code, ''), '')
             || E'\nSend a personal welcome message today.',
           '#/trainer'
      from public.profiles p where p.role = 'trainer';
  exception when others then
    raise warning 'payment alert failed: %', sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function public.notify_payment() from public, anon, authenticated;
drop trigger if exists notify_payment on public.orders;
create trigger notify_payment after insert or update of status on public.orders
  for each row execute function public.notify_payment();
