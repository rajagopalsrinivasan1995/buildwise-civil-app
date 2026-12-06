import { adminClient, preflight, respond } from "../_shared/http.ts";

Deno.serve(async (req: Request) => {
  const options = preflight(req); if (options) return options;
  if (req.method !== "GET") return respond(req, { error: "GET required" }, 405);
  try {
    const { error } = await adminClient().from("plans").select("plan_key").limit(1).maybeSingle();
    if (error) throw error;
    return respond(req, { status: "ok", service: "buildwise-api" });
  } catch {
    return respond(req, { status: "unavailable" }, 503);
  }
});
