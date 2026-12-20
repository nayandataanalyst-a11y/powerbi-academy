-- Security hardening (pre-launch audit).
--
-- What this changes:
--   1. Coupon guessing: each signed-in user may try at most 10 unknown codes an hour.
--      Real codes (valid, expired or used up) do not count. Prices are worked out exactly
--      as before; only the guessing is slowed down.
--   2. Roles: a new profile is always created as a student. Nobody can sign up as a
--      trainer by sending role in the sign-up data. (Promote someone with an UPDATE in
--      the SQL editor, as before.)
--   3. Quiz scores: students can never write attempts or answers directly; only the quiz
--      functions can. Skipped automatically if finish_attempt() is not SECURITY DEFINER.
--   4. Homework: uploads limited to 10 MB and to PDF, Word and image files, and each
--      student can only upload into and read their own folder. Submissions and lesson
--      progress can only be written for yourself.
--   5. Lead form: names are cleaned of links and symbols, and guide emails stop after
--      30 an hour or 200 a day, so the form cannot be used to spam people or use up the
--      Brevo quota that notification emails need.
--   6. Signed-out visitors can no longer call the course database functions (only the
--      public certificate check). Signed-in users keep the access they have today.
--
-- Only adds restrictions. Run it once in Supabase > SQL Editor. Safe to re-run.

-- ---------- 1. coupon guessing ----------
create table if not exists public.code_attempts (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  code       text not null,
  created_at timestamptz not null default now()
);
create index if not exists code_attempts_user_idx on public.code_attempts(user_id, created_at desc);
alter table public.code_attempts enable row level security;
revoke all on public.code_attempts from anon, authenticated;

create or replace function public.price_quote_raw(p_user uuid, p_course integer, p_code text, p_base_inr integer, p_base_usd integer)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  c      public.coupons;
  s      public.referral_settings;
  v_ref  uuid;
  v_used integer;
  v_inr  integer := p_base_inr;
  v_usd  integer := p_base_usd;
  v_label text;
begin
  if v_code = '' then
    return jsonb_build_object('ok', true, 'kind', null, 'code', null, 'label', '', 'inr', v_inr, 'usd', v_usd);
  end if;

  select * into c from public.coupons where code = v_code;
  if found then
    if not c.active or (c.expires_at is not null and c.expires_at < now()) then
      return jsonb_build_object('ok', false, 'error', 'This code has expired.');
    end if;
    if c.course_id is not null and c.course_id <> p_course then
      return jsonb_build_object('ok', false, 'error', 'This code is for a different course.');
    end if;
    if exists (select 1 from public.enrolments where user_id = p_user and code = v_code
               and (not c.usd_only or c.course_id is not null or course_id = p_course)) then
      return jsonb_build_object('ok', false, 'error', 'You have already used this code.');
    end if;
    if c.max_uses is not null then
      select count(*) into v_used from public.enrolments where code = v_code;
      if v_used >= c.max_uses then
        return jsonb_build_object('ok', false, 'error', 'This code has been fully used.');
      end if;
    end if;
    if c.percent_off is not null then
      -- Rupee prices are rounded down to whole rupees (₹2,499.50 becomes ₹2,499).
      v_inr := case when v_inr is null or c.usd_only then v_inr else (v_inr - (v_inr * c.percent_off / 100)) / 100 * 100 end;
      v_usd := case when v_usd is null then null else v_usd - (v_usd * c.percent_off / 100) end;
      v_label := c.percent_off || '% off' || case when c.usd_only then ' US$ price' else '' end;
    else
      -- A fixed discount only applies in the currency it was set for.
      v_inr := case when v_inr is null or c.inr_off is null or c.usd_only then v_inr else greatest(v_inr - c.inr_off, 0) end;
      v_usd := case when v_usd is null or c.usd_off is null then v_usd else greatest(v_usd - c.usd_off, 0) end;
      v_label := concat_ws(' / ',
        case when c.inr_off is not null and not c.usd_only then '₹' || rtrim(to_char(c.inr_off / 100.0, 'FM999999990.##'), '.') || ' off' end,
        case when c.usd_off is not null then 'US$' || trim(to_char(c.usd_off / 100.0, 'FM999999990.00')) || ' off' end);
    end if;
    return jsonb_build_object('ok', true, 'kind', 'coupon', 'code', v_code, 'label', v_label, 'inr', v_inr, 'usd', v_usd,
                              'inr_off', not c.usd_only and (c.percent_off is not null or c.inr_off is not null),
                              'usd_off', c.percent_off is not null or c.usd_off is not null);
  end if;

  select user_id into v_ref from public.referral_codes where code = v_code;
  if found then
    select * into s from public.referral_settings where id = 1;
    if not coalesce(s.active, false) or coalesce(s.friend_percent_off, 0) = 0 then
      return jsonb_build_object('ok', false, 'error', 'Referral discounts are paused right now.');
    end if;
    if v_ref = p_user then
      return jsonb_build_object('ok', false, 'error', 'You cannot use your own referral code.');
    end if;
    if exists (select 1 from public.referrals where user_id = p_user and referrer_id <> v_ref) then
      return jsonb_build_object('ok', false, 'error', 'Another student already referred you.');
    end if;
    -- The friend discount is for a first purchase only.
    if exists (select 1 from public.enrolments where user_id = p_user and source in ('razorpay', 'paypal', 'coupon', 'manual') and course_id <> p_course) then
      return jsonb_build_object('ok', false, 'error', 'Referral codes are for your first course only.');
    end if;
    v_inr := case when v_inr is null then null else (v_inr - (v_inr * s.friend_percent_off / 100)) / 100 * 100 end;
    v_usd := case when v_usd is null then null else v_usd - (v_usd * s.friend_percent_off / 100) end;
    return jsonb_build_object('ok', true, 'kind', 'referral', 'code', v_code, 'label', s.friend_percent_off || '% off (friend referral)',
                              'inr', v_inr, 'usd', v_usd, 'inr_off', true, 'usd_off', true);
  end if;

  return jsonb_build_object('ok', false, 'error', 'This code is not valid.');
end;
$$;
revoke all on function public.price_quote_raw(uuid, integer, text, integer, integer) from public, anon, authenticated;

-- Same signature as before, so the payment functions need no change.
create or replace function public.price_quote(p_user uuid, p_course integer, p_code text, p_base_inr integer, p_base_usd integer)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare q jsonb;
begin
  if coalesce(trim(p_code), '') <> '' and p_user is not null
     and (select count(*) from public.code_attempts
           where user_id = p_user and created_at > now() - interval '1 hour') >= 10 then
    return jsonb_build_object('ok', false, 'error', 'Too many codes tried. Please wait an hour and try again.');
  end if;
  q := public.price_quote_raw(p_user, p_course, p_code, p_base_inr, p_base_usd);
  if q->>'error' = 'This code is not valid.' and p_user is not null then
    insert into public.code_attempts (user_id, code) values (p_user, left(upper(trim(p_code)), 40));
    delete from public.code_attempts where created_at < now() - interval '7 days';
  end if;
  return q;
end;
$$;
revoke all on function public.price_quote(uuid, integer, text, integer, integer) from public, anon, authenticated;

-- my_price_quote now writes (through price_quote), so it can no longer be STABLE.
alter function public.my_price_quote(integer, text) volatile;

-- ---------- 2. nobody signs up as a trainer ----------
create or replace function public.guard_profile_role()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    -- Covers the sign-up trigger too (auth.uid() is null there), so a role sent in the
    -- sign-up metadata is ignored.
    if not coalesce(public.is_course_trainer(), false) then
      new.role := 'student';
    end if;
    return new;
  end if;
  -- auth.uid() is null for the SQL editor and the service role.
  if auth.uid() is null or public.is_course_trainer() then
    return new;
  end if;
  if new.role is distinct from old.role then
    raise exception 'Only a trainer can change roles';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_profile_role() from public, anon, authenticated;

-- ---------- 3. quiz scores only through the quiz functions ----------
do $$
declare v_definer boolean;
begin
  select bool_and(p.prosecdef) into v_definer
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'finish_attempt';
  if coalesce(v_definer, false) then
    revoke insert, update, delete on public.attempts from anon, authenticated;
    revoke insert, update, delete on public.attempt_answers from anon, authenticated;
  else
    raise notice 'finish_attempt() is not SECURITY DEFINER, so attempts were left as they are. Tell Claude.';
  end if;
end $$;
revoke all on public.question_keys from anon;

-- ---------- 4. homework uploads ----------
update storage.buckets
   set public = false,
       file_size_limit = 10 * 1024 * 1024,
       allowed_mime_types = array[
         'application/pdf', 'application/msword',
         'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
         'image/png', 'image/jpeg', 'application/octet-stream']
 where id = 'homework';

-- RESTRICTIVE: ANDed with the existing rules, so they can only take access away.
drop policy if exists "homework: own folder upload" on storage.objects;
create policy "homework: own folder upload" on storage.objects
  as restrictive for insert to authenticated
  with check (bucket_id <> 'homework' or (storage.foldername(name))[1] = auth.uid()::text or public.is_course_trainer());
drop policy if exists "homework: own folder read" on storage.objects;
create policy "homework: own folder read" on storage.objects
  as restrictive for select to authenticated
  using (bucket_id <> 'homework' or (storage.foldername(name))[1] = auth.uid()::text or public.is_course_trainer());

drop policy if exists "submissions: own only" on public.submissions;
create policy "submissions: own only" on public.submissions
  as restrictive for insert to authenticated
  with check (user_id = auth.uid() and file_path like auth.uid()::text || '/%');

drop policy if exists "lesson_progress: own only" on public.lesson_progress;
create policy "lesson_progress: own only" on public.lesson_progress
  as restrictive for insert to authenticated with check (user_id = auth.uid());

-- ---------- 5. lead form ----------
create or replace function public.clean_lead()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- Letters, spaces, hyphens and apostrophes only: no links or markup in "Hi <name>".
  new.first_name := left(trim(regexp_replace(coalesce(new.first_name, ''), '[^[:alpha:] ''-]', '', 'g')), 40);
  new.country    := left(regexp_replace(coalesce(new.country, ''), '[^[:alpha:] ''-]', '', 'g'), 40);
  new.email      := lower(trim(new.email));
  new.emailed    := false;
  return new;
end;
$$;
revoke all on function public.clean_lead() from public, anon, authenticated;
drop trigger if exists clean_lead on public.leads;
create trigger clean_lead before insert on public.leads
  for each row execute function public.clean_lead();

-- The guide email goes out only while under 30 an hour and 200 a day. Leads are still
-- saved above the limit; the trainer can send the guide by hand.
do $$
declare src text;
begin
  select pg_get_functiondef('public.email_lead()'::regprocedure) into src;
  if src not like '%interval ''1 hour''%' then
    src := replace(src,
      'if today >= 250 then return new; end if;',
      'if today >= 200 then return new; end if;
  if (select count(*) from public.leads where emailed and created_at > now() - interval ''1 hour'') >= 30 then return new; end if;');
    execute src;
  end if;
end $$;
revoke all on function public.email_lead() from public, anon, authenticated;

-- ---------- 6. signed-out visitors cannot call the course functions ----------
-- Postgres lets everyone call a new function unless told otherwise. Signed-in users keep
-- exactly the access they have today; only verify_certificate stays open to everyone.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig, has_function_privilege('authenticated', p.oid, 'execute') as auth_ok
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind = 'f' and p.prosecdef
       and p.prorettype <> 'trigger'::regtype
       and p.proname not in ('verify_certificate')
       and has_function_privilege('anon', p.oid, 'execute')
  loop
    if f.auth_ok then execute format('grant execute on function %s to authenticated', f.sig); end if;
    execute format('revoke execute on function %s from public, anon', f.sig);
  end loop;
end $$;
