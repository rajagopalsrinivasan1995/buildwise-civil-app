import { adminClient, hmacHex, identity, preflight, respond, safeEqual, activateEntitlement } from "../_shared/http.ts";

Deno.serve(async (req: Request) => {
  const options = preflight(req); if (options) return options;
  if (req.method !== "POST") return respond(req, { error: "POST required" }, 405);
  try {
    if (Deno.env.get("RAZORPAY_MODE") !== "test") return respond(req, { error: "Live verification is not enabled" }, 403);
    const user = await identity(req);
    if (!user) return respond(req, { error: "Sign in required" }, 401);
    const { order_id, payment_id, signature } = await req.json();
    if (![order_id, payment_id, signature].every(v => typeof v === "string" && v.length < 200)) return respond(req, { error: "Invalid payment verification request" }, 400);
    const keyId = Deno.env.get("RAZORPAY_KEY_ID"), secret = Deno.env.get("RAZORPAY_KEY_SECRET");
    if (!keyId || !secret) return respond(req, { error: "Sandbox payment credentials not configured" }, 503);
    const expected = await hmacHex(secret, `${order_id}|${payment_id}`);
    if (!safeEqual(expected, signature)) return respond(req, { error: "Invalid payment signature" }, 400);
    const db = adminClient();
    const { data: order, error } = await db.from("payment_orders").select("*").eq("provider_order_id", order_id).eq("user_id", user.id).maybeSingle();
    if (error || !order) return respond(req, { error: "Order does not belong to this account" }, 404);
    if (order.environment !== "test" || order.status === "refunded" || order.status === "cancelled") return respond(req, { error: "Order is not eligible for activation" }, 409);

    // Verify the payment state and amount directly with Razorpay, not from browser claims alone.
    const paymentResponse = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(payment_id)}`, {
      headers: { "Authorization": `Basic ${btoa(`${keyId}:${secret}`)}` },
    });
    let payment = await paymentResponse.json();
    if (!paymentResponse.ok || payment.order_id !== order_id || payment.amount !== order.amount_paise ||
        payment.currency !== "INR" || !["captured","authorized"].includes(payment.status)) {
      return respond(req, { error: "Provider payment is not valid for this order" }, 400);
    }
    if (payment.status === "authorized") {
      const captureResponse = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(payment_id)}/capture`, {
        method: "POST",
        headers: { "Authorization": `Basic ${btoa(`${keyId}:${secret}`)}`, "Content-Type": "application/json" },
        body: JSON.stringify({ amount: order.amount_paise, currency: "INR" }),
      });
      payment = await captureResponse.json();
      if (!captureResponse.ok || payment.status !== "captured" || payment.order_id !== order_id ||
          payment.amount !== order.amount_paise || payment.currency !== "INR") {
        return respond(req, { error: "Payment authorization could not be captured; entitlement remains inactive" }, 409);
      }
    }
    await activateEntitlement(db, order_id, payment_id);
    return respond(req, { verified: true, plan: order.plan_key });
  } catch (error) {
    console.error("verify-payment failed", error instanceof Error ? error.message : "unknown error");
    return respond(req, { error: "Payment verification is pending or failed" }, 500);
  }
});
