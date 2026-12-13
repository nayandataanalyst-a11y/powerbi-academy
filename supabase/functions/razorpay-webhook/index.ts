// Razorpay calls this when a payment is captured, so a student who closes the
// tab mid-payment still gets enrolled. Authenticated by the webhook signature.
import { admin, env, hmacHex, markPaid, safeEqual, settleRazorpayOrder } from "../_shared/common.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const raw = await req.text();
  const signature = req.headers.get("X-Razorpay-Signature") ?? "";
  const expected = await hmacHex(env("RAZORPAY_WEBHOOK_SECRET"), raw);
  if (!safeEqual(expected, signature)) return new Response("Invalid signature", { status: 401 });

  try {
    const event = JSON.parse(raw);
    if (event.event === "payment.captured" || event.event === "order.paid") {
      const p = event.payload?.payment?.entity;
      if (p?.order_id && p.status === "captured") {
        const r = await markPaid(admin(), p.order_id, p.id, p.amount, p.currency);
        if (!r.ok) console.warn(`Webhook ignored for ${p.order_id}: ${r.reason}`);
      }
    } else if (event.event === "payment.authorized") {
      // Accounts without auto-capture: take the money and enrol (re-checked with Razorpay).
      const p = event.payload?.payment?.entity;
      if (p?.order_id) await settleRazorpayOrder(admin(), p.order_id);
    } else if (event.event === "payment.failed") {
      const p = event.payload?.payment?.entity;
      if (p?.order_id) await admin().from("orders").update({ status: "failed" }).eq("id", p.order_id).eq("status", "created");
    }
    return new Response("ok");
  } catch (e) {
    console.error(e);
    // A 5xx makes Razorpay retry later, which is what we want for temporary errors.
    return new Response("error", { status: 500 });
  }
});
