-- International (US$) prices for overseas students, charged by Razorpay in USD.
--   * courses.price_usd         : what overseas students pay, e.g. '49.00' (already existed for PayPal)
--   * courses.regular_price_usd : optional old US$ price, shown crossed out, e.g. '79.00'
-- Run once in Supabase > SQL Editor. Safe to re-run.

alter table public.courses
  add column if not exists regular_price_usd text
  check (regular_price_usd is null or regular_price_usd ~ '^\d+(\.\d{2})?$');

-- Starting prices. Change them later in Editor > All courses > Settings.
update public.courses set price_usd = '5.00' where id = 1;
update public.courses set price_usd = '49.00', regular_price_usd = '79.00'
 where title ilike '%PL-300%' and price_usd is null;
