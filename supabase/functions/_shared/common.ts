// Shared helpers for the payment Edge Functions. Secrets come from
// Supabase > Edge Functions > Secrets and never reach the browser.
import { createClient, type SupabaseClient, type User } from "jsr:@supabase/supabase-js@2";

export function env(name: string): string {
  const v = Deno.env.get(name);
  if (!v) throw new Error(`Missing secret ${name}`);
  return v;
}

const allowed = (Deno.env.get("ALLOWED_ORIGINS") ?? "").split(",").map((s) => s.trim()).filter(Boolean);

export function cors(req: Request): Record<string, string> {
  const origin = req.headers.get("Origin") ?? "";
  return {
    "Access-Control-Allow-Origin": allowed.includes(origin) ? origin : (allowed[0] ?? ""),
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

export function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...cors(req), "Content-Type": "application/json" } });
}

export function admin(): SupabaseClient {
  return createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
}

export async function requireUser(req: Request, db: SupabaseClient): Promise<User | null> {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data, error } = await db.auth.getUser(token);
  return error ? null : data.user;
}

export async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Constant-time comparison so signature checks do not leak timing.
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function razorpay(path: string, init: RequestInit = {}): Promise<any> {
  const auth = btoa(`${env("RAZORPAY_KEY_ID")}:${env("RAZORPAY_KEY_SECRET")}`);
  const res = await fetch(`https://api.razorpay.com/v1${path}`, {
    ...init,
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Razorpay ${path} failed: ${res.status} ${body?.error?.description ?? ""}`);
  return body;
}

// Reads the course a buyer picked. Only published courses can be bought.
export async function loadCourse(db: SupabaseClient, req: Request): Promise<any | null> {
  let id = 1;
  try { const b = await req.clone().json(); if (b && b.course_id !== undefined) id = Number(b.course_id); } catch { /* no body: course 1 */ }
  if (!Number.isInteger(id) || id < 1) return null;
  const { data } = await db.from("courses").select("id,title,published,price_paise,price_usd").eq("id", id).maybeSingle();
  return data && data.published ? data : null;
}

// Price in paise: the course's own price, or the COURSE_PRICE_PAISE secret for course 1.
export function coursePriceFor(course: any): number {
  if (course?.price_paise) return course.price_paise;
  if (course?.id === 1) return coursePrice();
  throw new Error(`Course ${course?.id} has no INR price`);
}

// USD price for PayPal: the course's own price, or the PAYPAL_PRICE_USD secret for course 1.
export function paypalPriceFor(course: any): { value: string; cents: number } {
  if (course?.price_usd) { const cents = Math.round(Number(course.price_usd) * 100); return { value: (cents / 100).toFixed(2), cents }; }
  if (course?.id === 1) return paypalPrice();
  throw new Error(`Course ${course?.id} has no USD price`);
}

// Which currency the buyer asked for ("INR" unless they sent "USD"). Only a hint:
// the amount always comes from the course row on the server.
export async function wantedCurrency(req: Request): Promise<"INR" | "USD"> {
  try { const b = await req.clone().json(); return b?.currency === "USD" ? "USD" : "INR"; } catch { return "INR"; }
}

// US$ price in cents for Razorpay USD orders, or null if the course has none.
export function usdCentsFor(course: any): number | null {
  const raw = String(course?.price_usd ?? "").trim();
  if (!/^\d+(\.\d{2})?$/.test(raw)) return null;
  const cents = Math.round(Number(raw) * 100);
  return cents >= 100 ? cents : null;
}

// Reads the optional coupon or referral code the buyer typed (letters, digits, - and _).
export async function readCode(req: Request): Promise<string> {
  try {
    const b = await req.clone().json();
    const c = typeof b?.code === "string" ? b.code.trim().toUpperCase() : "";
    return /^[A-Z0-9_-]{3,30}$/.test(c) ? c : "";
  } catch { return ""; }
}

// Applies a coupon or referral code on the server (price_quote in the database), to both the
// rupee and the US$ price, so a code works whichever currency the order ends up in.
// Bases and results are in the smallest unit (paise / cents); null = not sold in that currency.
export async function applyCode(
  db: SupabaseClient, userId: string, courseId: number, code: string, base: { inr: number | null; usd: number | null },
): Promise<{ inr: number | null; usd: number | null; code: string | null; error?: string }> {
  if (!code) return { ...base, code: null };
  const { data, error } = await db.rpc("price_quote", {
    p_user: userId, p_course: courseId, p_code: code, p_base_inr: base.inr, p_base_usd: base.usd,
  });
  if (error) throw error;
  if (!data?.ok) return { ...base, code: null, error: data?.error ?? "This code is not valid." };
  const pick = (v: unknown, b: number | null) => {
    if (b === null) return null;
    const n = Number(v);
    if (v === null || v === undefined || !Number.isInteger(n) || n < 0 || n > b) throw new Error("price_quote returned a bad amount");
    return n;
  };
  return { inr: pick(data.inr, base.inr), usd: pick(data.usd, base.usd), code: data.code };
}

// Smallest amount Razorpay and PayPal accept: ₹1 or US$1.
export const MIN_CHARGE = 100;

export function coursePrice(): number {
  const paise = Number(env("COURSE_PRICE_PAISE"));
  if (!Number.isInteger(paise) || paise < 100) throw new Error("COURSE_PRICE_PAISE must be a whole number of paise, at least 100");
  return paise;
}

// Price for international (PayPal) buyers, e.g. PAYPAL_PRICE_USD = "59.00".
export function paypalPrice(): { value: string; cents: number } {
  const raw = env("PAYPAL_PRICE_USD").trim();
  if (!/^\d+(\.\d{2})?$/.test(raw)) throw new Error('PAYPAL_PRICE_USD must look like "59.00"');
  const cents = Math.round(Number(raw) * 100);
  if (cents < 100) throw new Error("PAYPAL_PRICE_USD must be at least 1.00");
  return { value: (cents / 100).toFixed(2), cents };
}

export function paypalBase(): string {
  return Deno.env.get("PAYPAL_ENV") === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com";
}

export async function paypal(path: string, init: RequestInit = {}): Promise<any> {
  const basic = btoa(`${env("PAYPAL_CLIENT_ID")}:${env("PAYPAL_CLIENT_SECRET")}`);
  const tok = await fetch(`${paypalBase()}/v1/oauth2/token`, {
    method: "POST",
    headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials",
  });
  if (!tok.ok) throw new Error(`PayPal auth failed: ${tok.status}`);
  const { access_token } = await tok.json();
  const res = await fetch(`${paypalBase()}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`PayPal ${path} failed: ${res.status} ${body?.name ?? ""} ${body?.message ?? ""}`);
  return body;
}

// The single place that turns a confirmed payment into an enrolment.
// Called by the verify/capture functions and by both webhooks; safe to call twice.
export async function markPaid(
  db: SupabaseClient, orderId: string, paymentId: string, amount: number, currency: string,
): Promise<{ ok: boolean; reason?: string }> {
  const { data: order, error } = await db.from("orders").select("*").eq("id", orderId).maybeSingle();
  if (error) throw error;
  if (!order) return { ok: false, reason: "unknown order" };
  if (amount !== order.amount || currency.toUpperCase() !== order.currency) return { ok: false, reason: "amount mismatch" };

  if (order.status !== "paid") {
    const { error: e1 } = await db.from("orders")
      .update({ status: "paid", payment_id: paymentId, paid_at: new Date().toISOString() })
      .eq("id", orderId);
    if (e1) throw e1;
  }
  const { error: e2 } = await db.from("enrolments")
    .upsert({ user_id: order.user_id, course_id: order.course_id ?? 1, source: order.provider, order_id: orderId, code: order.code ?? null },
            { onConflict: "user_id,course_id", ignoreDuplicates: true });
  if (e2) throw e2;
  return { ok: true };
}

// Asks Razorpay what happened to one of our orders and enrols the buyer if the money
// was taken. Captures payments that are only "authorized" (accounts without
// auto-capture). Used when the browser never got the checkout callback, e.g. a
// phone that switched to a UPI app and reloaded the page on the way back.
export async function settleRazorpayOrder(db: SupabaseClient, orderId: string): Promise<boolean> {
  const { data: order } = await db.from("orders").select("id,amount,currency,provider,status").eq("id", orderId).maybeSingle();
  if (!order || order.provider !== "razorpay") return false;
  const list = await razorpay(`/orders/${encodeURIComponent(orderId)}/payments`);
  for (let p of list?.items ?? []) {
    if (p.order_id !== orderId || p.amount !== order.amount || String(p.currency).toUpperCase() !== order.currency) continue;
    if (p.status === "authorized") {
      p = await razorpay(`/payments/${encodeURIComponent(p.id)}/capture`, {
        method: "POST",
        body: JSON.stringify({ amount: p.amount, currency: p.currency }),
      });
    }
    if (p.status === "captured") {
      const r = await markPaid(db, orderId, p.id, p.amount, p.currency);
      if (r.ok) return true;
    }
  }
  return false;
}

export function toCents(value: string): number {
  return Math.round(Number(value) * 100);
}
