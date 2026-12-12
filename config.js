// Supabase project: powerbi-academy. The publishable key is safe to show in a browser
// because every table is protected by row-level security.
window.CONFIG = {
  SUPABASE_URL: "https://wtxqqkrfunjktwkbydhk.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_zx-M9OxrdBR0NfhXyALTFg_k71jqnHC",
  COURSE_NAME: "Jayvani BI Academy",
  TRAINER: "Nayan Dholakia",
  // Shown on the enrol page only. The amount actually charged is set on the server
  // (COURSE_PRICE_PAISE secret in Supabase), so keep the two in step.
  PRICE_LABEL: "₹1,499",
  // Set to false to hide the Razorpay button (for example while waiting for KYC).
  RAZORPAY_ENABLED: false,
  // Manual UPI (Google Pay, PhonePe, Paytm...). Students pay you directly, then send
  // proof; you unlock them with "Give free access" in the trainer view.
  // Set UPI_ID to "" to switch this off once Razorpay is live.
  UPI_ID: "nayan.grems@okhdfcbank",
  UPI_NAME: "Nayan Dholakia",
  UPI_AMOUNT: "1499.00",
  UPI_CONTACT: "", // where students send the transaction ID, e.g. "WhatsApp +91 98xxxxxxx or email you@example.com"
  UPI_QR_IMAGE: "", // optional: path to your own QR image (e.g. "upi-qr.png"); leave empty to generate one
  // International students pay by PayPal in USD. The client id is public by design;
  // the client secret goes only in Supabase secrets. Leave empty to hide PayPal.
  PAYPAL_CLIENT_ID: "",
  PRICE_LABEL_INTL: "US$0 (set your price)"
};
