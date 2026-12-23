-- ==============================================================================
-- WealthOS Life Events & Marriage Financial Planner Migration
-- Strictly additive migration. Preserves all existing tables and user records.
-- Enforces RLS on every user-owned table and private attachment storage.
-- Apply after: 20261210000001_security_integrity_hardening.sql
-- ==============================================================================

-- 1. LIFE EVENTS
CREATE TABLE IF NOT EXISTS public.life_events (
    id                                      text        NOT NULL,
    user_id                                 uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    event_type                              text        NOT NULL CHECK (event_type IN ('MARRIAGE', 'HOME_PURCHASE', 'VEHICLE_PURCHASE', 'EDUCATION', 'EMERGENCY_FUND', 'FAMILY_FUNCTION', 'TRAVEL', 'OTHER')),
    name                                    text        NOT NULL,
    primary_date                            text,
    city                                    text,
    venue                                   text,
    currency                                text        NOT NULL DEFAULT 'INR',
    estimated_budget_minor                  bigint      NOT NULL DEFAULT 0 CHECK (estimated_budget_minor >= 0),
    personal_savings_minor                  bigint      NOT NULL DEFAULT 0 CHECK (personal_savings_minor >= 0),
    monthly_saving_capacity_minor           bigint      NOT NULL DEFAULT 0 CHECK (monthly_saving_capacity_minor >= 0),
    family_contribution_expectation_minor   bigint      NOT NULL DEFAULT 0 CHECK (family_contribution_expectation_minor >= 0),
    additional_funding_req_minor            bigint      NOT NULL DEFAULT 0 CHECK (additional_funding_req_minor >= 0),
    notes                                   text,
    status                                  text        NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ARCHIVED', 'COMPLETED')),
    linked_account_id                       text,
    linked_goal_id                          text,
    created_at                              bigint      NOT NULL,
    updated_at                              bigint      NOT NULL,
    deleted_at                              bigint,
    PRIMARY KEY (id, user_id)
);

ALTER TABLE public.life_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "life_events_access_own" ON public.life_events;
CREATE POLICY "life_events_access_own"
    ON public.life_events FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE INDEX IF NOT EXISTS life_events_user_status_idx
    ON public.life_events (user_id, status, primary_date);

-- 2. LIFE EVENT MILESTONE DATES (Engagement, Wedding, Reception, Custom)
CREATE TABLE IF NOT EXISTS public.life_event_dates (
    id          text    NOT NULL,
    user_id     uuid    NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    event_id    text    NOT NULL,
    label       text    NOT NULL,
    event_date  text    NOT NULL,
    notes       text,
    sort_order  integer NOT NULL DEFAULT 0,
    created_at  bigint  NOT NULL,
    updated_at  bigint  NOT NULL,
    deleted_at  bigint,
    PRIMARY KEY (id, user_id)
);

ALTER TABLE public.life_event_dates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "life_event_dates_access_own" ON public.life_event_dates;
CREATE POLICY "life_event_dates_access_own"
    ON public.life_event_dates FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE INDEX IF NOT EXISTS life_event_dates_event_idx
    ON public.life_event_dates (user_id, event_id, event_date);

-- 3. LIFE EVENT CATEGORIES (Reusable per user, never duplicated across events)
CREATE TABLE IF NOT EXISTS public.life_event_categories (
    id          text    NOT NULL,
    user_id     uuid    NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    group_code  text    NOT NULL CHECK (group_code IN ('VENUE', 'FOOD', 'CLOTHING', 'PHOTOGRAPHY', 'DECORATION', 'TRAVEL', 'CEREMONY', 'OTHER')),
    name        text    NOT NULL,
    is_custom   boolean NOT NULL DEFAULT false,
    sort_order  integer NOT NULL DEFAULT 0,
    archived    boolean NOT NULL DEFAULT false,
    created_at  bigint  NOT NULL,
    updated_at  bigint  NOT NULL,
    PRIMARY KEY (id, user_id)
);

ALTER TABLE public.life_event_categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "life_event_categories_access_own" ON public.life_event_categories;
CREATE POLICY "life_event_categories_access_own"
    ON public.life_event_categories FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE UNIQUE INDEX IF NOT EXISTS life_event_categories_unique_name
    ON public.life_event_categories (user_id, group_code, lower(trim(name)));

-- 4. LIFE EVENT CATEGORY BUDGETS
CREATE TABLE IF NOT EXISTS public.life_event_category_budgets (
    id              text    NOT NULL,
    user_id         uuid    NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    event_id        text    NOT NULL,
    category_id     text    NOT NULL,
    allocated_minor bigint  NOT NULL DEFAULT 0 CHECK (allocated_minor >= 0),
    notes           text,
    created_at      bigint  NOT NULL,
    updated_at      bigint  NOT NULL,
    PRIMARY KEY (id, user_id),
    UNIQUE (user_id, event_id, category_id)
);

ALTER TABLE public.life_event_category_budgets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "life_event_category_budgets_access_own" ON public.life_event_category_budgets;
CREATE POLICY "life_event_category_budgets_access_own"
    ON public.life_event_category_budgets FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE INDEX IF NOT EXISTS life_event_cat_budgets_event_idx
    ON public.life_event_category_budgets (user_id, event_id);

-- 5. LIFE EVENT VENDORS
CREATE TABLE IF NOT EXISTS public.life_event_vendors (
    id              text    NOT NULL,
    user_id         uuid    NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    event_id        text    NOT NULL,
    name            text    NOT NULL,
    category_id     text,
    contact_number  text,
    location        text,
    quoted_minor    bigint  NOT NULL DEFAULT 0 CHECK (quoted_minor >= 0),
    agreed_minor    bigint  NOT NULL DEFAULT 0 CHECK (agreed_minor >= 0),
    due_date        text,
    agreement_notes text,
    rating          integer CHECK (rating IS NULL OR rating BETWEEN 1 AND 5),
    created_at      bigint  NOT NULL,
    updated_at      bigint  NOT NULL,
    deleted_at      bigint,
    PRIMARY KEY (id, user_id)
);

ALTER TABLE public.life_event_vendors ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "life_event_vendors_access_own" ON public.life_event_vendors;
CREATE POLICY "life_event_vendors_access_own"
    ON public.life_event_vendors FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE INDEX IF NOT EXISTS life_event_vendors_event_idx
    ON public.life_event_vendors (user_id, event_id);

-- 6. LIFE EVENT EXPENSES
CREATE TABLE IF NOT EXISTS public.life_event_expenses (
    id                  text    NOT NULL,
    user_id             uuid    NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    event_id            text    NOT NULL,
    category_id         text    NOT NULL,
    vendor_id           text,
    title               text    NOT NULL,
    estimated_minor     bigint  NOT NULL DEFAULT 0 CHECK (estimated_minor >= 0),
    agreed_minor        bigint  NOT NULL DEFAULT 0 CHECK (agreed_minor >= 0),
    status              text    NOT NULL DEFAULT 'PLANNED' CHECK (status IN ('PLANNED', 'QUOTED', 'ADVANCE_PAID', 'PARTIALLY_PAID', 'FULLY_PAID', 'CANCELLED', 'REFUNDED')),
    expense_date        text,
    due_date            text,
    payment_method      text,
    payment_account_id  text,
    invoice_number      text,
    notes               text,
    is_actual           boolean NOT NULL DEFAULT false,
    created_at          bigint  NOT NULL,
    updated_at          bigint  NOT NULL,
    deleted_at          bigint,
    PRIMARY KEY (id, user_id)
);

ALTER TABLE public.life_event_expenses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "life_event_expenses_access_own" ON public.life_event_expenses;
CREATE POLICY "life_event_expenses_access_own"
    ON public.life_event_expenses FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE INDEX IF NOT EXISTS life_event_expenses_event_idx
    ON public.life_event_expenses (user_id, event_id, due_date);

-- 7. LIFE EVENT PAYMENTS (Payment history + ledger txn_id linkage)
CREATE TABLE IF NOT EXISTS public.life_event_payments (
    id              text    NOT NULL,
    user_id         uuid    NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    event_id        text    NOT NULL,
    expense_id      text    NOT NULL,
    txn_id          text,
    payment_kind    text    NOT NULL CHECK (payment_kind IN ('ADVANCE', 'INSTALLMENT', 'FINAL', 'REFUND')),
    amount_minor    bigint  NOT NULL CHECK (amount_minor > 0),
    payment_date    text    NOT NULL,
    payment_method  text,
    account_id      text,
    reference_note  text,
    created_at      bigint  NOT NULL,
    updated_at      bigint  NOT NULL,
    deleted_at      bigint,
    PRIMARY KEY (id, user_id)
);

ALTER TABLE public.life_event_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "life_event_payments_access_own" ON public.life_event_payments;
CREATE POLICY "life_event_payments_access_own"
    ON public.life_event_payments FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE INDEX IF NOT EXISTS life_event_payments_expense_idx
    ON public.life_event_payments (user_id, event_id, expense_id);

-- 8. LIFE EVENT CONTRIBUTIONS (Family & other contributors)
CREATE TABLE IF NOT EXISTS public.life_event_contributions (
    id                  text    NOT NULL,
    user_id             uuid    NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    event_id            text    NOT NULL,
    contributor_name    text    NOT NULL,
    relationship_label  text,
    expected_minor      bigint  NOT NULL DEFAULT 0 CHECK (expected_minor >= 0),
    received_minor      bigint  NOT NULL DEFAULT 0 CHECK (received_minor >= 0),
    contribution_date   text,
    method              text,
    account_id          text,
    txn_id              text,
    status              text    NOT NULL DEFAULT 'EXPECTED' CHECK (status IN ('EXPECTED', 'PARTIAL', 'RECEIVED', 'WAIVED')),
    notes               text,
    created_at          bigint  NOT NULL,
    updated_at          bigint  NOT NULL,
    deleted_at          bigint,
    PRIMARY KEY (id, user_id)
);

ALTER TABLE public.life_event_contributions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "life_event_contributions_access_own" ON public.life_event_contributions;
CREATE POLICY "life_event_contributions_access_own"
    ON public.life_event_contributions FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE INDEX IF NOT EXISTS life_event_contributions_event_idx
    ON public.life_event_contributions (user_id, event_id);

-- 9. LIFE EVENT MONTHLY SAVINGS ALLOCATIONS (Internal transfers to savings/goal)
CREATE TABLE IF NOT EXISTS public.life_event_savings_allocations (
    id                  text    NOT NULL,
    user_id             uuid    NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    event_id            text    NOT NULL,
    month               text    NOT NULL,
    planned_minor       bigint  NOT NULL DEFAULT 0 CHECK (planned_minor >= 0),
    actual_saved_minor  bigint  NOT NULL DEFAULT 0 CHECK (actual_saved_minor >= 0),
    from_account_id     text,
    to_account_id       text,
    goal_id             text,
    txn_id              text,
    allocation_date     text,
    notes               text,
    created_at          bigint  NOT NULL,
    updated_at          bigint  NOT NULL,
    deleted_at          bigint,
    PRIMARY KEY (id, user_id)
);

ALTER TABLE public.life_event_savings_allocations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "life_event_savings_allocations_access_own" ON public.life_event_savings_allocations;
CREATE POLICY "life_event_savings_allocations_access_own"
    ON public.life_event_savings_allocations FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE INDEX IF NOT EXISTS life_event_savings_event_idx
    ON public.life_event_savings_allocations (user_id, event_id, month);

-- 10. LIFE EVENT FUNDING SCENARIOS
CREATE TABLE IF NOT EXISTS public.life_event_funding_scenarios (
    id                          text    NOT NULL,
    user_id                     uuid    NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    event_id                    text    NOT NULL,
    name                        text    NOT NULL,
    personal_savings_minor      bigint  NOT NULL DEFAULT 0 CHECK (personal_savings_minor >= 0),
    monthly_savings_minor       bigint  NOT NULL DEFAULT 0 CHECK (monthly_savings_minor >= 0),
    saving_months               integer NOT NULL DEFAULT 0 CHECK (saving_months >= 0),
    confirmed_contributions_minor bigint NOT NULL DEFAULT 0 CHECK (confirmed_contributions_minor >= 0),
    eligible_cash_minor         bigint  NOT NULL DEFAULT 0 CHECK (eligible_cash_minor >= 0),
    loan_principal_minor        bigint  NOT NULL DEFAULT 0 CHECK (loan_principal_minor >= 0),
    other_funding_minor         bigint  NOT NULL DEFAULT 0 CHECK (other_funding_minor >= 0),
    other_funding_label         text,
    notes                       text,
    is_selected                 boolean NOT NULL DEFAULT false,
    created_at                  bigint  NOT NULL,
    updated_at                  bigint  NOT NULL,
    deleted_at                  bigint,
    PRIMARY KEY (id, user_id)
);

ALTER TABLE public.life_event_funding_scenarios ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "life_event_funding_scenarios_access_own" ON public.life_event_funding_scenarios;
CREATE POLICY "life_event_funding_scenarios_access_own"
    ON public.life_event_funding_scenarios FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE INDEX IF NOT EXISTS life_event_funding_event_idx
    ON public.life_event_funding_scenarios (user_id, event_id);

-- 11. LIFE EVENT LOAN OFFERS (Manual simulation & comparison only)
CREATE TABLE IF NOT EXISTS public.life_event_loan_offers (
    id                          text    NOT NULL,
    user_id                     uuid    NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    event_id                    text    NOT NULL,
    lender_label                text    NOT NULL,
    principal_minor             bigint  NOT NULL CHECK (principal_minor > 0),
    annual_rate_bps             integer NOT NULL DEFAULT 0 CHECK (annual_rate_bps >= 0),
    tenure_months               integer NOT NULL CHECK (tenure_months > 0),
    processing_fee_minor        bigint  NOT NULL DEFAULT 0 CHECK (processing_fee_minor >= 0),
    gst_on_fee_bps              integer NOT NULL DEFAULT 0 CHECK (gst_on_fee_bps >= 0),
    additional_charges_minor    bigint  NOT NULL DEFAULT 0 CHECK (additional_charges_minor >= 0),
    repayment_method            text    NOT NULL DEFAULT 'REDUCING_BALANCE' CHECK (repayment_method IN ('REDUCING_BALANCE', 'ZERO_INTEREST')),
    first_payment_date          text,
    notes                       text,
    created_at                  bigint  NOT NULL,
    updated_at                  bigint  NOT NULL,
    deleted_at                  bigint,
    PRIMARY KEY (id, user_id)
);

ALTER TABLE public.life_event_loan_offers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "life_event_loan_offers_access_own" ON public.life_event_loan_offers;
CREATE POLICY "life_event_loan_offers_access_own"
    ON public.life_event_loan_offers FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE INDEX IF NOT EXISTS life_event_loan_offers_event_idx
    ON public.life_event_loan_offers (user_id, event_id);

-- 12. LIFE EVENT ATTACHMENTS (Receipts & Vendor Agreements)
CREATE TABLE IF NOT EXISTS public.life_event_attachments (
    id              text    NOT NULL,
    user_id         uuid    NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    event_id        text    NOT NULL,
    expense_id      text,
    vendor_id       text,
    file_name       text    NOT NULL,
    mime_type       text    NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
    byte_size       bigint  NOT NULL CHECK (byte_size > 0 AND byte_size <= 10485760),
    storage_path    text,
    local_uri       text,
    created_at      bigint  NOT NULL,
    deleted_at      bigint,
    PRIMARY KEY (id, user_id)
);

ALTER TABLE public.life_event_attachments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "life_event_attachments_access_own" ON public.life_event_attachments;
CREATE POLICY "life_event_attachments_access_own"
    ON public.life_event_attachments FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE INDEX IF NOT EXISTS life_event_attachments_event_idx
    ON public.life_event_attachments (user_id, event_id, expense_id);

-- 13. PRIVATE STORAGE BUCKET FOR RECEIPTS & AGREEMENTS
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'event-attachments',
    'event-attachments',
    false,
    10485760,
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = 10485760,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

DROP POLICY IF EXISTS "event_attachments_select_own" ON storage.objects;
CREATE POLICY "event_attachments_select_own"
    ON storage.objects FOR SELECT TO authenticated
    USING (bucket_id = 'event-attachments' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);

DROP POLICY IF EXISTS "event_attachments_insert_own" ON storage.objects;
CREATE POLICY "event_attachments_insert_own"
    ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'event-attachments' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);

DROP POLICY IF EXISTS "event_attachments_delete_own" ON storage.objects;
CREATE POLICY "event_attachments_delete_own"
    ON storage.objects FOR DELETE TO authenticated
    USING (bucket_id = 'event-attachments' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);

-- 14. EXTEND ACCOUNT DELETION RPC TO INCLUDE LIFE EVENTS TABLES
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

-- 15. REALTIME PUBLICATION
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.life_events; EXCEPTION WHEN OTHERS THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.life_event_dates; EXCEPTION WHEN OTHERS THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.life_event_categories; EXCEPTION WHEN OTHERS THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.life_event_category_budgets; EXCEPTION WHEN OTHERS THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.life_event_vendors; EXCEPTION WHEN OTHERS THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.life_event_expenses; EXCEPTION WHEN OTHERS THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.life_event_payments; EXCEPTION WHEN OTHERS THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.life_event_contributions; EXCEPTION WHEN OTHERS THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.life_event_savings_allocations; EXCEPTION WHEN OTHERS THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.life_event_funding_scenarios; EXCEPTION WHEN OTHERS THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.life_event_loan_offers; EXCEPTION WHEN OTHERS THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.life_event_attachments; EXCEPTION WHEN OTHERS THEN NULL; END $$;
