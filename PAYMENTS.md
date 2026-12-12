# Paid enrolment setup (Razorpay + Supabase)

Students sign up for free, but they only see lessons, the quiz, homework and the
handout after paying (or after the trainer gives them free access).

## How it stays secure

| Step | Where it runs | Why it is safe |
|---|---|---|
| Create order | `create-order` Edge Function | Price comes from a server secret, so it cannot be changed in the browser. |
| Pay | Razorpay Checkout popup | Card and UPI details go straight to Razorpay. |
| Confirm | `verify-payment` Edge Function | Checks the HMAC signature with the secret key, then asks Razorpay that the payment is captured and the amount matches. |
| Backup confirm | `razorpay-webhook` Edge Function | Enrols students who closed the tab mid-payment. Checks the webhook signature. |
| Access | `enrolments` table + RLS | Students can read their own row but never write it. Only the functions (service role) and the trainer (free access only) can. |
| Content | `lessons` table, private `course-files` bucket | Readable only with an enrolment. |

The secret key and webhook secret live only in Supabase secrets. The browser
only ever sees the public Razorpay key id.

## One-time setup

1. **Razorpay account.** Sign up at razorpay.com and start in **Test mode**.
   In Dashboard > Account & Settings > API Keys, generate a key pair.
2. **Database.** In Supabase > SQL Editor, run
   `supabase/migrations/20261212000000_paid_enrolment.sql`.
   It gives every existing student free access. Remove the `insert into public.enrolments` block first if you do not want that.
3. **Lessons.** Run the lesson seed SQL (kept out of this public repo) in the SQL Editor.
   To regenerate it from a private lessons file:
   `node scripts/lessons-to-sql.mjs private/lessons.js > private/lessons_seed.sql`
4. **Handout.** In Supabase > Storage > `course-files`, upload
   `PowerBI_Business_First_Student_Handout.pdf`.
5. **Secrets.** In Supabase > Edge Functions > Secrets, add:
   - `RAZORPAY_KEY_ID` (starts with `rzp_test_` or `rzp_live_`)
   - `RAZORPAY_KEY_SECRET`
   - `RAZORPAY_WEBHOOK_SECRET` (any long random string; use the same one in step 7)
   - `COURSE_PRICE_PAISE` (price in paise, so ₹4,999 is `499900`)
   - `ALLOWED_ORIGINS` (your site, for example `https://nayandataanalyst-a11y.github.io`)
6. **Deploy functions.** With the Supabase CLI:
   `supabase functions deploy create-order verify-payment razorpay-webhook`
   (`supabase/config.toml` turns off the gateway JWT check because each function checks its caller itself.)
7. **Webhook.** In Razorpay Dashboard > Webhooks, add
   `https://<project-ref>.supabase.co/functions/v1/razorpay-webhook`
   with the secret from step 5 and the events `payment.captured`, `order.paid` and `payment.failed`.
8. **Price label.** Set `PRICE_LABEL` in `config.js` to match `COURSE_PRICE_PAISE`.
9. **Test** with Razorpay's test cards or test UPI ID, then switch to live keys
   (new key pair and a new webhook in live mode) when KYC is approved.

## Notes

- The old `lessons.js` and PDF were public on GitHub Pages and are still in this
  repo's git history. Anyone who saved them keeps them; rewriting history only helps
  against people who have not looked yet.
- Refunds are done from the Razorpay dashboard. To also remove access, delete the
  student's row in `enrolments` from the Supabase Table Editor.
