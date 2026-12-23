// Supabase project: powerbi-academy. The publishable key is safe to show in a browser
// because every table is protected by row-level security.
window.CONFIG = {
  SUPABASE_URL: "https://wtxqqkrfunjktwkbydhk.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_zx-M9OxrdBR0NfhXyALTFg_k71jqnHC",
  COURSE_NAME: "Jayvani BI Academy",
  SESSION_NAME: "Power BI Business-First Demo Session",
  TRAINER: "Nayan Dholakia",
  TRAINER_PHOTO: "img/trainer.jpg", // shown on the sign-in and enrol pages; "" hides it
  // The public address of the site, used in the certificate QR code and verify link.
  SITE_URL: "https://jayvanibiacademy.com/",
  // Trainer links shown in the footer and on the certificate page.
  LINKEDIN_URL: "https://www.linkedin.com/in/nayan-dholakia/",
  YOUTUBE_URL: "https://www.youtube.com/@ProblemSolvedWithNayan",
  INSTAGRAM_URL: "https://www.instagram.com/jayvanibiacademy/",
  // Shown on the enrol page only. The amount actually charged is set on the server
  // (COURSE_PRICE_PAISE secret in Supabase), so keep the two in step.
  PRICE_LABEL: "₹11",
  // Optional: the price after the offer ends, shown as "later ₹X". Only use a price you will
  // really charge later; never a "was" price nobody paid. "" hides it.
  REGULAR_PRICE_LABEL: "",
  OFFER_NOTE: "Promotional demo session price",
  // Razorpay (live): UPI, cards, netbanking and wallets in India, plus international cards.
  // Visitors outside India pay the course's US$ price in USD when it has one. Set to false to hide the button.
  RAZORPAY_ENABLED: true,
  // Manual UPI (Google Pay, PhonePe, Paytm...). Students pay you directly, then send
  // proof; you unlock them with "Give free access" in the trainer view.
  // Set UPI_ID to "" to switch this off once Razorpay is live.
  UPI_ID: "", // was "nayan.grems@okhdfcbank"; Razorpay now covers UPI with instant access
  UPI_NAME: "Nayan Dholakia",
  UPI_AMOUNT: "11.00",
  UPI_CONTACT: "WhatsApp +91 7622045191", // shown to students as where to send proof
  UPI_WHATSAPP: "917622045191", // country code + number, digits only; adds a "Send proof on WhatsApp" button
  UPI_QR_IMAGE: "upi-qr.jpg", // optional: path to your own QR image (e.g. "upi-qr.png"); leave empty to generate one
  // Optional PayPal for international students. The client id is public by design;
  // the client secret goes only in Supabase secrets. Leave empty to hide PayPal.
  PAYPAL_CLIENT_ID: "",
  // Shown on the sign-in page to visitors outside India. Keep it in step with the demo
  // course's "International price in US$" (Editor > All courses > Settings).
  PRICE_LABEL_INTL: "US$5",
  // The demo line on the sign-in page reads "Demo: <this title> · <price>".
  DEMO_TITLE: "Business domain understanding before Power BI",
  // Optional: a second course announced on the sign-in page under the demo price.
  // Keep the prices in step with that course's settings (Editor > All courses > Settings).
  // Set to null to hide it.
  FEATURED_COURSE: {
    ID: 2,
    TITLE: "Power BI PL-300: Business-First",
    NOTE: "Founding batch price",
    // REGULAR_* = the price after the founding batch, shown as "later ₹2,999".
    PRICE_LABEL: "₹1,999", REGULAR_PRICE_LABEL: "₹2,999",
    PRICE_LABEL_INTL: "US$49", REGULAR_PRICE_LABEL_INTL: "US$79"
  }
};
