import { adminClient, hmacHex, safeEqual, activateEntitlement } from "../_shared/http.ts";

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("POST required", { status: 405 });
  try {
    if (Deno.env.get("RAZORPAY_MODE") !== "test") return new Response("Only sandbox webhook mode is enabled", { status: 403 });
    const secret = Deno.env.get("RAZORPAY_WEBHOOK_SECRET");
    const signature = req.headers.get("x-razorpay-signature") || "";
    const eventId = req.headers.get("x-razorpay-event-id") || "";
    if (!secret || !signature || !eventId) return new Response("Webhook authentication required", { status: 400 });
    const raw = await req.text();
    const expected = await hmacHex(secret, raw);
    if (!safeEqual(expected, signature)) return new Response("Invalid webhook signature", { status: 401 });
    const event = JSON.parse(raw);
    const db = adminClient();
    const payment = event.payload?.payment?.entity;
    const refund = event.payload?.refund?.entity;
    const orderId = payment?.order_id || event.payload?.order?.entity?.id || null;
    const paymentId = payment?.id || refund?.payment_id || null;
    const { error: insertError } = await db.from("payment_events").insert({
      provider_event_id: eventId, event_type: String(event.event || "unknown").slice(0,100),
      provider_order_id: orderId, provider_payment_id: paymentId, verified: true,
    });
    if (insertError?.code === "23505") {
      const { data: prior } = await db.from("payment_events").select("processed_at").eq("provider_event_id", eventId).maybeSingle();
      if (prior?.processed_at) return new Response("Duplicate event", { status: 200 });
    } else if (insertError) throw insertError;

    if (event.event === "payment.captured" && orderId && paymentId) {
      const { data: order } = await db.from("payment_orders").select("amount_paise,currency,environment").eq("provider_order_id", orderId).maybeSingle();
      if (!order || order.environment !== "test" || payment.amount !== order.amount_paise || payment.currency !== order.currency) {
        await db.from("payment_events").update({ verified: false, processed_at: new Date().toISOString() }).eq("provider_event_id", eventId);
        return new Response("Payment does not match sandbox order", { status: 400 });
      }
      await activateEntitlement(db, orderId, paymentId);
    } else if (event.event === "payment.failed" && orderId) {
      await db.from("payment_orders").update({ status: "failed", updated_at: new Date().toISOString() }).eq("provider_order_id", orderId).neq("status", "paid");
    } else if (event.event === "refund.processed" && paymentId) {
      const { data: paidOrder } = await db.from("payment_orders").select("provider_order_id,amount_paise").eq("provider_payment_id", paymentId).maybeSingle();
      if (paidOrder && Number(refund?.amount) >= paidOrder.amount_paise) {
        await db.from("payment_orders").update({ status: "refunded", updated_at: new Date().toISOString() }).eq("provider_order_id", paidOrder.provider_order_id);
        await db.from("entitlements").update({ status: "revoked" }).eq("source_order_id", paidOrder.provider_order_id);
      }
    }
    await db.from("payment_events").update({ processed_at: new Date().toISOString() }).eq("provider_event_id", eventId);
    return new Response("ok", { status: 200 });
  } catch (error) {
    console.error("razorpay-webhook failed", error instanceof Error ? error.message : "unknown error");
    return new Response("Webhook processing failed", { status: 500 });
  }
});
