-- Free demo session.
--
--   * courses.is_free : a free course is joined with one click, without any payment.
--   * enrol_free()    : adds the signed-in student to a published free course. The check is
--                       here in the database, so a paid course can never be joined this way.
--   * enrolments.source 'free' : keeps these apart from paid and trainer-given access. It does
--                       not count as a "first course", so a friend's referral discount still
--                       works on PL-300 after the free demo.
--   * The demo (course 1) becomes free. Students who already joined keep everything.
--
-- Run it once in Supabase > SQL Editor, just BEFORE the website update goes live. Safe to
-- re-run, but it makes the demo free again if you have put a price back on it since.

alter table public.courses add column if not exists is_free boolean not null default false;

alter table public.enrolments drop constraint if exists enrolments_source_check;
alter table public.enrolments add constraint enrolments_source_check
  check (source in ('razorpay', 'paypal', 'manual', 'coupon', 'free'));

create or replace function public.enrol_free(p_course integer)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Please sign in first.'; end if;
  if not exists (select 1 from public.courses where id = p_course and published and is_free) then
    raise exception 'This course is not free to join.';
  end if;
  insert into public.enrolments (user_id, course_id, source) values (auth.uid(), p_course, 'free')
  on conflict (user_id, course_id) do nothing;
end;
$$;
revoke all on function public.enrol_free(integer) from public, anon;
grant execute on function public.enrol_free(integer) to authenticated;

update public.courses
   set is_free = true, price_label = 'Free', regular_price_label = '', offer_note = '', upi_amount = '',
       price_paise = null, price_usd = null, regular_price_usd = null
 where id = 1;
