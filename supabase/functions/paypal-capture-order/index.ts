// Called after the buyer approves in the PayPal popup. The capture (taking the
// money) happens here on the server, and we enrol only if PayPal says COMPLETED
// for the exact amount we created the order with.
import { admin, cors, json, markPaid, paypal, requireUser, toCents } from "../_shared/common.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return json(req, { error: "Method not allowed" }, 405);
  try {
    const db = admin();
    const user = await requireUser(req, db);
    if (!user) return json(req, { error: "Please sign in again" }, 401);

    const { order_id: orderId } = await req.json();
    if (typeof orderId !== "string" || !/^[A-Z0-9]{5,40}$/.test(orderId)) return json(req, { error: "Bad request" }, 400);

    const { data: order } = await db.from("orders").select("user_id,provider,status").eq("id", orderId).maybeSingle();
    if (!order || order.user_id !== user.id || order.provider !== "paypal") return json(req, { error: "Payment could not be verified" }, 400);
    if (order.status === "paid") return json(req, { enrolled: true });

    // The request id makes a retried capture safe: PayPal returns the first result.
    const result = await paypal(`/v2/checkout/orders/${orderId}/capture`, {
      method: "POST",
      headers: { "PayPal-Request-Id": `capture-${orderId}` },
    });
    const cap = result?.purchase_units?.[0]?.payments?.captures?.[0];
    if (result.status !== "COMPLETED" || cap?.status !== "COMPLETED") {
      return json(req, { error: "PayPal has not completed this payment yet. You will be enrolled automatically once it clears." }, 402);
    }

    const r = await markPaid(db, orderId, cap.id, toCents(cap.amount.value), cap.amount.currency_code);
    if (!r.ok) return json(req, { error: "Payment could not be verified" }, 400);
    return json(req, { enrolled: true });
  } catch (e) {
    console.error(e);
    return json(req, { error: "Could not confirm the PayPal payment. If money was taken, you will be enrolled automatically within a few minutes." }, 500);
  }
});
