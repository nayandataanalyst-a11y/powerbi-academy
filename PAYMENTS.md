# Paid enrolment setup (Razorpay, PayPal and Supabase)

Students sign up for free, but they only see lessons, the quiz, homework and the
handout after paying (or after the trainer gives them free access).
Students in India pay in INR through **Razorpay**; international students pay in
USD through **PayPal**.

## How it stays secure

| Step | Where it runs | Why it is safe |
|---|---|---|
| Create order | `create-order` Edge Function | Price comes from a server secret, so it cannot be changed in the browser. |
| Pay | Razorpay Checkout popup | Card and UPI details go straight to Razorpay. |
| Confirm | `verify-payment` Edge Function | Checks the HMAC signature with the secret key, then asks Razorpay that the payment is captured and the amount matches. |
| Backup confirm | `razorpay-webhook` Edge Function | Enrols students who closed the tab mid-payment. Checks the webhook signature. |
| PayPal order | `paypal-create-order` Edge Function | USD price comes from a server secret. |
| PayPal capture | `paypal-capture-order` Edge Function | The money is captured on the server, and we enrol only when PayPal reports COMPLETED for the exact amount. |
| PayPal backup | `paypal-webhook` Edge Function | Handles captures that clear later. Each event is checked with PayPal's signature verification API. |
| Access | `enrolments` table + RLS | Students can read their own row but never write it. Only the functions (service role) and the trainer (free access only) can. |
| Content | `lessons` table, private `course-files` bucket | Readable only with an enrolment. |

Secret keys and webhook secrets live only in Supabase secrets. The browser only
ever sees the public Razorpay key id and PayPal client id.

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
   - `COURSE_PRICE_PAISE` (price in paise: ₹11 is `1100`, ₹1,499 is `149900`)
   - `PAYPAL_CLIENT_ID` and `PAYPAL_CLIENT_SECRET` (step 10)
   - `PAYPAL_WEBHOOK_ID` (step 10)
   - `PAYPAL_PRICE_USD` (for example `59.00`)
   - `PAYPAL_ENV` (`sandbox` while testing, `live` when ready)
   - `ALLOWED_ORIGINS` (your site, for example `https://jayvanibiacademy.com`)
6. **Deploy functions.** With the Supabase CLI:
   `supabase functions deploy create-order verify-payment razorpay-webhook paypal-create-order paypal-capture-order paypal-webhook`
   (`supabase/config.toml` turns off the gateway JWT check because each function checks its caller itself.)
7. **Webhook.** In Razorpay Dashboard > Webhooks, add
   `https://<project-ref>.supabase.co/functions/v1/razorpay-webhook`
   with the secret from step 5 and the events `payment.captured`, `order.paid` and `payment.failed`.
8. **Price labels.** In `config.js`, set `PRICE_LABEL` to match `COURSE_PRICE_PAISE`
   and `PRICE_LABEL_INTL` to match `PAYPAL_PRICE_USD`.
9. **Test** with Razorpay's test cards or test UPI ID, then switch to live keys
   (new key pair and a new webhook in live mode) when KYC is approved.
10. **PayPal.** You need a PayPal Business account (Indian accounts can receive
    international payments). At developer.paypal.com > Apps & Credentials, create an app
    (Sandbox first) to get the client id and secret. Under that app, add a webhook to
    `https://<project-ref>.supabase.co/functions/v1/paypal-webhook` for
    `PAYMENT.CAPTURE.COMPLETED`, `PAYMENT.CAPTURE.DENIED` and `PAYMENT.CAPTURE.DECLINED`,
    and copy its Webhook ID into `PAYPAL_WEBHOOK_ID`. Put the client id (not the secret)
    in `PAYPAL_CLIENT_ID` in `config.js` too; leaving it empty hides the PayPal option.
    For live, repeat with a Live app and set `PAYPAL_ENV` to `live`.

## Notes

- The old `lessons.js` and PDF were public on GitHub Pages and are still in this
  repo's git history. Anyone who saved them keeps them; rewriting history only helps
  against people who have not looked yet.
- Refunds are done from the Razorpay or PayPal dashboard. To also remove access, delete the
  student's row in `enrolments` from the Supabase Table Editor.

## Manual UPI (until Razorpay is live)

`config.js` has a **Pay directly by UPI** option: set `UPI_ID`, `UPI_NAME`, `UPI_AMOUNT`
and `UPI_CONTACT`. The page shows a QR code (generated in the browser by
`vendor/qrcode.js`, MIT licence) or your own image via `UPI_QR_IMAGE`. Nothing is
automatic on this path: check the money arrived in your bank app, then click
**Give free access** for that student in the trainer view. Set `UPI_ID` to `""` to
turn it off.

`RAZORPAY_ENABLED: false` hides the Razorpay button. Separately, `create-order`
refuses to start payments with `rzp_test_` keys unless the secret
`ALLOW_TEST_PAYMENTS` is `true`, because test keys accept fake payments such as
`success@razorpay`. Set it only while testing.

## Email confirmation and password reset

The sign-up form asks for the email twice, sends a confirmation link, and offers
"Resend confirmation email" and "Forgot password?". `create-order` and
`paypal-create-order` also refuse users whose email is not confirmed.

Supabase settings this needs (Authentication):
- **Sign In / Providers > Email**: turn on **Confirm email**.
- **URL Configuration**: Site URL `https://jayvanibiacademy.com/`,
  and add the Redirect URL `https://jayvanibiacademy.com/**`
  (plus `http://localhost:8000/**` for local testing).
- Supabase's built-in email sender is for testing only and sends just a few emails
  an hour. For real students, set up custom SMTP (Authentication > Emails > SMTP Settings),
  for example with Resend, Brevo or Zoho Mail. The live site uses Brevo.

If sign-up says the confirmation email could not be sent (Supabase: "Error sending
confirmation email"), Supabase could not hand the email to Brevo. The exact reason is in
Supabase > Logs > Auth:
- `535`: wrong Login or SMTP key. Generate a new **SMTP** key in Brevo (not an API key)
  and save it as the password in Supabase's SMTP Settings.
- `525`: Brevo is blocking Supabase's IP address. Brevo > Security > Authorized IPs >
  **Deactivate for SMTP**.
- `450`: Brevo has not activated, or has paused, the account. Contact Brevo support.

A failed sign-up saves no account, so the student can sign up again with the same email.
This is separate from `brevo_api_key` in Vault, which only sends notification and guide emails.

## Free demo session

The demo (course 1) is free. Run `supabase/migrations/20261228000000_free_demo.sql` once; it adds
`courses.is_free` and `enrol_free()`, which joins a student without a payment and refuses any
course that is not marked free. The site promotes only PL-300 (`FEATURED_COURSE` in `config.js`);
the demo is linked from one FAQ answer and the PL-300 join page. To make any course free or paid
again, use **Editor > All courses > Settings > Free course** and set its prices there.

## Training slides (view only)

The PowerPoint deck is shown on the **Slides** page to enrolled students only.
It is stored as images in the private `course-files` bucket under `slides/`
(`slide-01.webp`, `slide-01-full.webp`, ..., `manifest.json`) and loaded with
signed URLs that expire after an hour. The viewer keeps the deck's clickable
buttons (Prev, Menu, Next, section jumps, "Reveal answer" and quiz answers),
has no download link, blocks right-click and dragging, and shows the student's
name and email as a faint watermark. Screenshots are still possible: this stops
easy downloading, not copying of what is on screen.

To update the slides: run `scripts/pptx-to-slides.sh deck.pptx slides` (needs
LibreOffice), then in the portal open **Trainer > Course slides**, select every
file in the `slides` folder and click **Upload slides**. Do not commit the slide
images to this public repo.

What images cannot keep: fade-in animation timing (reveals simply fade in),
typing into the deck's text boxes, and any video or sound.

## Trainer links

`LINKEDIN_URL` and `YOUTUBE_URL` in `config.js` add a footer on every page and a
"Connect and share your review" card on the certificate page. Set either to `""` to hide it.

## Certificates with an ID and a verify page

Run `supabase/migrations/20261213000000_certificates.sql` once in Supabase > SQL Editor.
When a student opens their certificate, the server checks they finished every lesson and
scored at least 8, then gives them a certificate ID (like `JBA-7HA9-A7S8`). The ID and a QR
code are printed on the certificate. Anyone can check an ID at `#/verify/<ID>` without
signing in; it shows only the name, session, score and date.
To withdraw a certificate, set `revoked` to true for its row in the `certificates` table.

Students can download the certificate as a PDF, or as a 7-second video recorded in their
browser (MP4 in current Chrome, Edge and Safari; WebM in Firefox).
The signature uses the Herr Von Muellerhoff font (SIL Open Font License), in `fonts/`.

## Multiple courses

Each course has its own price, set by the trainer in **Editor > All courses > Settings**:
the price label and UPI amount shown to students, the Razorpay price in rupees
(`courses.price_paise`) and an optional PayPal price in US$ (`courses.price_usd`).
For course 1, an empty Razorpay or PayPal price falls back to the `COURSE_PRICE_PAISE`
and `PAYPAL_PRICE_USD` secrets. The browser sends only the course id. The price is always
read on the server.

After running `20261218000000_courses_batches.sql`, redeploy the payment functions before
switching Razorpay or PayPal on, because enrolments are now one row per student per course:
`supabase functions deploy create-order verify-payment razorpay-webhook paypal-create-order paypal-capture-order paypal-webhook`

## Going live with Razorpay (India and international)

1. In the Razorpay Dashboard, switch the top toggle to **Live mode**, then
   Account & Settings > API Keys > **Generate Key**. Download the key file.
2. In Supabase > Edge Functions > Secrets, replace `RAZORPAY_KEY_ID` (starts with
   `rzp_live_`) and `RAZORPAY_KEY_SECRET` with the live pair. Delete `ALLOW_TEST_PAYMENTS`
   if you ever set it.
3. Still in Live mode: Account & Settings > Webhooks > Add New Webhook, URL
   `https://wtxqqkrfunjktwkbydhk.supabase.co/functions/v1/razorpay-webhook`, events
   `payment.captured`, `order.paid` and `payment.failed`, and the same secret as
   `RAZORPAY_WEBHOOK_SECRET` (or a new one, and update the secret).
4. `ALLOWED_ORIGINS` must list the live site, e.g.
   `https://jayvanibiacademy.com,https://www.jayvanibiacademy.com`.
5. Redeploy so every function has the latest code:
   `npx supabase functions deploy create-order verify-payment razorpay-webhook`
6. International cards: see "Prices for students outside India" below.

## Prices for students outside India (US$)

Each course can have an **International price in US$** (and an optional crossed-out old
US$ price) in **Editor > All courses > Settings** (`courses.price_usd`,
`courses.regular_price_usd`). Run `supabase/migrations/20261221000000_intl_prices.sql` once;
it adds the column and sets the PL-300 course to US$49 (later US$79).

- The site guesses the visitor's country from the device's time zone (India =
  `Asia/Kolkata`), then its language. Everyone else sees the US$ price. A
  **Pay in: ₹ / US$** switch on the join page lets anyone change it; the choice is remembered.
- `create-order` gets only the course id and `"USD"` or `"INR"`. The amount comes from the
  course row. US$ orders are Razorpay orders in USD (cards only, no UPI), so this needs
  International payments active on the Razorpay account.
- If Razorpay refuses a USD order, `create-order` falls back to the rupee price and the
  page tells the buyer they are paying in rupees.
- `verify-payment` and `razorpay-webhook` enrol only when the payment's amount **and**
  currency match the stored order, so a USD order cannot be settled with a rupee payment.
- A course with no US$ price is sold in rupees to everyone, as before.
- `FEATURED_COURSE.PRICE_LABEL_INTL` in `config.js` is the US$ price shown on the public pages;
  keep it in step with the PL-300 course's US$ price.
