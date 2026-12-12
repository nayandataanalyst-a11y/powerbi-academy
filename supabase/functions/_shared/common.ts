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

export function coursePrice(): number {
  const paise = Number(env("COURSE_PRICE_PAISE"));
  if (!Number.isInteger(paise) || paise < 100) throw new Error("COURSE_PRICE_PAISE must be a whole number of paise, at least 100");
  return paise;
}

// The single place that turns a confirmed payment into an enrolment.
// Called by verify-payment and by the webhook; safe to call twice for the same order.
export async function markPaid(db: SupabaseClient, orderId: string, paymentId: string, amount: number): Promise<{ ok: boolean; reason?: string }> {
  const { data: order, error } = await db.from("orders").select("*").eq("id", orderId).maybeSingle();
  if (error) throw error;
  if (!order) return { ok: false, reason: "unknown order" };
  if (amount !== order.amount) return { ok: false, reason: "amount mismatch" };

  if (order.status !== "paid") {
    const { error: e1 } = await db.from("orders")
      .update({ status: "paid", payment_id: paymentId, paid_at: new Date().toISOString() })
      .eq("id", orderId);
    if (e1) throw e1;
  }
  const { error: e2 } = await db.from("enrolments")
    .upsert({ user_id: order.user_id, source: "razorpay", order_id: orderId }, { onConflict: "user_id", ignoreDuplicates: true });
  if (e2) throw e2;
  return { ok: true };
}
