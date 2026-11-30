// Liveness probe conforming to Spec §9.3.
// Reports schema version and function versions without exposing any user data.
import { corsPreflight, json } from "../_shared/guard.ts";

Deno.serve((req: Request): Response => {
  if (req.method === "OPTIONS") return corsPreflight();
  return json(200, {
    status: "ok",
    schema_version: "20261024000000_wealthos_v2",
    functions_version: "3.0.0",
    model_runtime: "gemini-2.5-flash",
    timestamp: new Date().toISOString(),
  });
});
