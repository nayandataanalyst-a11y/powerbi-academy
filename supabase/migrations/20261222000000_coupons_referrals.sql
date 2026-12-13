-- Coupons and referral codes.
--
-- What this adds:
--   * coupons          : codes the trainer creates (percent off, or a fixed ₹ and/or US$ amount off,
--                        optional course, expiry date and usage limit). Students never read this
--                        table; they can only ask for a price with a code, through my_price_quote().
--   * referral_codes   : one personal code per student (created the first time they open it).
--   * referral_settings: how much a referred friend saves and how much the student earns.
--   * referrals        : who referred whom (one referrer per student, never yourself).
--   * referral_rewards : what each student has earned, for the trainer to pay out by UPI and
--                        mark as paid.
--   * enrolments.code, orders.code and orders.list_amount: which code was used, and the full
--     price before the discount.
--   * Prices are always worked out on the server: by price_quote() inside the create-order
--     function (₹ and US$ Razorpay orders, and PayPal), and by my_price_quote() for what the
--     enrol page shows. Nothing typed in the browser can change what is charged.
--
-- Run it once in Supabase > SQL Editor, after the earlier files. It is safe to re-run.
-- Run it BEFORE redeploying the payment functions, because they save the code on each order.

-- ---------- columns on existing tables ----------
alter table public.enrolments add column if not exists code text;
alter table public.orders     add column if not exists code text;
alter table public.orders     add column if not exists list_amount integer;

-- Enrolments can now also come from a 100% coupon.
alter table public.enrolments drop constraint if exists enrolments_source_check;
alter table public.enrolments add constraint enrolments_source_check
  check (source in ('razorpay', 'paypal', 'manual', 'coupon'));

-- ---------- coupons ----------
create table if not exists public.coupons (
  code         text primary key check (code ~ '^[A-Z0-9_-]{3,30}$'),
  course_id    integer references public.courses(id) on delete cascade, -- null = every course
  percent_off  integer check (percent_off between 1 and 100),
  inr_off      integer check (inr_off > 0),   -- paise
  usd_off      integer check (usd_off > 0),   -- cents
  max_uses     integer check (max_uses > 0),  -- null = no limit
  expires_at   timestamptz,
  active       boolean not null default true,
  note         text not null default '',
  created_at   timestamptz not null default now(),
  check (percent_off is not null or inr_off is not null or usd_off is not null)
);
alter table public.coupons enable row level security;
revoke all on public.coupons from anon;
drop policy if exists "coupons: trainer" on public.coupons;
create policy "coupons: trainer" on public.coupons
  for all to authenticated using (public.is_course_trainer()) with check (public.is_course_trainer());

-- ---------- referrals ----------
create table if not exists public.referral_settings (
  id                  integer primary key default 1 check (id = 1),
  active              boolean not null default true,
  friend_percent_off  integer not null default 10 check (friend_percent_off between 0 and 90),
  reward_percent      integer not null default 20 check (reward_percent between 0 and 100)
);
insert into public.referral_settings (id) values (1) on conflict (id) do nothing;
alter table public.referral_settings enable row level security;
revoke all on public.referral_settings from anon;
revoke insert, delete on public.referral_settings from authenticated;
drop policy if exists "referral settings: read" on public.referral_settings;
create policy "referral settings: read" on public.referral_settings
  for select to authenticated using (true);
drop policy if exists "referral settings: trainer" on public.referral_settings;
create policy "referral settings: trainer" on public.referral_settings
  for update to authenticated using (public.is_course_trainer()) with check (public.is_course_trainer());

create table if not exists public.referral_codes (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  code       text not null unique check (code ~ '^[A-Z0-9]{4,20}$'),
  created_at timestamptz not null default now()
);
alter table public.referral_codes enable row level security;
revoke all on public.referral_codes from anon;
revoke insert, update, delete on public.referral_codes from authenticated;
drop policy if exists "referral codes: own or trainer" on public.referral_codes;
create policy "referral codes: own or trainer" on public.referral_codes
  for select to authenticated using (user_id = auth.uid() or public.is_course_trainer());

create table if not exists public.referrals (
  user_id     uuid primary key references auth.users(id) on delete cascade, -- the friend who joined
  referrer_id uuid not null references auth.users(id) on delete cascade,
  code        text not null,
  created_at  timestamptz not null default now(),
  check (user_id <> referrer_id)
);
alter table public.referrals enable row level security;
revoke all on public.referrals from anon;
revoke insert, update, delete on public.referrals from authenticated;
drop policy if exists "referrals: trainer" on public.referrals;
create policy "referrals: trainer" on public.referrals
  for select to authenticated using (public.is_course_trainer());

create table if not exists public.referral_rewards (
  id           bigint generated always as identity primary key,
  referrer_id  uuid not null references auth.users(id) on delete cascade,
  referred_id  uuid not null references auth.users(id) on delete cascade,
  course_id    integer not null references public.courses(id) on delete cascade,
  order_id     text references public.orders(id),
  amount       integer not null check (amount >= 0), -- paise or cents
  currency     text not null default 'INR' check (currency in ('INR', 'USD')),
  status       text not null default 'pending' check (status in ('pending', 'paid', 'cancelled')),
  created_at   timestamptz not null default now(),
  paid_at      timestamptz,
  unique (referred_id, course_id)
);
create index if not exists referral_rewards_referrer_idx on public.referral_rewards(referrer_id);
alter table public.referral_rewards enable row level security;
revoke all on public.referral_rewards from anon;
revoke insert, delete on public.referral_rewards from authenticated;
drop policy if exists "referral rewards: own or trainer" on public.referral_rewards;
create policy "referral rewards: own or trainer" on public.referral_rewards
  for select to authenticated using (referrer_id = auth.uid() or public.is_course_trainer());
drop policy if exists "referral rewards: trainer updates" on public.referral_rewards;
create policy "referral rewards: trainer updates" on public.referral_rewards
  for update to authenticated using (public.is_course_trainer()) with check (public.is_course_trainer());

-- ---------- prices ----------
-- Works out the price of one course for one student with an optional code.
-- p_base_inr / p_base_usd are the full prices in paise / cents (null = not sold in that currency).
-- Returns {ok, kind ('coupon' | 'referral' | null), code, label, inr, usd} or {ok: false, error}.
-- Only the payment functions (service role) and the two functions below call this.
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
    if exists (select 1 from public.enrolments where user_id = p_user and code = v_code) then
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
      v_inr := case when v_inr is null then null else (v_inr - (v_inr * c.percent_off / 100)) / 100 * 100 end;
      v_usd := case when v_usd is null then null else v_usd - (v_usd * c.percent_off / 100) end;
      v_label := c.percent_off || '% off';
    else
      -- A fixed discount only applies in the currency it was set for.
      v_inr := case when v_inr is null or c.inr_off is null then v_inr else greatest(v_inr - c.inr_off, 0) end;
      v_usd := case when v_usd is null or c.usd_off is null then v_usd else greatest(v_usd - c.usd_off, 0) end;
      v_label := concat_ws(' / ',
        case when c.inr_off is not null then '₹' || rtrim(to_char(c.inr_off / 100.0, 'FM999999990.##'), '.') || ' off' end,
        case when c.usd_off is not null then 'US$' || trim(to_char(c.usd_off / 100.0, 'FM999999990.00')) || ' off' end);
    end if;
    return jsonb_build_object('ok', true, 'kind', 'coupon', 'code', v_code, 'label', v_label, 'inr', v_inr, 'usd', v_usd,
                              'inr_off', c.percent_off is not null or c.inr_off is not null,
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

-- Full INR price of a course in paise: the Razorpay price, else the UPI amount.
create or replace function public.course_base_inr(p_course integer)
returns integer language sql stable security definer set search_path = public as $$
  select coalesce(c.price_paise,
                  case when c.upi_amount ~ '^\d+(\.\d{1,2})?$' then round(c.upi_amount::numeric * 100)::integer end)
    from public.courses c where c.id = p_course;
$$;
revoke all on function public.course_base_inr(integer) from public, anon, authenticated;

-- Full US$ price of a course in cents, or null when it has none.
create or replace function public.course_base_usd(p_course integer)
returns integer language sql stable security definer set search_path = public as $$
  select case when c.price_usd ~ '^\d+(\.\d{2})?$' then round(c.price_usd::numeric * 100)::integer end
    from public.courses c where c.id = p_course;
$$;
revoke all on function public.course_base_usd(integer) from public, anon, authenticated;

-- What the enrol page shows when a student types a code. The payment function works the
-- price out again on the server, so nothing here can change what is charged.
create or replace function public.my_price_quote(p_course integer, p_code text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Please sign in first.'; end if;
  if not exists (select 1 from public.courses where id = p_course and (published or public.has_access(id))) then
    return jsonb_build_object('ok', false, 'error', 'This course is not available.');
  end if;
  return public.price_quote(auth.uid(), p_course, p_code, public.course_base_inr(p_course), public.course_base_usd(p_course));
end;
$$;
revoke all on function public.my_price_quote(integer, text) from public, anon;
grant execute on function public.my_price_quote(integer, text) to authenticated;

-- Joins a course with a 100% coupon, without any payment.
create or replace function public.enrol_with_free_coupon(p_course integer, p_code text)
returns text language plpgsql volatile security definer set search_path = public as $$
declare uid uuid := auth.uid(); q jsonb;
begin
  if uid is null then raise exception 'Please sign in first.'; end if;
  if not exists (select 1 from public.courses where id = p_course and published) then
    raise exception 'This course is not available.';
  end if;
  if exists (select 1 from public.enrolments where user_id = uid and course_id = p_course) then return 'already'; end if;
  q := public.price_quote(uid, p_course, p_code, public.course_base_inr(p_course), public.course_base_usd(p_course));
  if not (q->>'ok')::boolean then raise exception '%', q->>'error'; end if;
  if q->>'kind' is distinct from 'coupon'
     or not (coalesce((q->>'inr')::integer, 1) = 0 or coalesce((q->>'usd')::integer, 1) = 0) then
    raise exception 'This code does not make the course free. Please pay the discounted price.';
  end if;
  insert into public.enrolments (user_id, course_id, source, code) values (uid, p_course, 'coupon', q->>'code');
  return 'coupon';
end;
$$;
revoke all on function public.enrol_with_free_coupon(integer, text) from public, anon;
grant execute on function public.enrol_with_free_coupon(integer, text) to authenticated;

-- ---------- a student's own referral code ----------
create or replace function public.my_referral()
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare uid uuid := auth.uid(); v_code text; s public.referral_settings; nm text;
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
begin
  if uid is null then raise exception 'Please sign in first.'; end if;
  select code into v_code from public.referral_codes where user_id = uid;
  if v_code is null then
    -- First name (up to 8 letters) plus 4 random characters, for example NAYAN7K2P.
    select upper(regexp_replace(coalesce(nullif(split_part(trim(full_name), ' ', 1), ''), 'JBA'), '[^A-Za-z]', '', 'g'))
      into nm from public.profiles where id = uid;
    nm := left(coalesce(nullif(nm, ''), 'JBA'), 8);
    loop
      v_code := nm;
      for i in 1..4 loop v_code := v_code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1); end loop;
      exit when not exists (select 1 from public.referral_codes where code = v_code)
            and not exists (select 1 from public.coupons where code = v_code);
    end loop;
    insert into public.referral_codes (user_id, code) values (uid, v_code);
  end if;
  select * into s from public.referral_settings where id = 1;
  return jsonb_build_object('code', v_code, 'active', s.active, 'friend_percent_off', s.friend_percent_off, 'reward_percent', s.reward_percent);
end;
$$;
revoke all on function public.my_referral() from public, anon;
grant execute on function public.my_referral() to authenticated;

-- A trainer-made coupon must never clash with a student's referral code.
create or replace function public.coupon_code_free()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.referral_codes where code = new.code) then
    raise exception 'That code is already a student''s referral code. Please pick another.';
  end if;
  return new;
end;
$$;
revoke all on function public.coupon_code_free() from public, anon, authenticated;
drop trigger if exists coupon_code_free on public.coupons;
create trigger coupon_code_free before insert on public.coupons
  for each row execute function public.coupon_code_free();

-- ---------- what happens when an enrolment used a code ----------
-- A referral code records who referred the student and the reward the referrer earned:
-- reward_percent of what the friend actually paid (the order amount and currency).
create or replace function public.enrolment_code_effects()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_ref uuid; s public.referral_settings; v_amount integer; v_cur text := 'INR'; ttl text;
begin
  if new.code is null then return new; end if;
  select user_id into v_ref from public.referral_codes where code = new.code;
  if v_ref is null or v_ref = new.user_id then return new; end if;
  insert into public.referrals (user_id, referrer_id, code) values (new.user_id, v_ref, new.code) on conflict (user_id) do nothing;
  if not exists (select 1 from public.referrals where user_id = new.user_id and referrer_id = v_ref) then return new; end if;
  select * into s from public.referral_settings where id = 1;
  if new.order_id is not null then
    select amount, currency into v_amount, v_cur from public.orders where id = new.order_id;
  else
    v_amount := public.course_base_inr(new.course_id);
    v_amount := v_amount - (v_amount * coalesce(s.friend_percent_off, 0) / 100);
  end if;
  v_amount := coalesce(v_amount, 0) * coalesce(s.reward_percent, 0) / 100;
  insert into public.referral_rewards (referrer_id, referred_id, course_id, order_id, amount, currency)
  values (v_ref, new.user_id, new.course_id, new.order_id, v_amount, coalesce(v_cur, 'INR'))
  on conflict (referred_id, course_id) do nothing;
  if to_regclass('public.notifications') is not null then
    select title into ttl from public.courses where id = new.course_id;
    insert into public.notifications (user_id, kind, title, body, link)
    values (v_ref, 'referral_reward', 'A friend joined with your referral code',
            'Someone you referred joined ' || coalesce(ttl, 'a course') || '. Your reward is waiting.', '#/home');
  end if;
  return new;
end;
$$;
revoke all on function public.enrolment_code_effects() from public, anon, authenticated;
drop trigger if exists enrolment_code_effects on public.enrolments;
create trigger enrolment_code_effects after insert on public.enrolments
  for each row execute function public.enrolment_code_effects();

-- ---------- trainer helper: how often each coupon was used ----------
create or replace function public.coupon_uses()
returns table (code text, uses bigint)
language sql stable security definer set search_path = public as $$
  select e.code, count(*) from public.enrolments e
   where public.is_course_trainer() and e.code is not null group by e.code;
$$;
revoke all on function public.coupon_uses() from public, anon;
grant execute on function public.coupon_uses() to authenticated;
