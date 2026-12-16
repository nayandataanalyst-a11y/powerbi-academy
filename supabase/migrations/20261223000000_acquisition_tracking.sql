-- Acquisition tracking and the Nigeria / Kenya price.
--
--   * signup_sources : one row per new account. It holds the audience segment the student
--                      picked at sign-up (college student, graduate or job seeker, working
--                      professional) and where their first visit came from (utm_* tags,
--                      referring site, landing page, time zone). A trigger on auth.users
--                      fills it from the sign-up metadata, and it never blocks a sign-up.
--   * acquisition_summary(p_days) : trainer-only report. For each segment, source and
--                      campaign it gives sign-ups, paid students per course and revenue.
--   * coupons.usd_only : a coupon that discounts only US$ prices. Indian ₹ prices stay
--                      the same. A US$-only coupon for every course can be used once per
--                      course, so one code covers the demo and PL-300.
--   * AFRICA50       : 50% off US$ prices on every course, for Nigeria and Kenya campaigns
--                      (demo US$2.50, PL-300 US$24.50). Share it with ?ref=AFRICA50 links.
--
-- Safe to run more than once.

-- ---------- signup_sources ----------
create table if not exists public.signup_sources (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  segment      text check (segment in ('student', 'graduate', 'professional')),
  utm_source   text,
  utm_medium   text,
  utm_campaign text,
  utm_content  text,
  referrer     text,
  landing      text,
  timezone     text,
  created_at   timestamptz not null default now()
);
alter table public.signup_sources enable row level security;
revoke all on public.signup_sources from anon;
drop policy if exists "signup sources: trainer reads" on public.signup_sources;
create policy "signup sources: trainer reads" on public.signup_sources
  for select to authenticated using (public.is_course_trainer());

-- Keeps a metadata value short and plain: at most 100 characters, or null when empty.
create or replace function public.clean_meta(v text)
returns text language sql immutable as $$
  select nullif(left(regexp_replace(trim(coalesce(v, '')), '[[:cntrl:]]', '', 'g'), 100), '');
$$;

create or replace function public.save_signup_source()
returns trigger language plpgsql security definer set search_path = public as $$
declare m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
begin
  begin
    insert into public.signup_sources (user_id, segment, utm_source, utm_medium, utm_campaign, utm_content, referrer, landing, timezone)
    values (new.id,
      case when m->>'segment' in ('student', 'graduate', 'professional') then m->>'segment' end,
      lower(public.clean_meta(m->>'utm_source')), lower(public.clean_meta(m->>'utm_medium')),
      lower(public.clean_meta(m->>'utm_campaign')), public.clean_meta(m->>'utm_content'),
      public.clean_meta(m->>'referrer'), public.clean_meta(m->>'landing'), public.clean_meta(m->>'timezone'))
    on conflict (user_id) do nothing;
  exception when others then
    raise warning 'save_signup_source skipped: %', sqlerrm; -- never block a sign-up
  end;
  return new;
end;
$$;
revoke all on function public.save_signup_source() from public, anon, authenticated;
drop trigger if exists save_signup_source on auth.users;
create trigger save_signup_source after insert on auth.users
  for each row execute function public.save_signup_source();

-- ---------- trainer report ----------
-- p_days = 0 means all time. Source falls back to the referring site, then "direct".
create or replace function public.acquisition_summary(p_days integer default 30)
returns table (segment text, source text, campaign text, signups bigint, paid jsonb)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not public.is_course_trainer() then raise exception 'Trainers only'; end if;
  return query
  with u as (
    select p.id as user_id,
           coalesce(ss.segment, 'unknown') as seg,
           coalesce(ss.utm_source, case when ss.referrer is not null then 'site: ' || ss.referrer end, 'direct') as src,
           coalesce(ss.utm_campaign, '-') as camp
    from public.profiles p
    left join public.signup_sources ss on ss.user_id = p.id
    where coalesce(p.role, 'student') <> 'trainer'
      and (coalesce(p_days, 0) <= 0 or p.created_at >= now() - make_interval(days => p_days))
  ), pd as (
    select u.seg, u.src, u.camp, od.course_id, count(distinct od.user_id) as students,
           coalesce(sum(od.amount) filter (where od.currency = 'INR'), 0) as inr,
           coalesce(sum(od.amount) filter (where od.currency = 'USD'), 0) as usd
    from u join public.orders od on od.user_id = u.user_id and od.status = 'paid'
    group by u.seg, u.src, u.camp, od.course_id
  )
  select u.seg, u.src, u.camp, count(*)::bigint,
         coalesce((select jsonb_object_agg(pd.course_id::text, jsonb_build_object('students', pd.students, 'inr', pd.inr, 'usd', pd.usd))
                   from pd where pd.seg = u.seg and pd.src = u.src and pd.camp = u.camp), '{}'::jsonb)
  from u group by u.seg, u.src, u.camp
  order by count(*) desc;
end;
$$;
revoke all on function public.acquisition_summary(integer) from public, anon;
grant execute on function public.acquisition_summary(integer) to authenticated;

-- ---------- US$-only coupons ----------
alter table public.coupons add column if not exists usd_only boolean not null default false;

-- Same as the version in 20261222000000_coupons_referrals.sql, plus two rules for usd_only
-- coupons: ₹ prices are left alone, and an all-course code is "used" per course.
create or replace function public.price_quote(p_user uuid, p_course integer, p_code text, p_base_inr integer, p_base_usd integer)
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
revoke all on function public.price_quote(uuid, integer, text, integer, integer) from public, anon, authenticated;

-- ---------- the Nigeria / Kenya code ----------
insert into public.coupons (code, course_id, percent_off, usd_only, note)
values ('AFRICA50', null, 50, true, 'Nigeria and Kenya: 50% off US$ prices (demo US$2.50, PL-300 US$24.50)')
on conflict (code) do update set usd_only = true;
