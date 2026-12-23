import { createClient } from "npm:@supabase/supabase-js@2";
import {
  checkMinuteLimit,
  corsPreflight,
  errorResponse,
  HttpError,
  json,
  requireUser,
} from "../_shared/guard.ts";

const USER_TABLES = [
  "user_reconciliation_sessions",
  "user_net_worth_valuations",
  "life_event_attachments",
  "life_event_loan_offers",
  "life_event_funding_scenarios",
  "life_event_savings_allocations",
  "life_event_contributions",
  "life_event_payments",
  "life_event_expenses",
  "life_event_vendors",
  "life_event_category_budgets",
  "life_event_categories",
  "life_event_dates",
  "life_events",
  "mandates",
  "merchant_rules",
  "sinking_funds",
  "salary_cycles",
  "user_financial_profiles",
  "user_monthly_plans",
  "user_notifications",
  "user_journal_entries",
  "user_transactions",
  "user_budgets",
  "user_recurring_transactions",
  "user_chit_funds",
  "user_debts",
  "user_goals",
  "user_accounts",
  "user_categories",
  "user_settings",
  "backup_objects",
  "sync_metadata",
  "ai_usage",
];

async function listAllUserBucketPaths(
  admin: ReturnType<typeof createClient>,
  bucket: string,
  prefix: string,
): Promise<string[]> {
  const paths: string[] = [];
  let offset = 0;
  const pageSize = 100;

  while (true) {
    const { data, error } = await admin.storage.from(bucket).list(prefix, {
      limit: pageSize,
      offset,
    });
    if (error) {
      if (error.message?.toLowerCase().includes("not found")) break;
      throw new HttpError(502, "storage_cleanup_failed");
    }
    if (!data || data.length === 0) break;

    for (const item of data) {
      const fullPath = `${prefix}/${item.name}`;
      if (item.id === null) {
        const nested = await listAllUserBucketPaths(admin, bucket, fullPath);
        paths.push(...nested);
      } else {
        paths.push(fullPath);
      }
    }

    if (data.length < pageSize) break;
    offset += pageSize;
  }

  return paths;
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return corsPreflight(req);
  const requestId = crypto.randomUUID();
  if (req.method !== "POST") return errorResponse(405, "method_not_allowed", requestId, req);

  try {
    const userId = await requireUser(req);
    checkMinuteLimit(userId);

    const body = await req.json().catch(() => ({}));
    if (body?.confirm !== "DELETE_MY_ACCOUNT") {
      return errorResponse(400, "confirmation_required", requestId, req);
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );

    // 1. Delete all storage objects under <userId>/ recursively in backups & event-attachments
    for (const bucket of ["backups", "event-attachments"]) {
      const storagePaths = await listAllUserBucketPaths(admin, bucket, userId);
      for (let i = 0; i < storagePaths.length; i += 100) {
        const batch = storagePaths.slice(i, i + 100);
        const { error: rmErr } = await admin.storage.from(bucket).remove(batch);
        if (rmErr) throw new HttpError(502, "storage_cleanup_failed");
      }
    }

    // 2. Atomically delete all user-owned database rows using caller's JWT RPC when present
    const authHeader = req.headers.get("authorization") ?? "";
    const callerClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false, autoRefreshToken: false } },
    );
    const { error: rpcErr } = await callerClient.rpc("delete_my_user_data");
    if (rpcErr) {
      for (const table of USER_TABLES) {
        const { error } = await admin.from(table).delete().eq("user_id", userId);
        if (error && !error.message?.toLowerCase().includes("does not exist")) {
          throw new HttpError(500, "data_cleanup_failed");
        }
      }
      const { error: profErr } = await admin.from("profiles").delete().eq("user_id", userId);
      if (profErr && !profErr.message?.toLowerCase().includes("does not exist")) {
        throw new HttpError(500, "profile_cleanup_failed");
      }
    }

    // 3. Delete Auth identity permanently so the deleted account cannot sign in again
    const { error: authDelErr } = await admin.auth.admin.deleteUser(userId);
    if (authDelErr) throw new HttpError(502, "auth_deletion_failed");

    return json(200, { requestId, deleted: true }, req);
  } catch (e) {
    if (e instanceof HttpError) return errorResponse(e.status, e.code, requestId, req);
    return errorResponse(500, "internal_error", requestId, req);
  }
});
