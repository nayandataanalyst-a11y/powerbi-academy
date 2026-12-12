// Creates a PayPal order (USD) for the signed-in user. The price comes from the
// PAYPAL_PRICE_USD secret, never from the browser.
import { admin, cors, json, paypal, paypalPrice, requireUser } from "../_shared/common.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return json(req, { error: "Method not allowed" }, 405);
  try {
    const db = admin();
    const user = await requireUser(req, db);
    if (!user) return json(req, { error: "Please sign in again" }, 401);
    if (!user.email_confirmed_at) return json(req, { error: "Please confirm your email address before paying" }, 403);

    const { data: enrolled } = await db.from("enrolments").select("user_id").eq("user_id", user.id).maybeSingle();
    if (enrolled) return json(req, { error: "You are already enrolled" }, 409);

    const price = paypalPrice();
    const order = await paypal("/v2/checkout/orders", {
      method: "POST",
      headers: { "PayPal-Request-Id": crypto.randomUUID() },
      body: JSON.stringify({
        intent: "CAPTURE",
        purchase_units: [{
          amount: { currency_code: "USD", value: price.value },
          description: "Course enrolment",
          custom_id: user.id,
        }],
        payment_source: { paypal: { experience_context: { shipping_preference: "NO_SHIPPING", user_action: "PAY_NOW" } } },
      }),
    });

    const { error } = await db.from("orders").insert({ id: order.id, provider: "paypal", user_id: user.id, amount: price.cents, currency: "USD" });
    if (error) throw error;
    return json(req, { order_id: order.id });
  } catch (e) {
    console.error(e);
    return json(req, { error: "Could not start the PayPal payment. Please try again." }, 500);
  }
});
