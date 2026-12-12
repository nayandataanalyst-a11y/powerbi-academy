// PayPal calls this when a capture completes (including ones that were pending
// at first). Every event is verified with PayPal's verify-webhook-signature API
// before we trust it.
import { admin, env, markPaid, paypal, toCents } from "../_shared/common.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const raw = await req.text();
  let event: any;
  try { event = JSON.parse(raw); } catch { return new Response("Bad request", { status: 400 }); }

  try {
    const h = (n: string) => req.headers.get(n) ?? "";
    const check = await paypal("/v1/notifications/verify-webhook-signature", {
      method: "POST",
      body: JSON.stringify({
        auth_algo: h("paypal-auth-algo"),
        cert_url: h("paypal-cert-url"),
        transmission_id: h("paypal-transmission-id"),
        transmission_sig: h("paypal-transmission-sig"),
        transmission_time: h("paypal-transmission-time"),
        webhook_id: env("PAYPAL_WEBHOOK_ID"),
        webhook_event: event,
      }),
    });
    if (check.verification_status !== "SUCCESS") return new Response("Invalid signature", { status: 401 });

    const cap = event.resource;
    const orderId = cap?.supplementary_data?.related_ids?.order_id;
    if (event.event_type === "PAYMENT.CAPTURE.COMPLETED" && orderId && cap.status === "COMPLETED") {
      const r = await markPaid(admin(), orderId, cap.id, toCents(cap.amount.value), cap.amount.currency_code);
      if (!r.ok) console.warn(`PayPal webhook ignored for ${orderId}: ${r.reason}`);
    } else if ((event.event_type === "PAYMENT.CAPTURE.DENIED" || event.event_type === "PAYMENT.CAPTURE.DECLINED") && orderId) {
      await admin().from("orders").update({ status: "failed" }).eq("id", orderId).eq("status", "created");
    }
    return new Response("ok");
  } catch (e) {
    console.error(e);
    return new Response("error", { status: 500 });
  }
});
