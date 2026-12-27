// Creates a PayPal order (USD) for the signed-in user and the chosen course. The price comes
// from courses.price_usd (or the PAYPAL_PRICE_USD secret for course 1), never from the browser.
// An optional coupon or referral code is checked and applied on the server.
import { admin, applyCode, loadCourse, cors, json, MIN_CHARGE, paypal, paypalPriceFor, readCode, requireUser } from "../_shared/common.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return json(req, { error: "Method not allowed" }, 405);
  try {
    const db = admin();
    const user = await requireUser(req, db);
    if (!user) return json(req, { error: "Please sign in again" }, 401);
    if (!user.email_confirmed_at) return json(req, { error: "Please confirm your email address before paying" }, 403);

    const course = await loadCourse(db, req);
    if (!course) return json(req, { error: "This course is not available" }, 404);
    if (course.is_free) return json(req, { error: "This course is free. Please reload the page and choose Join free." }, 409);
    const { data: enrolled } = await db.from("enrolments").select("user_id").eq("user_id", user.id).eq("course_id", course.id).maybeSingle();
    if (enrolled) return json(req, { error: "You are already enrolled" }, 409);

    const list = paypalPriceFor(course);
    const priced = await applyCode(db, user.id, course.id, await readCode(req), { inr: null, usd: list.cents });
    if (priced.error) return json(req, { error: priced.error }, 400);
    if (priced.usd === 0) return json(req, { error: "This code makes the course free. Use the \"Join free\" button instead." }, 400);
    const cents = Math.max(priced.usd!, MIN_CHARGE);
    const price = { value: (cents / 100).toFixed(2), cents };
    const order = await paypal("/v2/checkout/orders", {
      method: "POST",
      headers: { "PayPal-Request-Id": crypto.randomUUID() },
      body: JSON.stringify({
        intent: "CAPTURE",
        purchase_units: [{
          amount: { currency_code: "USD", value: price.value },
          description: String(course.title).slice(0, 120),
          custom_id: user.id,
        }],
        payment_source: { paypal: { experience_context: { shipping_preference: "NO_SHIPPING", user_action: "PAY_NOW" } } },
      }),
    });

    const { error } = await db.from("orders").insert({ id: order.id, provider: "paypal", user_id: user.id, course_id: course.id, amount: price.cents, currency: "USD", code: priced.code, list_amount: list.cents });
    if (error) throw error;
    return json(req, { order_id: order.id });
  } catch (e) {
    console.error(e);
    return json(req, { error: "Could not start the PayPal payment. Please try again." }, 500);
  }
});
