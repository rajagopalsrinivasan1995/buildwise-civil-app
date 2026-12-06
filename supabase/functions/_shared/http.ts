import { createClient } from "npm:@supabase/supabase-js@2";

const allowed = (Deno.env.get("ALLOWED_ORIGINS") || "")
  .split(",").map((x) => x.trim()).filter(Boolean);

export function corsHeaders(req: Request) {
  const origin = req.headers.get("origin") || "";
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Vary": "Origin",
  };
  if (!origin || allowed.includes(origin)) headers["Access-Control-Allow-Origin"] = origin || "*";
  return headers;
}

export function respond(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export function preflight(req: Request) {
  return req.method === "OPTIONS" ? new Response("ok", { headers: corsHeaders(req) }) : null;
}

export function adminClient() {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function identity(req: Request) {
  const auth = req.headers.get("authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const client = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data } = await client.auth.getUser(token);
  const user = data.user || null;
  return user && user.email_confirmed_at ? user : null;
}

export async function hmacHex(secret: string, value: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return Array.from(new Uint8Array(signature), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function activateEntitlement(db: ReturnType<typeof adminClient>, orderId: string, paymentId: string) {
  const { data: order, error } = await db.from("payment_orders").select("*").eq("provider_order_id", orderId).maybeSingle();
  if (error || !order) throw new Error("Payment order not found.");
  if (order.status === "paid") return;
  const expiry = order.plan_key === "monthly"
    ? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
    : order.plan_key === "yearly"
      ? new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString()
      : null;
  const { error: entError } = await db.from("entitlements").upsert({
    user_id: order.user_id,
    plan_key: order.plan_key,
    status: "active",
    starts_at: new Date().toISOString(),
    expires_at: expiry,
    source_order_id: orderId,
    source_payment_id: paymentId,
  }, { onConflict: "source_order_id" });
  if (entError) throw entError;
  const { error: updateError } = await db.from("payment_orders").update({
    status: "paid", provider_payment_id: paymentId, verified_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  }).eq("provider_order_id", orderId);
  if (updateError) throw updateError;
}
