// Liveness probe. Reports availability without exposing internal schema/model details publicly.
import { corsPreflight, errorResponse, json } from "../_shared/guard.ts";

Deno.serve((req: Request): Response => {
  if (req.method === "OPTIONS") return corsPreflight(req, "GET, OPTIONS");
  const requestId = crypto.randomUUID();
  if (req.method !== "GET") return errorResponse(405, "method_not_allowed", requestId, req);
  return json(200, {
    status: "ok",
    timestamp: new Date().toISOString(),
  }, req, "GET, OPTIONS");
});
