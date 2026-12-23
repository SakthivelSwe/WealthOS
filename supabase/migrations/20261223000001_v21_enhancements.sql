-- ==============================================================================
-- WealthOS V2.1 Additive Schema Enhancements
-- Strictly non-destructive. Adds:
--   1. Tombstone (`deleted_at`) & `updated_at` columns for deterministic Android <-> Web sync
--   2. Recurring Bills & Subscriptions fields (`renewal_date`, `reminder_days_before`,
--      `cancellation_notes`, `archived`, `last_amount_minor`, `price_history`)
--   3. `public.user_net_worth_valuations` (manual valuations with explicit valuation_date & optional FX rate)
--   4. `public.user_reconciliation_sessions` (bank reconciliation audit sessions)
--   5. Realtime publication for `user_monthly_plans` and new V2.1 tables
--   6. Updated `delete_my_user_data()` (preserving `profiles.user_id` fix)
-- Apply after: 20261222000001_life_events_marriage_planner.sql
-- ==============================================================================

-- 1. Recurring Bills & Subscriptions extensions + tombstones for cross-platform sync
ALTER TABLE public.user_recurring_transactions
    ADD COLUMN IF NOT EXISTS renewal_date text,
    ADD COLUMN IF NOT EXISTS reminder_days_before integer NOT NULL DEFAULT 3,
    ADD COLUMN IF NOT EXISTS cancellation_notes text,
    ADD COLUMN IF NOT EXISTS archived boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS last_amount_minor bigint,
    ADD COLUMN IF NOT EXISTS price_history jsonb NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS deleted_at bigint;

ALTER TABLE public.user_accounts ADD COLUMN IF NOT EXISTS deleted_at bigint;
ALTER TABLE public.user_categories ADD COLUMN IF NOT EXISTS updated_at bigint NOT NULL DEFAULT 0;
ALTER TABLE public.user_categories ADD COLUMN IF NOT EXISTS deleted_at bigint;
ALTER TABLE public.user_goals ADD COLUMN IF NOT EXISTS deleted_at bigint;
ALTER TABLE public.user_debts ADD COLUMN IF NOT EXISTS deleted_at bigint;
ALTER TABLE public.user_chit_funds ADD COLUMN IF NOT EXISTS deleted_at bigint;
ALTER TABLE public.user_budgets ADD COLUMN IF NOT EXISTS deleted_at bigint;
ALTER TABLE public.user_monthly_plans ADD COLUMN IF NOT EXISTS deleted_at bigint;
ALTER TABLE public.sinking_funds ADD COLUMN IF NOT EXISTS deleted_at bigint;
ALTER TABLE public.mandates ADD COLUMN IF NOT EXISTS deleted_at bigint;
ALTER TABLE public.merchant_rules ADD COLUMN IF NOT EXISTS updated_at bigint NOT NULL DEFAULT 0;
ALTER TABLE public.merchant_rules ADD COLUMN IF NOT EXISTS deleted_at bigint;

-- 2. Net Worth Manual Asset & Investment Valuations
CREATE TABLE IF NOT EXISTS public.user_net_worth_valuations (
    id              text        NOT NULL,
    user_id         uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    account_id      text,
    asset_label     text        NOT NULL,
    asset_kind      text        NOT NULL DEFAULT 'INVESTMENT'
                                CHECK (asset_kind IN ('INVESTMENT', 'FIXED_DEPOSIT', 'REAL_ESTATE', 'GOLD', 'RETIREMENT', 'LIABILITY', 'OTHER_ASSET')),
    valuation_minor bigint      NOT NULL DEFAULT 0,
    currency        text        NOT NULL DEFAULT 'INR' CHECK (char_length(currency) = 3),
    valuation_date  text        NOT NULL,
    fx_rate_bps     bigint,
    notes           text,
    created_at      bigint      NOT NULL,
    updated_at      bigint      NOT NULL,
    deleted_at      bigint,
    PRIMARY KEY (id, user_id)
);

ALTER TABLE public.user_net_worth_valuations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_net_worth_valuations_access_own" ON public.user_net_worth_valuations;
CREATE POLICY "user_net_worth_valuations_access_own"
    ON public.user_net_worth_valuations FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE INDEX IF NOT EXISTS user_nw_valuations_user_date_idx
    ON public.user_net_worth_valuations (user_id, valuation_date DESC);

-- 3. Bank Reconciliation Sessions
CREATE TABLE IF NOT EXISTS public.user_reconciliation_sessions (
    id                      text    NOT NULL,
    user_id                 uuid    NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    account_id              text    NOT NULL,
    currency                text    NOT NULL DEFAULT 'INR' CHECK (char_length(currency) = 3),
    statement_start_date    text    NOT NULL,
    statement_end_date      text    NOT NULL,
    opening_balance_minor   bigint  NOT NULL DEFAULT 0,
    statement_closing_minor bigint  NOT NULL DEFAULT 0,
    ledger_closing_minor    bigint  NOT NULL DEFAULT 0,
    status                  text    NOT NULL DEFAULT 'UNRECONCILED'
                                    CHECK (status IN ('FULLY_RECONCILED', 'PARTIALLY_RECONCILED', 'UNRECONCILED')),
    matched_count           integer NOT NULL DEFAULT 0 CHECK (matched_count >= 0),
    unmatched_count         integer NOT NULL DEFAULT 0 CHECK (unmatched_count >= 0),
    duplicate_count         integer NOT NULL DEFAULT 0 CHECK (duplicate_count >= 0),
    import_batch_id         text,
    notes                   text,
    created_at              bigint  NOT NULL,
    updated_at              bigint  NOT NULL,
    deleted_at              bigint,
    PRIMARY KEY (id, user_id)
);

ALTER TABLE public.user_reconciliation_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_reconciliation_sessions_access_own" ON public.user_reconciliation_sessions;
CREATE POLICY "user_reconciliation_sessions_access_own"
    ON public.user_reconciliation_sessions FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE INDEX IF NOT EXISTS user_recon_sessions_user_idx
    ON public.user_reconciliation_sessions (user_id, statement_end_date DESC);

-- 4. Update delete_my_user_data() cleanly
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

    DELETE FROM public.user_reconciliation_sessions WHERE user_id = v_uid;
    DELETE FROM public.user_net_worth_valuations WHERE user_id = v_uid;

    DELETE FROM public.life_event_attachments WHERE user_id = v_uid;
    DELETE FROM public.life_event_loan_offers WHERE user_id = v_uid;
    DELETE FROM public.life_event_funding_scenarios WHERE user_id = v_uid;
    DELETE FROM public.life_event_savings_allocations WHERE user_id = v_uid;
    DELETE FROM public.life_event_contributions WHERE user_id = v_uid;
    DELETE FROM public.life_event_payments WHERE user_id = v_uid;
    DELETE FROM public.life_event_expenses WHERE user_id = v_uid;
    DELETE FROM public.life_event_vendors WHERE user_id = v_uid;
    DELETE FROM public.life_event_category_budgets WHERE user_id = v_uid;
    DELETE FROM public.life_event_categories WHERE user_id = v_uid;
    DELETE FROM public.life_event_dates WHERE user_id = v_uid;
    DELETE FROM public.life_events WHERE user_id = v_uid;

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

-- 5. Realtime publication parity
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.user_monthly_plans; EXCEPTION WHEN duplicate_object THEN NULL; WHEN undefined_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.user_net_worth_valuations; EXCEPTION WHEN duplicate_object THEN NULL; WHEN undefined_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.user_reconciliation_sessions; EXCEPTION WHEN duplicate_object THEN NULL; WHEN undefined_object THEN NULL; END $$;
