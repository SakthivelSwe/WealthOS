-- WealthOS Security & Financial Integrity Hardening Migration
-- Fixes:
--   1. Cross-tenant RLS/IDOR bypass in 4 SECURITY DEFINER RPCs
--   2. Double-entry balance & non-null leg invariant in replace_journal_entries
--   3. Soft-deleted transaction exclusion & overflow safety in get_account_balance_totals
--   4. Exact calendar month end date & overflow safety in get_safe_to_spend
--   5. NULL/negative p_limit quota bypass in consume_ai_quota
--   6. Storage MIME restriction, missing profiles UPDATE policy, and flyway_schema_history RLS
--   7. Atomic delete_my_user_data() RPC for account teardown
-- Apply after: 20261209000001_schema_parity_fixes.sql

-- ============================================================
-- 0. Schema Parity & Realtime Completions
-- ============================================================

ALTER TABLE public.user_recurring_transactions
    ADD COLUMN IF NOT EXISTS auto_post boolean NOT NULL DEFAULT false;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.user_categories;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

-- ============================================================
-- 1. Harden SECURITY DEFINER Ledger & Planning RPCs
-- ============================================================

CREATE OR REPLACE FUNCTION public.replace_journal_entries(
    p_user_id uuid,
    p_txn_id  text,
    p_entries jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid uuid := (SELECT auth.uid());
    v_sum numeric;
    v_has_null_leg boolean;
BEGIN
    IF v_uid IS NULL OR p_user_id IS DISTINCT FROM v_uid THEN
        RAISE EXCEPTION 'forbidden: caller does not match p_user_id' USING ERRCODE = '42501';
    END IF;

    IF p_txn_id IS NULL OR length(trim(p_txn_id)) = 0 THEN
        RAISE EXCEPTION 'invalid p_txn_id' USING ERRCODE = '22023';
    END IF;

    IF p_entries IS NULL OR jsonb_typeof(p_entries) <> 'array' THEN
        RAISE EXCEPTION 'p_entries must be a JSON array' USING ERRCODE = '22023';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.user_transactions t
        WHERE t.user_id = p_user_id
          AND t.id = p_txn_id
          AND t.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'transaction not found or deleted' USING ERRCODE = '22023';
    END IF;

    IF jsonb_array_length(p_entries) > 0 THEN
        SELECT
            COALESCE(SUM((e->>'amount_minor')::numeric), 0),
            bool_or(NULLIF(e->>'account_id', '') IS NULL AND NULLIF(e->>'category_id', '') IS NULL)
        INTO v_sum, v_has_null_leg
        FROM jsonb_array_elements(p_entries) AS e;

        IF v_has_null_leg THEN
            RAISE EXCEPTION 'each journal entry must target an account_id or category_id' USING ERRCODE = '22023';
        END IF;

        IF v_sum <> 0 THEN
            RAISE EXCEPTION 'journal entries must balance to zero (sum=%)', v_sum USING ERRCODE = '22023';
        END IF;
    END IF;

    DELETE FROM public.user_journal_entries
    WHERE user_id = p_user_id
      AND txn_id  = p_txn_id;

    IF jsonb_array_length(p_entries) > 0 THEN
        INSERT INTO public.user_journal_entries (user_id, txn_id, account_id, category_id, amount_minor)
        SELECT
            p_user_id,
            p_txn_id,
            NULLIF(entry->>'account_id',  '')::text,
            NULLIF(entry->>'category_id', '')::text,
            (entry->>'amount_minor')::bigint
        FROM jsonb_array_elements(p_entries) AS entry;
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.replace_journal_entries(uuid, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.replace_journal_entries(uuid, text, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_account_balance_totals(p_user_id uuid)
RETURNS TABLE(
    account_id        text,
    opening_balance   bigint,
    journal_delta     bigint,
    current_balance   bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid uuid := (SELECT auth.uid());
BEGIN
    IF v_uid IS NULL OR p_user_id IS DISTINCT FROM v_uid THEN
        RAISE EXCEPTION 'forbidden: caller does not match p_user_id' USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT
        a.id AS account_id,
        a.opening_balance_minor AS opening_balance,
        COALESCE(SUM(CASE WHEN t.id IS NOT NULL THEN je.amount_minor::numeric ELSE 0 END), 0)::bigint AS journal_delta,
        (a.opening_balance_minor::numeric + COALESCE(SUM(CASE WHEN t.id IS NOT NULL THEN je.amount_minor::numeric ELSE 0 END), 0))::bigint AS current_balance
    FROM public.user_accounts a
    LEFT JOIN public.user_journal_entries je
           ON je.user_id    = a.user_id
          AND je.account_id = a.id
    LEFT JOIN public.user_transactions t
           ON t.user_id     = je.user_id
          AND t.id          = je.txn_id
          AND t.deleted_at  IS NULL
    WHERE a.user_id = p_user_id
    GROUP BY a.id, a.opening_balance_minor;
END;
$$;

REVOKE ALL ON FUNCTION public.get_account_balance_totals(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_account_balance_totals(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_period_totals(
    p_user_id   uuid,
    p_from_date text,
    p_to_date   text
)
RETURNS TABLE(
    txn_type    text,
    total_minor bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid uuid := (SELECT auth.uid());
BEGIN
    IF v_uid IS NULL OR p_user_id IS DISTINCT FROM v_uid THEN
        RAISE EXCEPTION 'forbidden: caller does not match p_user_id' USING ERRCODE = '42501';
    END IF;

    IF p_from_date IS NULL OR p_to_date IS NULL
       OR p_from_date !~ '^\d{4}-\d{2}-\d{2}$'
       OR p_to_date !~ '^\d{4}-\d{2}-\d{2}$' THEN
        RAISE EXCEPTION 'from_date and to_date must be YYYY-MM-DD' USING ERRCODE = '22023';
    END IF;

    RETURN QUERY
    SELECT
        t.type::text AS txn_type,
        COALESCE(SUM(t.amount_minor::numeric), 0)::bigint AS total_minor
    FROM public.user_transactions t
    WHERE t.user_id     = p_user_id
      AND t.deleted_at  IS NULL
      AND t.local_date >= p_from_date
      AND t.local_date <= p_to_date
    GROUP BY t.type;
END;
$$;

REVOKE ALL ON FUNCTION public.get_period_totals(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_period_totals(uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_safe_to_spend(
    p_user_id   uuid,
    p_month     text
)
RETURNS TABLE(
    confirmed_income_minor      bigint,
    actual_expense_minor        bigint,
    committed_obligations_minor bigint,
    buffer_minor                bigint,
    safe_to_spend_minor         bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid uuid := (SELECT auth.uid());
    v_from text;
    v_to text;
BEGIN
    IF v_uid IS NULL OR p_user_id IS DISTINCT FROM v_uid THEN
        RAISE EXCEPTION 'forbidden: caller does not match p_user_id' USING ERRCODE = '42501';
    END IF;

    IF p_month IS NULL OR p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN
        RAISE EXCEPTION 'p_month must be YYYY-MM' USING ERRCODE = '22023';
    END IF;

    v_from := p_month || '-01';
    v_to := to_char(
        (date_trunc('month', to_date(v_from, 'YYYY-MM-DD')) + interval '1 month - 1 day')::date,
        'YYYY-MM-DD'
    );

    RETURN QUERY
    WITH plan AS (
        SELECT
            ump.confirmed_income_minor,
            (ump.committed_bills_minor::numeric
             + ump.committed_debt_payments_minor::numeric
             + ump.committed_savings_minor::numeric) AS total_committed,
            ump.buffer_pct
        FROM public.user_monthly_plans ump
        WHERE ump.user_id = p_user_id
          AND ump.month   = p_month
        LIMIT 1
    ),
    expenses AS (
        SELECT COALESCE(SUM(t.amount_minor::numeric), 0) AS total_expense
        FROM public.user_transactions t
        WHERE t.user_id     = p_user_id
          AND t.type        = 'EXPENSE'
          AND t.deleted_at  IS NULL
          AND t.local_date  >= v_from
          AND t.local_date  <= v_to
    ),
    calc AS (
        SELECT
            COALESCE(plan.confirmed_income_minor, 0)::numeric AS inc,
            expenses.total_expense::numeric AS exp,
            COALESCE(plan.total_committed, 0)::numeric AS comm,
            COALESCE(ROUND((plan.confirmed_income_minor::numeric * plan.buffer_pct::numeric) / 100.0), 0) AS buf
        FROM expenses
        LEFT JOIN plan ON true
    )
    SELECT
        calc.inc::bigint AS confirmed_income_minor,
        calc.exp::bigint AS actual_expense_minor,
        calc.comm::bigint AS committed_obligations_minor,
        calc.buf::bigint AS buffer_minor,
        GREATEST(0::numeric, calc.inc - calc.exp - calc.comm - calc.buf)::bigint AS safe_to_spend_minor
    FROM calc;
END;
$$;

REVOKE ALL ON FUNCTION public.get_safe_to_spend(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_safe_to_spend(uuid, text) TO authenticated;

-- ============================================================
-- 2. Harden consume_ai_quota against NULL / negative p_limit
-- ============================================================

CREATE OR REPLACE FUNCTION public.consume_ai_quota(p_user uuid, p_limit integer)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    new_count integer;
    v_day date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
    IF p_user IS NULL OR p_limit IS NULL OR p_limit < 0 THEN
        RETURN false;
    END IF;

    INSERT INTO public.ai_usage (user_id, day, request_count)
    VALUES (p_user, v_day, 1)
    ON CONFLICT (user_id, day)
    DO UPDATE SET request_count = public.ai_usage.request_count + 1
    RETURNING request_count INTO new_count;

    IF new_count > p_limit THEN
        UPDATE public.ai_usage
        SET request_count = p_limit
        WHERE user_id = p_user AND day = v_day;
        RETURN false;
    END IF;
    RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_ai_quota(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_ai_quota(uuid, integer) TO service_role;

-- ============================================================
-- 3. Storage Bucket MIME Restriction & RLS Policy Gaps
-- ============================================================

UPDATE storage.buckets
SET public = false,
    file_size_limit = 52428800,
    allowed_mime_types = ARRAY['application/octet-stream']
WHERE id = 'backups';

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own"
    ON public.profiles FOR UPDATE TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users see own monthly plans" ON public.user_monthly_plans;
CREATE POLICY "Users see own monthly plans"
    ON public.user_monthly_plans FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'user_monthly_plans_pct_bounds'
    ) THEN
        ALTER TABLE public.user_monthly_plans
            ADD CONSTRAINT user_monthly_plans_pct_bounds
            CHECK (
                needs_pct >= 0 AND wants_pct >= 0 AND savings_pct >= 0
                AND (needs_pct + wants_pct + savings_pct) <= 100
                AND buffer_pct >= 0 AND buffer_pct <= 100
                AND confirmed_income_minor >= 0 AND estimated_income_minor >= 0
                AND committed_bills_minor >= 0 AND committed_debt_payments_minor >= 0
                AND committed_savings_minor >= 0
            ) NOT VALID;
    END IF;
END $$;

-- Lock down flyway_schema_history if present in public
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = 'flyway_schema_history'
    ) THEN
        EXECUTE 'ALTER TABLE public.flyway_schema_history ENABLE ROW LEVEL SECURITY';
    END IF;
END $$;

-- ============================================================
-- 4. Atomic Server-Side User Data Cleanup Helper RPC
-- ============================================================

CREATE OR REPLACE FUNCTION public.delete_my_user_data()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid uuid := (SELECT auth.uid());
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'unauthorized' USING ERRCODE = '42501';
    END IF;

    DELETE FROM public.mandates WHERE user_id = v_uid;
    DELETE FROM public.merchant_rules WHERE user_id = v_uid;
    DELETE FROM public.sinking_funds WHERE user_id = v_uid;
    DELETE FROM public.salary_cycles WHERE user_id = v_uid;
    DELETE FROM public.user_financial_profiles WHERE user_id = v_uid;
    DELETE FROM public.user_monthly_plans WHERE user_id = v_uid;
    DELETE FROM public.user_notifications WHERE user_id = v_uid;
    DELETE FROM public.user_journal_entries WHERE user_id = v_uid;
    DELETE FROM public.user_transactions WHERE user_id = v_uid;
    DELETE FROM public.user_budgets WHERE user_id = v_uid;
    DELETE FROM public.user_recurring_transactions WHERE user_id = v_uid;
    DELETE FROM public.user_chit_funds WHERE user_id = v_uid;
    DELETE FROM public.user_debts WHERE user_id = v_uid;
    DELETE FROM public.user_goals WHERE user_id = v_uid;
    DELETE FROM public.user_accounts WHERE user_id = v_uid;
    DELETE FROM public.user_categories WHERE user_id = v_uid;
    DELETE FROM public.user_settings WHERE user_id = v_uid;
    DELETE FROM public.backup_objects WHERE user_id = v_uid;
    DELETE FROM public.sync_metadata WHERE user_id = v_uid;
    DELETE FROM public.ai_usage WHERE user_id = v_uid;
    DELETE FROM public.profiles WHERE user_id = v_uid;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_my_user_data() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_my_user_data() TO authenticated;
