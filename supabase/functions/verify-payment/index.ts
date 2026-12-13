// Called by the browser right after Razorpay Checkout succeeds. Checks the
// signature with the secret key, confirms the payment with Razorpay, then enrols.
import { admin, cors, env, hmacHex, json, markPaid, razorpay, requireUser, safeEqual, settleRazorpayOrder } from "../_shared/common.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return json(req, { error: "Method not allowed" }, 405);
  try {
    const db = admin();
    const user = await requireUser(req, db);
    if (!user) return json(req, { error: "Please sign in again" }, 401);

    const body = await req.json().catch(() => ({}));

    // "I have already paid": look up this user's recent unpaid orders with Razorpay
    // directly. Nothing from the browser is trusted except who is signed in.
    if (body.check === true) {
      const since = new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString();
      const { data: open } = await db.from("orders").select("id").eq("user_id", user.id).eq("provider", "razorpay")
        .neq("status", "paid").gte("created_at", since).order("created_at", { ascending: false }).limit(5);
      let enrolled = false;
      for (const o of open ?? []) if (await settleRazorpayOrder(db, o.id)) enrolled = true;
      return json(req, { enrolled });
    }

    const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = body;
    if (![orderId, paymentId, signature].every((v) => typeof v === "string" && v.length > 0 && v.length < 200)) {
      return json(req, { error: "Bad request" }, 400);
    }

    const expected = await hmacHex(env("RAZORPAY_KEY_SECRET"), `${orderId}|${paymentId}`);
    if (!safeEqual(expected, signature)) return json(req, { error: "Payment could not be verified" }, 400);

    const { data: order } = await db.from("orders").select("user_id").eq("id", orderId).maybeSingle();
    if (!order || order.user_id !== user.id) return json(req, { error: "Payment could not be verified" }, 400);

    // Ask Razorpay directly so we only enrol on money that was actually taken.
    let payment = await razorpay(`/payments/${encodeURIComponent(paymentId)}`);
    if (payment.order_id !== orderId) return json(req, { error: "Payment could not be verified" }, 400);
    if (payment.status === "authorized") {
      payment = await razorpay(`/payments/${encodeURIComponent(paymentId)}/capture`, {
        method: "POST",
        body: JSON.stringify({ amount: payment.amount, currency: payment.currency }),
      });
    }
    if (payment.status !== "captured") return json(req, { error: "Payment is not complete yet" }, 402);

    const r = await markPaid(db, orderId, paymentId, payment.amount, payment.currency);
    if (!r.ok) return json(req, { error: "Payment could not be verified" }, 400);
    return json(req, { enrolled: true });
  } catch (e) {
    console.error(e);
    return json(req, { error: "Could not confirm the payment. If money was taken, you will be enrolled automatically within a few minutes." }, 500);
  }
});
