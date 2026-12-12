// Supabase project: powerbi-academy. The publishable key is safe to show in a browser
// because every table is protected by row-level security.
window.CONFIG = {
  SUPABASE_URL: "https://wtxqqkrfunjktwkbydhk.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_zx-M9OxrdBR0NfhXyALTFg_k71jqnHC",
  COURSE_NAME: "Jayvani BI Academy",
  TRAINER: "Nayan Dholakia",
  // Shown on the enrol page only. The amount actually charged is set on the server
  // (COURSE_PRICE_PAISE secret in Supabase), so keep the two in step.
  PRICE_LABEL: "₹0 (set your price)",
  // International students pay by PayPal in USD. The client id is public by design;
  // the client secret goes only in Supabase secrets. Leave empty to hide PayPal.
  PAYPAL_CLIENT_ID: "",
  PRICE_LABEL_INTL: "US$0 (set your price)"
};
