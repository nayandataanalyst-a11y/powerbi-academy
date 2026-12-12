// Creates a Razorpay (INR) order for the signed-in user and the chosen course. The price comes
// from courses.price_paise (or the COURSE_PRICE_PAISE secret for course 1), never from the browser.
import { admin, loadCourse, coursePriceFor, cors, env, json, razorpay, requireUser } from "../_shared/common.ts";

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
    const { data: enrolled } = await db.from("enrolments").select("user_id").eq("user_id", user.id).eq("course_id", course.id).maybeSingle();
    if (enrolled) return json(req, { error: "You are already enrolled" }, 409);

    // Test keys accept fake payments (e.g. success@razorpay), so never let the
    // public site use them unless ALLOW_TEST_PAYMENTS=true is set while testing.
    if (env("RAZORPAY_KEY_ID").startsWith("rzp_test_") && Deno.env.get("ALLOW_TEST_PAYMENTS") !== "true") {
      return json(req, { error: "Online payments are not open yet. Please use the UPI option." }, 503);
    }

    const amount = coursePriceFor(course);
    const order = await razorpay("/orders", {
      method: "POST",
      body: JSON.stringify({
        amount,
        currency: "INR",
        receipt: `u_${user.id.slice(0, 8)}_${Date.now()}`,
        notes: { user_id: user.id, course_id: String(course.id) },
      }),
    });

    const { error } = await db.from("orders").insert({ id: order.id, provider: "razorpay", user_id: user.id, course_id: course.id, amount, currency: "INR" });
    if (error) throw error;

    // Only the public key id goes back to the browser.
    return json(req, { order_id: order.id, amount, currency: "INR", key_id: env("RAZORPAY_KEY_ID") });
  } catch (e) {
    console.error(e);
    return json(req, { error: "Could not start the payment. Please try again." }, 500);
  }
});
