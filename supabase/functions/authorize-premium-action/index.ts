import { adminClient, identity, preflight, respond } from "../_shared/http.ts";

const allowedActions = new Set(["pdf_export", "excel_export"]);

Deno.serve(async (req: Request) => {
  const options = preflight(req); if (options) return options;
  if (req.method !== "POST") return respond(req, { error: "POST required" }, 405);
  try {
    const user = await identity(req);
    if (!user) return respond(req, { error: "Sign in required" }, 401);
    const { action } = await req.json();
    if (!allowedActions.has(action)) return respond(req, { error: "Unsupported premium action" }, 400);
    const db = adminClient();
    const { data, error } = await db.from("entitlements").select("id,expires_at")
      .eq("user_id", user.id).eq("status", "active").neq("plan_key", "free")
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (error) throw error;
    const allowed = !!data && (!data.expires_at || new Date(data.expires_at) > new Date());
    return respond(req, { allowed, action });
  } catch (error) {
    console.error("authorize-premium-action failed", error instanceof Error ? error.message : "unknown error");
    return respond(req, { error: "Unable to verify entitlement" }, 500);
  }
});
