import { preflight, respond } from "../_shared/http.ts";

Deno.serve(async (req: Request) => {
  const options = preflight(req); if (options) return options;
  if (req.method !== "POST") return respond(req, { error: "POST required" }, 405);
  return respond(req, { error: "Subscription checkout is disabled until the new plans are configured." }, 410);
});
