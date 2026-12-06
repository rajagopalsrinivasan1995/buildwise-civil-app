import { adminClient, identity, preflight, respond } from "../_shared/http.ts";

const allowedCalculators = new Set(["steel", "concrete", "brick", "plaster", "paint", "cost"]);
const configuredLimit = Number(Deno.env.get("FREE_DAILY_LIMIT") || 10);
const dailyLimit = Number.isFinite(configuredLimit) ? Math.max(1, Math.min(1000, configuredLimit)) : 10;

Deno.serve(async (req: Request) => {
  const options = preflight(req); if (options) return options;
  if (req.method !== "POST") return respond(req, { error: "POST required" }, 405);
  try {
    const body = await req.json();
    if (!allowedCalculators.has(body.calculator)) return respond(req, { error: "Unsupported calculator" }, 400);
    const user = await identity(req);
    const db = adminClient();
    let sessionHash: string | null = null;
    if (!user) {
      const ip = req.headers.get("cf-connecting-ip") || (req.headers.get("x-forwarded-for") || "unknown").split(",")[0].trim();
      const salt = Deno.env.get("USAGE_HASH_SECRET");
      if (!salt) return respond(req, { error: "Usage identity not configured" }, 503);
      const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${salt}:${ip}`));
      sessionHash = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
    }
    const { data: entitlement } = user
      ? await db.from("entitlements").select("id,expires_at").eq("user_id", user.id).eq("status", "active").neq("plan_key","free").order("created_at", { ascending: false }).limit(1).maybeSingle()
      : { data: null };
    if (entitlement && (!entitlement.expires_at || new Date(entitlement.expires_at) > new Date())) {
      return respond(req, { allowed: true, premium: true });
    }
    const { data, error } = await db.rpc("consume_calculation", {
      p_user_id: user?.id || null, p_session_hash: sessionHash, p_action: body.calculator, p_daily_limit: dailyLimit,
    }).single();
    if (error) throw error;
    return respond(req, { allowed: data.allowed, used: data.used, limit: dailyLimit, reset_at: data.reset_at });
  } catch (error) {
    console.error("record-usage failed", error instanceof Error ? error.message : "unknown error");
    return respond(req, { error: "Unable to verify calculation quota" }, 500);
  }
});
