-- Read-only security check. Changes nothing and shows no keys or passwords.
-- Run it in Supabase > SQL Editor after 20261225000000_security_hardening.sql.
-- Every row it returns is something to look at; no rows means all clear.

-- 1. Tables in public with row-level security switched off (anyone with the public key could read or write them).
select 'RLS is OFF' as problem, c.relname as item
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity

union all
-- 2. Rules that let signed-out visitors (anon) read or change a table. Only the leads insert is expected.
select 'anon can ' || p.cmd, p.tablename || ' [' || p.policyname || ']'
  from pg_policies p
 where p.schemaname = 'public' and 'anon' = any(p.roles)
   and not (p.tablename = 'leads' and p.cmd = 'INSERT')

union all
-- 3. Rules that let any signed-in user see every row (using true) on tables with personal data.
select 'every signed-in user can ' || p.cmd, p.tablename || ' [' || p.policyname || ']'
  from pg_policies p
 where p.schemaname = 'public' and p.qual = 'true'
   and p.tablename in ('profiles', 'attempts', 'attempt_answers', 'lesson_progress', 'submissions', 'orders', 'enrolments', 'leads')

union all
-- 4. Database functions that signed-out visitors can call. Only verify_certificate (and helpers) are expected.
select 'anon can call', p.proname
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.prosecdef
   and has_function_privilege('anon', p.oid, 'execute')
   and p.prorettype <> 'trigger'::regtype
   and p.proname not in ('verify_certificate')

union all
-- 5. More than one trainer, or a trainer you do not recognise.
select 'trainer account', coalesce(email, id::text)
  from public.profiles where role = 'trainer'

union all
-- 6. Public storage buckets (anyone with the link can download every file).
select 'public bucket', id from storage.buckets where public;
