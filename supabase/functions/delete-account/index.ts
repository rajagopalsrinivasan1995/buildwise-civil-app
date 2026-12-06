import { adminClient, identity, preflight, respond } from "../_shared/http.ts";

Deno.serve(async (req: Request) => {
  const options = preflight(req); if (options) return options;
  if (req.method !== "POST") return respond(req, { error: "POST required" }, 405);
  try {
    const user = await identity(req);
    if (!user) return respond(req, { error: "Sign in required" }, 401);
    const { confirmation } = await req.json();
    if (confirmation !== "DELETE") return respond(req, { error: "Explicit DELETE confirmation required" }, 400);
    const { error } = await adminClient().auth.admin.deleteUser(user.id);
    if (error) throw error;
    return respond(req, { deleted: true });
  } catch (error) {
    console.error("delete-account failed", error instanceof Error ? error.message : "unknown error");
    return respond(req, { error: "Account deletion failed" }, 500);
  }
});
