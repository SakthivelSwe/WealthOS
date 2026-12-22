// Hardened safety rails for AI & account Edge Functions. No secrets are ever logged or returned.
import { createClient } from "npm:@supabase/supabase-js@2";

export const MAX_BODY_BYTES = 32 * 1024;

const DEFAULT_ALLOWED_ORIGINS = [
  "https://wealthos-dw9.pages.dev",
  "http://localhost:5173",
  "http://localhost:5179",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:5179",
];

function resolveCorsOrigin(req?: Request): string {
  const configured = Deno.env.get("ALLOWED_ORIGINS")?.split(",").map((s) => s.trim()).filter(Boolean);
  const allowed = configured && configured.length > 0 ? configured : DEFAULT_ALLOWED_ORIGINS;
  const reqOrigin = req?.headers.get("origin")?.trim();
  if (reqOrigin) {
    if (allowed.includes(reqOrigin)) return reqOrigin;
    if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(reqOrigin)) return reqOrigin;
  }
  return allowed[0];
}

export function buildCorsHeaders(req?: Request, methods = "POST, OPTIONS"): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": resolveCorsOrigin(req),
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": methods,
    "Vary": "Origin",
  };
}

export const CORS_HEADERS = buildCorsHeaders();

export function corsPreflight(req?: Request, methods = "POST, OPTIONS"): Response {
  return new Response(null, { status: 204, headers: buildCorsHeaders(req, methods) });
}

export function json(status: number, body: unknown, req?: Request, methods = "POST, OPTIONS"): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...buildCorsHeaders(req, methods),
    },
  });
}

/** Generic, safe error body. Never include exception text, stack traces or upstream payloads. */
export function errorResponse(status: number, code: string, requestId: string, req?: Request): Response {
  return json(status, { requestId, error: code }, req);
}

export async function readLimitedJson(req: Request): Promise<Record<string, unknown>> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) throw new HttpError(413, "payload_too_large");
  const reader = req.body?.getReader();
  if (!reader) throw new HttpError(400, "empty_body");
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) throw new HttpError(413, "payload_too_large");
    chunks.push(value);
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(merged));
  } catch {
    throw new HttpError(400, "invalid_json");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new HttpError(400, "invalid_request");
  }
  return parsed as Record<string, unknown>;
}

export class HttpError extends Error {
  constructor(public status: number, public code: string) {
    super(code);
  }
}

/** Validates the caller's Supabase JWT with the auth server and returns the user id. */
export async function requireUser(req: Request): Promise<string> {
  const header = req.headers.get("authorization") ?? "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  const token = match ? match[1].trim() : "";
  if (!token) throw new HttpError(401, "unauthorized");
  const client = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, "unauthorized");
  return data.user.id;
}

// Per-isolate minute limiter with stale entry pruning. Daily Postgres quota is authoritative.
const perMinute = new Map<string, { windowStart: number; count: number }>();
const PER_MINUTE_LIMIT = 10;

export function checkMinuteLimit(userId: string, now = Date.now()): void {
  if (perMinute.size > 500) {
    for (const [uid, entry] of perMinute) {
      if (now - entry.windowStart >= 60_000) perMinute.delete(uid);
    }
  }
  const entry = perMinute.get(userId);
  if (!entry || now - entry.windowStart >= 60_000) {
    perMinute.set(userId, { windowStart: now, count: 1 });
    return;
  }
  entry.count += 1;
  if (entry.count > PER_MINUTE_LIMIT) throw new HttpError(429, "rate_limited");
}

/** Atomically consumes one unit of the user's daily AI quota (service role only). */
export async function consumeDailyQuota(userId: string): Promise<void> {
  const parsed = Number(Deno.env.get("AI_DAILY_LIMIT") ?? "50");
  const limit = Number.isInteger(parsed) && parsed >= 1 && parsed <= 10000 ? parsed : 50;
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await admin.rpc("consume_ai_quota", { p_user: userId, p_limit: limit });
  if (error) throw new HttpError(503, "quota_unavailable");
  if (data !== true) throw new HttpError(429, "daily_limit_reached");
}
