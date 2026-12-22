-- Private Money OS: minimal server data model. The server only ever stores ciphertext backups
-- and usage counters. Row Level Security is enabled on every table; clients can only touch their own rows.

create table if not exists public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.backup_objects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  device_id text not null check (char_length(device_id) between 1 and 128),
  object_path text not null check (char_length(object_path) between 1 and 512),
  ciphertext_hash text not null check (ciphertext_hash ~ '^[0-9a-f]{64}$'),
  size_bytes bigint not null check (size_bytes >= 0 and size_bytes <= 52428800),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, object_path)
);
create index if not exists backup_objects_user_idx on public.backup_objects (user_id, created_at desc);

create table if not exists public.sync_metadata (
  user_id uuid not null references auth.users (id) on delete cascade,
  device_id text not null check (char_length(device_id) between 1 and 128),
  version bigint not null default 0 check (version >= 0),
  last_sync_at timestamptz,
  primary key (user_id, device_id)
);

create table if not exists public.ai_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  request_count integer not null default 0 check (request_count >= 0),
  primary key (user_id, day)
);

alter table public.profiles enable row level security;
alter table public.backup_objects enable row level security;
alter table public.sync_metadata enable row level security;
alter table public.ai_usage enable row level security;

-- profiles
create policy "profiles_select_own" on public.profiles for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "profiles_insert_own" on public.profiles for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "profiles_delete_own" on public.profiles for delete to authenticated
  using ((select auth.uid()) = user_id);

-- backup_objects
create policy "backup_select_own" on public.backup_objects for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "backup_insert_own" on public.backup_objects for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "backup_update_own" on public.backup_objects for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "backup_delete_own" on public.backup_objects for delete to authenticated
  using ((select auth.uid()) = user_id);

-- sync_metadata
create policy "sync_select_own" on public.sync_metadata for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "sync_insert_own" on public.sync_metadata for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "sync_update_own" on public.sync_metadata for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "sync_delete_own" on public.sync_metadata for delete to authenticated
  using ((select auth.uid()) = user_id);

-- ai_usage: users may read their own counters; only server-side code (service role) may write.
create policy "ai_usage_select_own" on public.ai_usage for select to authenticated
  using ((select auth.uid()) = user_id);

-- Atomic daily quota. Returns true when the request is allowed and counted.
create or replace function public.consume_ai_quota(p_user uuid, p_limit integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  new_count integer;
begin
  insert into public.ai_usage (user_id, day, request_count)
  values (p_user, (now() at time zone 'utc')::date, 1)
  on conflict (user_id, day)
  do update set request_count = public.ai_usage.request_count + 1
  returning request_count into new_count;

  if new_count > p_limit then
    update public.ai_usage set request_count = p_limit
      where user_id = p_user and day = (now() at time zone 'utc')::date;
    return false;
  end if;
  return true;
end;
$$;

revoke all on function public.consume_ai_quota(uuid, integer) from public, anon, authenticated;
grant execute on function public.consume_ai_quota(uuid, integer) to service_role;

-- Private bucket for client-side-encrypted backups. Path convention: <user_id>/<file>.
insert into storage.buckets (id, name, public, file_size_limit)
values ('backups', 'backups', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;

create policy "backups_objects_select_own" on storage.objects for select to authenticated
  using (bucket_id = 'backups' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "backups_objects_insert_own" on storage.objects for insert to authenticated
  with check (bucket_id = 'backups' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "backups_objects_update_own" on storage.objects for update to authenticated
  using (bucket_id = 'backups' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'backups' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "backups_objects_delete_own" on storage.objects for delete to authenticated
  using (bucket_id = 'backups' and (storage.foldername(name))[1] = (select auth.uid())::text);
-- WealthOS Web Sync: full financial data in Supabase for web ↔ mobile sync.
-- All tables have RLS: users only see their own data.
-- Realtime is enabled for instant sync.

-- ============ ACCOUNTS ============
create table if not exists public.user_accounts (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  type text not null check (type in ('BANK','CASH','UPI_WALLET','SAVINGS','CREDIT_CARD','INVESTMENT','LOAN','OTHER_ASSET','OTHER_LIABILITY')),
  institution text,
  last_four text check (last_four is null or char_length(last_four) = 4),
  opening_balance_minor bigint not null default 0,
  currency text not null default 'INR' check (char_length(currency) = 3),
  include_in_net_worth boolean not null default true,
  include_in_stats boolean not null default true,
  archived boolean not null default false,
  created_at bigint not null,
  updated_at bigint not null,
  primary key (id, user_id)
);
create index if not exists user_accounts_user_idx on public.user_accounts (user_id);

-- ============ CATEGORIES ============
create table if not exists public.user_categories (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  parent_id text,
  name text not null,
  kind text not null check (kind in ('EXPENSE','INCOME')),
  need_want text check (need_want in ('NEED','WANT','SAVING') or need_want is null),
  icon text not null default 'default',
  color bigint not null default 0,
  budget_limit_minor bigint,
  archived boolean not null default false,
  sort_order integer not null default 0,
  primary key (id, user_id)
);
create index if not exists user_categories_user_idx on public.user_categories (user_id);

-- ============ TRANSACTIONS ============
create table if not exists public.user_transactions (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  type text not null check (type in ('EXPENSE','INCOME','TRANSFER')),
  amount_minor bigint not null check (amount_minor >= 0),
  currency text not null default 'INR',
  local_date text not null,
  local_time text not null default '00:00',
  account_id text not null,
  to_account_id text,
  category_id text,
  merchant text,
  description text,
  notes text,
  payment_method text,
  need_want text check (need_want in ('NEED','WANT','SAVING') or need_want is null),
  tags text[] default '{}',
  imported boolean not null default false,
  source text not null default 'MANUAL',
  created_at bigint not null,
  updated_at bigint not null,
  deleted_at bigint,
  primary key (id, user_id)
);
create index if not exists user_txn_user_date_idx on public.user_transactions (user_id, local_date desc);
create index if not exists user_txn_user_type_idx on public.user_transactions (user_id, type);
create index if not exists user_txn_user_category_idx on public.user_transactions (user_id, category_id);
create index if not exists user_txn_user_account_idx on public.user_transactions (user_id, account_id, local_date);

-- ============ JOURNAL ENTRIES ============
create table if not exists public.user_journal_entries (
  row_id bigserial,
  user_id uuid not null references auth.users (id) on delete cascade,
  txn_id text not null,
  account_id text,
  category_id text,
  amount_minor bigint not null,
  primary key (row_id)
);
create index if not exists user_journal_user_txn_idx on public.user_journal_entries (user_id, txn_id);
create index if not exists user_journal_user_account_idx on public.user_journal_entries (user_id, account_id);

-- ============ GOALS ============
create table if not exists public.user_goals (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  target_amount_minor bigint not null,
  current_amount_minor bigint not null default 0,
  planned_monthly_contribution_minor bigint not null default 0,
  currency text not null default 'INR',
  target_date text not null,
  archived boolean not null default false,
  created_at bigint not null,
  updated_at bigint not null,
  primary key (id, user_id)
);
create index if not exists user_goals_user_idx on public.user_goals (user_id);

-- ============ DEBTS ============
create table if not exists public.user_debts (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  principal_minor bigint not null,
  current_balance_minor bigint not null,
  annual_percent text not null default '0',
  expected_monthly_payment_minor bigint not null default 0,
  currency text not null default 'INR',
  archived boolean not null default false,
  created_at bigint not null,
  updated_at bigint not null,
  primary key (id, user_id)
);
create index if not exists user_debts_user_idx on public.user_debts (user_id);

-- ============ CHIT FUNDS ============
create table if not exists public.user_chit_funds (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  total_months integer not null,
  start_month text not null,
  monthly_contribution_minor bigint not null,
  currency text not null default 'INR',
  active boolean not null default true,
  created_at bigint not null,
  updated_at bigint not null,
  primary key (id, user_id)
);
create index if not exists user_chit_funds_user_idx on public.user_chit_funds (user_id);

-- ============ RECURRING TRANSACTIONS ============
create table if not exists public.user_recurring_transactions (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  type text not null check (type in ('EXPENSE','INCOME','TRANSFER')),
  amount_minor bigint not null,
  currency text not null default 'INR',
  account_id text not null,
  category_id text,
  description text,
  frequency text not null check (frequency in ('DAILY','WEEKLY','BIWEEKLY','MONTHLY','QUARTERLY','YEARLY')),
  next_run_date text not null,
  active boolean not null default true,
  created_at bigint not null,
  updated_at bigint not null,
  primary key (id, user_id)
);
create index if not exists user_recurring_user_idx on public.user_recurring_transactions (user_id);

-- ============ BUDGETS ============
create table if not exists public.user_budgets (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  period text not null check (period in ('MONTHLY','WEEKLY','YEARLY')),
  basis_income_minor bigint not null default 0,
  needs_pct integer not null default 50,
  wants_pct integer not null default 30,
  savings_pct integer not null default 20,
  currency text not null default 'INR',
  active boolean not null default true,
  created_at bigint not null,
  updated_at bigint not null,
  primary key (id, user_id)
);
create index if not exists user_budgets_user_idx on public.user_budgets (user_id);

-- ============ USER SETTINGS ============
create table if not exists public.user_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  currency text not null default 'INR',
  theme_mode text not null default 'DARK',
  mask_amounts boolean not null default false,
  user_name text not null default 'WealthOS User',
  phone_number text,
  basis_income_minor bigint not null default 0,
  needs_pct integer not null default 50,
  wants_pct integer not null default 30,
  savings_pct integer not null default 20,
  daily_reminder_enabled boolean not null default true,
  daily_reminder_hour integer not null default 21,
  updated_at bigint not null default 0
);

-- ============ NOTIFICATIONS ============
create table if not exists public.user_notifications (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  message text not null,
  category text not null,
  action_type text,
  payload text,
  read boolean not null default false,
  created_at bigint not null,
  primary key (id, user_id)
);
create index if not exists user_notifications_user_idx on public.user_notifications (user_id, created_at desc);

-- ============ ROW LEVEL SECURITY ============
alter table public.user_accounts enable row level security;
alter table public.user_categories enable row level security;
alter table public.user_transactions enable row level security;
alter table public.user_journal_entries enable row level security;
alter table public.user_goals enable row level security;
alter table public.user_debts enable row level security;
alter table public.user_chit_funds enable row level security;
alter table public.user_recurring_transactions enable row level security;
alter table public.user_budgets enable row level security;
alter table public.user_settings enable row level security;
alter table public.user_notifications enable row level security;

-- Macro for RLS policies: each user accesses only their own rows
do $$
declare
  t text;
begin
  foreach t in array array[
    'user_accounts','user_categories','user_transactions','user_journal_entries',
    'user_goals','user_debts','user_chit_funds','user_recurring_transactions',
    'user_budgets','user_notifications'
  ]
  loop
    execute format('create policy "%s_select_own" on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t, t);
    execute format('create policy "%s_insert_own" on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t, t);
    execute format('create policy "%s_update_own" on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t, t);
    execute format('create policy "%s_delete_own" on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t, t);
  end loop;
end
$$;

-- Settings: single row per user
create policy "user_settings_select_own" on public.user_settings for select to authenticated using ((select auth.uid()) = user_id);
create policy "user_settings_insert_own" on public.user_settings for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "user_settings_update_own" on public.user_settings for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "user_settings_delete_own" on public.user_settings for delete to authenticated using ((select auth.uid()) = user_id);

-- ============ ENABLE REALTIME ============
alter publication supabase_realtime add table public.user_accounts;
alter publication supabase_realtime add table public.user_transactions;
alter publication supabase_realtime add table public.user_journal_entries;
alter publication supabase_realtime add table public.user_goals;
alter publication supabase_realtime add table public.user_debts;
alter publication supabase_realtime add table public.user_chit_funds;
alter publication supabase_realtime add table public.user_recurring_transactions;
alter publication supabase_realtime add table public.user_budgets;
alter publication supabase_realtime add table public.user_settings;
alter publication supabase_realtime add table public.user_notifications;
-- WealthOS Financial Integrity Migrations
-- Phase 1 & 2 (F-02, F-06): Journal entry deduplication and atomic replacement
-- Apply after: 20261014000000_web_sync.sql

-- ============================================================
-- F-02: Partial unique index to prevent duplicate journal entries.
-- A "duplicate" is defined as: same user, same txn_id, same account (or null),
-- same category (or null). This prevents repeated imports from inflating balances.
-- NOTE: Because account_id and category_id are nullable, standard UNIQUE
-- constraints don't cover NULL values. We use a partial expression index instead.
-- ============================================================

-- For entries with account_id (asset/liability legs)
CREATE UNIQUE INDEX IF NOT EXISTS user_journal_entries_dedup_acct_idx
    ON public.user_journal_entries (user_id, txn_id, account_id)
    WHERE account_id IS NOT NULL;

-- For entries with category_id (income/expense legs)
CREATE UNIQUE INDEX IF NOT EXISTS user_journal_entries_dedup_cat_idx
    ON public.user_journal_entries (user_id, txn_id, category_id)
    WHERE category_id IS NOT NULL AND account_id IS NULL;

-- ============================================================
-- F-06: Atomic journal entry replacement.
-- Replaces the non-atomic delete-then-insert pattern in useData.tsx.
-- If either operation fails, the transaction is rolled back and the
-- old journal entries are preserved.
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
BEGIN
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

-- ============================================================
-- F-10: Server-side account balance aggregates.
-- Avoids the 500-row truncation bug in the client-side fetch.
-- ============================================================

CREATE OR REPLACE FUNCTION public.get_account_balance_totals(p_user_id uuid)
RETURNS TABLE(
    account_id        text,
    opening_balance   bigint,
    journal_delta     bigint,
    current_balance   bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT
        a.id                                          AS account_id,
        a.opening_balance_minor                       AS opening_balance,
        COALESCE(SUM(je.amount_minor), 0)::bigint     AS journal_delta,
        (a.opening_balance_minor + COALESCE(SUM(je.amount_minor), 0))::bigint AS current_balance
    FROM public.user_accounts a
    LEFT JOIN public.user_journal_entries je
           ON je.user_id    = a.user_id
          AND je.account_id = a.id
    WHERE a.user_id = p_user_id
    GROUP BY a.id, a.opening_balance_minor;
$$;

REVOKE ALL ON FUNCTION public.get_account_balance_totals(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_account_balance_totals(uuid) TO authenticated;

-- ============================================================
-- F-10: Period income/expense totals without row limit.
-- ============================================================

CREATE OR REPLACE FUNCTION public.get_period_totals(
    p_user_id   uuid,
    p_from_date text,
    p_to_date   text
)
RETURNS TABLE(
    txn_type    text,
    total_minor bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT
        t.type::text                AS txn_type,
        SUM(t.amount_minor)::bigint AS total_minor
    FROM public.user_transactions t
    WHERE t.user_id     = p_user_id
      AND t.deleted_at  IS NULL
      AND t.local_date >= p_from_date
      AND t.local_date <= p_to_date
    GROUP BY t.type;
$$;

REVOKE ALL ON FUNCTION public.get_period_totals(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_period_totals(uuid, text, text) TO authenticated;
-- WealthOS: Monthly Salary / Income Planning
-- Phase 4 (F-13, F-14): Variable monthly income tracking
-- Apply after: 20261023000000_financial_integrity.sql

-- ============================================================
-- Monthly plan: one row per user per calendar month (YYYY-MM).
-- Records the ACTUAL salary or other income received that month,
-- plus planned allocation percentages and committed obligations.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.user_monthly_plans (
    id                              text        NOT NULL,
    user_id                         uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    month                           text        NOT NULL,   -- 'YYYY-MM' e.g. '2026-10'
    currency                        text        NOT NULL DEFAULT 'INR',
    status                          text        NOT NULL DEFAULT 'DRAFT'
                                        CHECK (status IN ('DRAFT','ACTIVE','CLOSED')),
    -- Income (in minor units, e.g. paise)
    confirmed_income_minor          bigint      NOT NULL DEFAULT 0,
    estimated_income_minor          bigint      NOT NULL DEFAULT 0,
    income_source                   text,       -- e.g. 'Salary', 'Freelance', 'Bonus', 'Other'
    income_received_date            text,       -- 'YYYY-MM-DD' when salary actually credited
    -- Allocation percentages (must sum <= 100)
    needs_pct                       integer     NOT NULL DEFAULT 50,
    wants_pct                       integer     NOT NULL DEFAULT 30,
    savings_pct                     integer     NOT NULL DEFAULT 20,
    -- Committed outflows (auto-computed or user-set, minor units)
    committed_bills_minor           bigint      NOT NULL DEFAULT 0,
    committed_debt_payments_minor   bigint      NOT NULL DEFAULT 0,
    committed_savings_minor         bigint      NOT NULL DEFAULT 0,
    -- Safe-to-spend buffer (percentage of income, default 5%)
    buffer_pct                      integer     NOT NULL DEFAULT 5,
    notes                           text,
    -- Timestamps (epoch millis)
    created_at                      bigint      NOT NULL,
    updated_at                      bigint      NOT NULL,
    PRIMARY KEY (id, user_id),
    UNIQUE (user_id, month)
);

-- Row Level Security
ALTER TABLE public.user_monthly_plans ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users see own monthly plans"
    ON public.user_monthly_plans FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- Index for fast month lookups
CREATE INDEX IF NOT EXISTS user_monthly_plans_month_idx
    ON public.user_monthly_plans (user_id, month DESC);

-- ============================================================
-- RPC: Get safe-to-spend for a given month.
-- Looks up actual income from the monthly plan,
-- subtracts committed bills + debt payments + savings + buffer,
-- and verifies against actual journal balance.
-- ============================================================

CREATE OR REPLACE FUNCTION public.get_safe_to_spend(
    p_user_id   uuid,
    p_month     text   -- 'YYYY-MM'
)
RETURNS TABLE(
    confirmed_income_minor      bigint,
    actual_expense_minor        bigint,
    committed_obligations_minor bigint,
    buffer_minor                bigint,
    safe_to_spend_minor         bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    WITH plan AS (
        SELECT
            confirmed_income_minor,
            committed_bills_minor + committed_debt_payments_minor + committed_savings_minor
                AS total_committed,
            buffer_pct
        FROM public.user_monthly_plans
        WHERE user_id = p_user_id
          AND month   = p_month
        LIMIT 1
    ),
    expenses AS (
        SELECT COALESCE(SUM(t.amount_minor), 0)::bigint AS total_expense
        FROM public.user_transactions t
        WHERE t.user_id     = p_user_id
          AND t.type        = 'EXPENSE'
          AND t.deleted_at  IS NULL
          AND t.local_date  >= p_month || '-01'
          AND t.local_date  <= p_month || '-31'
    )
    SELECT
        COALESCE(plan.confirmed_income_minor, 0)::bigint            AS confirmed_income_minor,
        expenses.total_expense::bigint                              AS actual_expense_minor,
        COALESCE(plan.total_committed, 0)::bigint                   AS committed_obligations_minor,
        COALESCE(
            (plan.confirmed_income_minor * plan.buffer_pct / 100), 0
        )::bigint                                                   AS buffer_minor,
        GREATEST(
            0,
            COALESCE(plan.confirmed_income_minor, 0)
            - expenses.total_expense
            - COALESCE(plan.total_committed, 0)
            - COALESCE(plan.confirmed_income_minor * plan.buffer_pct / 100, 0)
        )::bigint                                                   AS safe_to_spend_minor
    FROM expenses
    LEFT JOIN plan ON true;
$$;

REVOKE ALL ON FUNCTION public.get_safe_to_spend(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_safe_to_spend(uuid, text) TO authenticated;
-- ==============================================================================
-- WealthOS v2 Schema Migration: Multi-Bank Universal Ledger, Salary Cycles, & Financial Profiles
-- Conforms to WEALTHOS_FINAL_SPEC.md v3 §4.1 - §4.7
-- Idempotent, RLS-secured, zero hardcoded money defaults.
-- Apply after: 20261023000001_monthly_salary_plans.sql
-- ==============================================================================

-- 1. TRANSACTION ADDITIONS (§4.4, §4.6)
ALTER TABLE public.user_transactions ADD COLUMN IF NOT EXISTS jar_bucket text;
ALTER TABLE public.user_transactions ADD COLUMN IF NOT EXISTS spend_emotion_tag text
    CHECK (spend_emotion_tag IN ('NEED', 'PLANNED_WANT', 'REGRET_LEAK', 'UNPLANNED_TRANSFER', 'INCOME', 'UNCATEGORISED') OR spend_emotion_tag IS NULL);
ALTER TABLE public.user_transactions ADD COLUMN IF NOT EXISTS payment_rail text
    CHECK (payment_rail IN ('UPI_P2M', 'UPI_P2A', 'UPI_AUTOPAY', 'IMPS_NEFT_RTGS', 'NON_UPI') OR payment_rail IS NULL);
ALTER TABLE public.user_transactions ADD COLUMN IF NOT EXISTS rrn text;
ALTER TABLE public.user_transactions ADD COLUMN IF NOT EXISTS counterparty_name text;
ALTER TABLE public.user_transactions ADD COLUMN IF NOT EXISTS vpa text;
ALTER TABLE public.user_transactions ADD COLUMN IF NOT EXISTS import_batch_id text;
ALTER TABLE public.user_transactions ADD COLUMN IF NOT EXISTS user_overridden boolean NOT NULL DEFAULT false;
ALTER TABLE public.user_transactions ADD COLUMN IF NOT EXISTS is_recurring_mandate boolean NOT NULL DEFAULT false;

-- Unique (user_id, rrn) index for transactions with non-null RRN (§4.6)
CREATE UNIQUE INDEX IF NOT EXISTS user_txn_unique_rrn
    ON public.user_transactions (user_id, rrn)
    WHERE rrn IS NOT NULL;

-- 2. ACCOUNT ROLE & LIABILITY EXTENSIONS (§4.2)
ALTER TABLE public.user_accounts ADD COLUMN IF NOT EXISTS account_role text
    CHECK (account_role IN ('INCOME_VAULT', 'DAILY_UPI_SPEND', 'EMERGENCY_RESERVE', 'WEALTH_PORTFOLIO', 'LIABILITY_LOAN') OR account_role IS NULL);
ALTER TABLE public.user_accounts ADD COLUMN IF NOT EXISTS bank_name text;
ALTER TABLE public.user_accounts ADD COLUMN IF NOT EXISTS interest_rate_percent_bps integer DEFAULT 0;
ALTER TABLE public.user_accounts ADD COLUMN IF NOT EXISTS monthly_emi_paise bigint DEFAULT 0;
ALTER TABLE public.user_accounts ADD COLUMN IF NOT EXISTS outstanding_paise bigint DEFAULT 0;
ALTER TABLE public.user_accounts ADD COLUMN IF NOT EXISTS is_bnpl boolean NOT NULL DEFAULT false;

-- 3. SALARY CYCLES (§4.5)
CREATE TABLE IF NOT EXISTS public.salary_cycles (
    id                          text        NOT NULL,
    user_id                     uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    cycle_start_date            text        NOT NULL,
    salary_paise                bigint      NOT NULL CHECK (salary_paise >= 0),
    baseline_paise              bigint      NOT NULL CHECK (baseline_paise >= 0),
    emi_paise                   bigint      NOT NULL DEFAULT 0 CHECK (emi_paise >= 0),
    framework                   text        NOT NULL CHECK (framework IN ('SIX_JAR', 'THREE_BOX', 'FIFTY_THIRTY_TWENTY', 'CUSTOM')),
    jar_amounts                 jsonb       NOT NULL DEFAULT '{}'::jsonb,
    days_in_cycle               integer     NOT NULL CHECK (days_in_cycle > 0),
    daily_safe_upi_paise        bigint      NOT NULL DEFAULT 0,
    net_worth_snapshot_paise    bigint,
    checklist_state             jsonb       NOT NULL DEFAULT '{}'::jsonb,
    created_at                  bigint      NOT NULL,
    PRIMARY KEY (id, user_id),
    UNIQUE (user_id, cycle_start_date)
);

ALTER TABLE public.salary_cycles ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE tablename = 'salary_cycles' AND policyname = 'salary_cycles_access_own'
    ) THEN
        CREATE POLICY "salary_cycles_access_own"
            ON public.salary_cycles FOR ALL
            TO authenticated
            USING (auth.uid() = user_id)
            WITH CHECK (auth.uid() = user_id);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS salary_cycles_user_date_idx
    ON public.salary_cycles (user_id, cycle_start_date DESC);

-- 4. USER FINANCIAL PROFILES (§4.1)
CREATE TABLE IF NOT EXISTS public.user_financial_profiles (
    user_id                     uuid        PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    income_schedule_type        text        NOT NULL DEFAULT 'VARIABLE_WINDOW' CHECK (income_schedule_type IN ('VARIABLE_WINDOW', 'FIXED_DATE', 'IRREGULAR')),
    payday_window_start_day     integer     NOT NULL DEFAULT 2 CHECK (payday_window_start_day BETWEEN 1 AND 31),
    payday_window_end_day       integer     NOT NULL DEFAULT 5 CHECK (payday_window_end_day BETWEEN 1 AND 31),
    expected_salary_min_paise   bigint,
    expected_salary_max_paise   bigint,
    fixed_baseline_paise        bigint,     -- Spec requirement: NO default constant
    baseline_method             text        NOT NULL DEFAULT 'ESTIMATE_55_PERCENT' CHECK (baseline_method IN ('USER_ENTERED', 'HISTORY_MEDIAN', 'ESTIMATE_55_PERCENT')),
    lifestyle_creep_lock        boolean     NOT NULL DEFAULT true,
    needs_buffer_paise          bigint      NOT NULL DEFAULT 150000, -- ₹1,500
    allocation_framework        text        NOT NULL DEFAULT 'SIX_JAR' CHECK (allocation_framework IN ('SIX_JAR', 'THREE_BOX', 'FIFTY_THIRTY_TWENTY', 'CUSTOM')),
    custom_bps                  jsonb,
    play_to_long_term_shift     boolean     NOT NULL DEFAULT false,
    upi_needs_allowance_paise   bigint      NOT NULL DEFAULT 0,
    emergency_target_months     integer     NOT NULL DEFAULT 7 CHECK (emergency_target_months BETWEEN 1 AND 36),
    survival_threshold_paise    bigint,
    small_scan_threshold_paise  bigint      NOT NULL DEFAULT 20000, -- ₹200
    ego_check_threshold_paise   bigint      NOT NULL DEFAULT 200000, -- ₹2,000
    cooldown_hours              integer     NOT NULL DEFAULT 48,
    currency                    text        NOT NULL DEFAULT 'INR',
    locale                      text        NOT NULL DEFAULT 'en-IN',
    timezone                    text        NOT NULL DEFAULT 'Asia/Kolkata',
    language                    text        NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'ta')),
    updated_at                  bigint      NOT NULL DEFAULT 0
);

ALTER TABLE public.user_financial_profiles ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE tablename = 'user_financial_profiles' AND policyname = 'user_financial_profiles_access_own'
    ) THEN
        CREATE POLICY "user_financial_profiles_access_own"
            ON public.user_financial_profiles FOR ALL
            TO authenticated
            USING (auth.uid() = user_id)
            WITH CHECK (auth.uid() = user_id);
    END IF;
END $$;

-- 5. SINKING FUNDS (§4.7)
CREATE TABLE IF NOT EXISTS public.sinking_funds (
    id                          text        NOT NULL,
    user_id                     uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    name                        text        NOT NULL,
    target_paise                bigint      NOT NULL CHECK (target_paise > 0),
    current_paise               bigint      NOT NULL DEFAULT 0,
    target_date                 text        NOT NULL,
    monthly_allocation_paise    bigint      NOT NULL DEFAULT 0,
    archived                    boolean     NOT NULL DEFAULT false,
    created_at                  bigint      NOT NULL,
    updated_at                  bigint      NOT NULL,
    PRIMARY KEY (id, user_id)
);

ALTER TABLE public.sinking_funds ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE tablename = 'sinking_funds' AND policyname = 'sinking_funds_access_own'
    ) THEN
        CREATE POLICY "sinking_funds_access_own"
            ON public.sinking_funds FOR ALL
            TO authenticated
            USING (auth.uid() = user_id)
            WITH CHECK (auth.uid() = user_id);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS sinking_funds_user_idx
    ON public.sinking_funds (user_id);

-- 6. MERCHANT RULES (§4.7)
CREATE TABLE IF NOT EXISTS public.merchant_rules (
    id                          text        NOT NULL,
    user_id                     uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    merchant_pattern            text        NOT NULL,
    category_id                 text,
    jar_bucket                  text,
    spend_emotion_tag           text,
    is_recurring_mandate        boolean     NOT NULL DEFAULT false,
    created_at                  bigint      NOT NULL,
    PRIMARY KEY (id, user_id)
);

ALTER TABLE public.merchant_rules ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE tablename = 'merchant_rules' AND policyname = 'merchant_rules_access_own'
    ) THEN
        CREATE POLICY "merchant_rules_access_own"
            ON public.merchant_rules FOR ALL
            TO authenticated
            USING (auth.uid() = user_id)
            WITH CHECK (auth.uid() = user_id);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS merchant_rules_user_idx
    ON public.merchant_rules (user_id);

-- 7. MANDATES (§4.7)
CREATE TABLE IF NOT EXISTS public.mandates (
    id                          text        NOT NULL,
    user_id                     uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    merchant_name               text        NOT NULL,
    amount_paise                bigint      NOT NULL CHECK (amount_paise >= 0),
    frequency                   text        NOT NULL DEFAULT 'MONTHLY' CHECK (frequency IN ('DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY')),
    next_deduction_date         text        NOT NULL,
    account_id                  text,
    payment_rail                text        NOT NULL DEFAULT 'UPI_AUTOPAY',
    active                      boolean     NOT NULL DEFAULT true,
    created_at                  bigint      NOT NULL,
    updated_at                  bigint      NOT NULL,
    PRIMARY KEY (id, user_id)
);

ALTER TABLE public.mandates ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE tablename = 'mandates' AND policyname = 'mandates_access_own'
    ) THEN
        CREATE POLICY "mandates_access_own"
            ON public.mandates FOR ALL
            TO authenticated
            USING (auth.uid() = user_id)
            WITH CHECK (auth.uid() = user_id);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS mandates_user_idx
    ON public.mandates (user_id);

-- 8. REALTIME REPLICATION PUBLICATION
DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.salary_cycles;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.user_financial_profiles;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.sinking_funds;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.merchant_rules;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.mandates;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

-- 9. SECURITY & INTEGRITY HARDENING PARITY (20261210000001)
ALTER TABLE public.user_categories ADD COLUMN IF NOT EXISTS budget_limit_minor bigint;
ALTER TABLE public.user_recurring_transactions ADD COLUMN IF NOT EXISTS auto_post boolean NOT NULL DEFAULT false;
DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.user_categories;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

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
        SELECT 1 FROM public.user_transactions t
        WHERE t.user_id = p_user_id AND t.id = p_txn_id AND t.deleted_at IS NULL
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
    DELETE FROM public.user_journal_entries WHERE user_id = p_user_id AND txn_id = p_txn_id;
    IF jsonb_array_length(p_entries) > 0 THEN
        INSERT INTO public.user_journal_entries (user_id, txn_id, account_id, category_id, amount_minor)
        SELECT p_user_id, p_txn_id, NULLIF(entry->>'account_id', '')::text, NULLIF(entry->>'category_id', '')::text, (entry->>'amount_minor')::bigint
        FROM jsonb_array_elements(p_entries) AS entry;
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_account_balance_totals(p_user_id uuid)
RETURNS TABLE(account_id text, opening_balance bigint, journal_delta bigint, current_balance bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_uid uuid := (SELECT auth.uid());
BEGIN
    IF v_uid IS NULL OR p_user_id IS DISTINCT FROM v_uid THEN
        RAISE EXCEPTION 'forbidden: caller does not match p_user_id' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY
    SELECT a.id, a.opening_balance_minor,
        COALESCE(SUM(CASE WHEN t.id IS NOT NULL THEN je.amount_minor::numeric ELSE 0 END), 0)::bigint,
        (a.opening_balance_minor::numeric + COALESCE(SUM(CASE WHEN t.id IS NOT NULL THEN je.amount_minor::numeric ELSE 0 END), 0))::bigint
    FROM public.user_accounts a
    LEFT JOIN public.user_journal_entries je ON je.user_id = a.user_id AND je.account_id = a.id
    LEFT JOIN public.user_transactions t ON t.user_id = je.user_id AND t.id = je.txn_id AND t.deleted_at IS NULL
    WHERE a.user_id = p_user_id
    GROUP BY a.id, a.opening_balance_minor;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_period_totals(p_user_id uuid, p_from_date text, p_to_date text)
RETURNS TABLE(txn_type text, total_minor bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_uid uuid := (SELECT auth.uid());
BEGIN
    IF v_uid IS NULL OR p_user_id IS DISTINCT FROM v_uid THEN
        RAISE EXCEPTION 'forbidden: caller does not match p_user_id' USING ERRCODE = '42501';
    END IF;
    IF p_from_date !~ '^\d{4}-\d{2}-\d{2}$' OR p_to_date !~ '^\d{4}-\d{2}-\d{2}$' THEN
        RAISE EXCEPTION 'from_date and to_date must be YYYY-MM-DD' USING ERRCODE = '22023';
    END IF;
    RETURN QUERY
    SELECT t.type::text, COALESCE(SUM(t.amount_minor::numeric), 0)::bigint
    FROM public.user_transactions t
    WHERE t.user_id = p_user_id AND t.deleted_at IS NULL AND t.local_date >= p_from_date AND t.local_date <= p_to_date
    GROUP BY t.type;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_safe_to_spend(p_user_id uuid, p_month text)
RETURNS TABLE(confirmed_income_minor bigint, actual_expense_minor bigint, committed_obligations_minor bigint, buffer_minor bigint, safe_to_spend_minor bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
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
    v_to := to_char((date_trunc('month', to_date(v_from, 'YYYY-MM-DD')) + interval '1 month - 1 day')::date, 'YYYY-MM-DD');
    RETURN QUERY
    WITH plan AS (
        SELECT ump.confirmed_income_minor,
            (ump.committed_bills_minor::numeric + ump.committed_debt_payments_minor::numeric + ump.committed_savings_minor::numeric) AS total_committed,
            ump.buffer_pct
        FROM public.user_monthly_plans ump WHERE ump.user_id = p_user_id AND ump.month = p_month LIMIT 1
    ),
    expenses AS (
        SELECT COALESCE(SUM(t.amount_minor::numeric), 0) AS total_expense
        FROM public.user_transactions t
        WHERE t.user_id = p_user_id AND t.type = 'EXPENSE' AND t.deleted_at IS NULL AND t.local_date >= v_from AND t.local_date <= v_to
    ),
    calc AS (
        SELECT COALESCE(plan.confirmed_income_minor, 0)::numeric AS inc, expenses.total_expense::numeric AS exp,
            COALESCE(plan.total_committed, 0)::numeric AS comm,
            COALESCE(ROUND((plan.confirmed_income_minor::numeric * plan.buffer_pct::numeric) / 100.0), 0) AS buf
        FROM expenses LEFT JOIN plan ON true
    )
    SELECT calc.inc::bigint, calc.exp::bigint, calc.comm::bigint, calc.buf::bigint, GREATEST(0::numeric, calc.inc - calc.exp - calc.comm - calc.buf)::bigint FROM calc;
END;
$$;

CREATE OR REPLACE FUNCTION public.consume_ai_quota(p_user uuid, p_limit integer)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
    new_count integer;
    v_day date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
    IF p_user IS NULL OR p_limit IS NULL OR p_limit < 0 THEN RETURN false; END IF;
    INSERT INTO public.ai_usage (user_id, day, request_count) VALUES (p_user, v_day, 1)
    ON CONFLICT (user_id, day) DO UPDATE SET request_count = public.ai_usage.request_count + 1
    RETURNING request_count INTO new_count;
    IF new_count > p_limit THEN
        UPDATE public.ai_usage SET request_count = p_limit WHERE user_id = p_user AND day = v_day;
        RETURN false;
    END IF;
    RETURN true;
END;
$$;

UPDATE storage.buckets SET public = false, file_size_limit = 52428800, allowed_mime_types = ARRAY['application/octet-stream'] WHERE id = 'backups';
DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own" ON public.profiles FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = id) WITH CHECK ((SELECT auth.uid()) = id);
DROP POLICY IF EXISTS "Users see own monthly plans" ON public.user_monthly_plans;
CREATE POLICY "Users see own monthly plans" ON public.user_monthly_plans FOR ALL TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_monthly_plans_pct_bounds') THEN
        ALTER TABLE public.user_monthly_plans ADD CONSTRAINT user_monthly_plans_pct_bounds CHECK (
            needs_pct >= 0 AND wants_pct >= 0 AND savings_pct >= 0
            AND (needs_pct + wants_pct + savings_pct) <= 100
            AND buffer_pct >= 0 AND buffer_pct <= 100
            AND confirmed_income_minor >= 0 AND estimated_income_minor >= 0
            AND committed_bills_minor >= 0 AND committed_debt_payments_minor >= 0
            AND committed_savings_minor >= 0
        ) NOT VALID;
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'flyway_schema_history') THEN
        EXECUTE 'ALTER TABLE public.flyway_schema_history ENABLE ROW LEVEL SECURITY';
    END IF;
END $$;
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
CREATE POLICY "life_events_access_own" ON public.life_events FOR ALL TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE TABLE IF NOT EXISTS public.life_event_dates (
    id text NOT NULL, user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, event_id text NOT NULL,
    label text NOT NULL, event_date text NOT NULL, notes text, sort_order integer NOT NULL DEFAULT 0,
    created_at bigint NOT NULL, updated_at bigint NOT NULL, deleted_at bigint, PRIMARY KEY (id, user_id)
);
ALTER TABLE public.life_event_dates ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "life_event_dates_access_own" ON public.life_event_dates;
CREATE POLICY "life_event_dates_access_own" ON public.life_event_dates FOR ALL TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE TABLE IF NOT EXISTS public.life_event_categories (
    id text NOT NULL, user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    group_code text NOT NULL CHECK (group_code IN ('VENUE', 'FOOD', 'CLOTHING', 'PHOTOGRAPHY', 'DECORATION', 'TRAVEL', 'CEREMONY', 'OTHER')),
    name text NOT NULL, is_custom boolean NOT NULL DEFAULT false, sort_order integer NOT NULL DEFAULT 0,
    archived boolean NOT NULL DEFAULT false, created_at bigint NOT NULL, updated_at bigint NOT NULL, PRIMARY KEY (id, user_id)
);
ALTER TABLE public.life_event_categories ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "life_event_categories_access_own" ON public.life_event_categories;
CREATE POLICY "life_event_categories_access_own" ON public.life_event_categories FOR ALL TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE UNIQUE INDEX IF NOT EXISTS life_event_categories_unique_name ON public.life_event_categories (user_id, group_code, lower(trim(name)));

CREATE TABLE IF NOT EXISTS public.life_event_category_budgets (
    id text NOT NULL, user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, event_id text NOT NULL,
    category_id text NOT NULL, allocated_minor bigint NOT NULL DEFAULT 0 CHECK (allocated_minor >= 0), notes text,
    created_at bigint NOT NULL, updated_at bigint NOT NULL, PRIMARY KEY (id, user_id), UNIQUE (user_id, event_id, category_id)
);
ALTER TABLE public.life_event_category_budgets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "life_event_category_budgets_access_own" ON public.life_event_category_budgets;
CREATE POLICY "life_event_category_budgets_access_own" ON public.life_event_category_budgets FOR ALL TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE TABLE IF NOT EXISTS public.life_event_vendors (
    id text NOT NULL, user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, event_id text NOT NULL,
    name text NOT NULL, category_id text, contact_number text, location text,
    quoted_minor bigint NOT NULL DEFAULT 0 CHECK (quoted_minor >= 0), agreed_minor bigint NOT NULL DEFAULT 0 CHECK (agreed_minor >= 0),
    due_date text, agreement_notes text, rating integer CHECK (rating IS NULL OR rating BETWEEN 1 AND 5),
    created_at bigint NOT NULL, updated_at bigint NOT NULL, deleted_at bigint, PRIMARY KEY (id, user_id)
);
ALTER TABLE public.life_event_vendors ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "life_event_vendors_access_own" ON public.life_event_vendors;
CREATE POLICY "life_event_vendors_access_own" ON public.life_event_vendors FOR ALL TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE TABLE IF NOT EXISTS public.life_event_expenses (
    id text NOT NULL, user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, event_id text NOT NULL,
    category_id text NOT NULL, vendor_id text, title text NOT NULL,
    estimated_minor bigint NOT NULL DEFAULT 0 CHECK (estimated_minor >= 0), agreed_minor bigint NOT NULL DEFAULT 0 CHECK (agreed_minor >= 0),
    status text NOT NULL DEFAULT 'PLANNED' CHECK (status IN ('PLANNED', 'QUOTED', 'ADVANCE_PAID', 'PARTIALLY_PAID', 'FULLY_PAID', 'CANCELLED', 'REFUNDED')),
    expense_date text, due_date text, payment_method text, payment_account_id text, invoice_number text, notes text,
    is_actual boolean NOT NULL DEFAULT false, created_at bigint NOT NULL, updated_at bigint NOT NULL, deleted_at bigint, PRIMARY KEY (id, user_id)
);
ALTER TABLE public.life_event_expenses ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "life_event_expenses_access_own" ON public.life_event_expenses;
CREATE POLICY "life_event_expenses_access_own" ON public.life_event_expenses FOR ALL TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE TABLE IF NOT EXISTS public.life_event_payments (
    id text NOT NULL, user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, event_id text NOT NULL,
    expense_id text NOT NULL, txn_id text,
    payment_kind text NOT NULL CHECK (payment_kind IN ('ADVANCE', 'INSTALLMENT', 'FINAL', 'REFUND')),
    amount_minor bigint NOT NULL CHECK (amount_minor > 0), payment_date text NOT NULL,
    payment_method text, account_id text, reference_note text,
    created_at bigint NOT NULL, updated_at bigint NOT NULL, deleted_at bigint, PRIMARY KEY (id, user_id)
);
ALTER TABLE public.life_event_payments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "life_event_payments_access_own" ON public.life_event_payments;
CREATE POLICY "life_event_payments_access_own" ON public.life_event_payments FOR ALL TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE TABLE IF NOT EXISTS public.life_event_contributions (
    id text NOT NULL, user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, event_id text NOT NULL,
    contributor_name text NOT NULL, relationship_label text,
    expected_minor bigint NOT NULL DEFAULT 0 CHECK (expected_minor >= 0), received_minor bigint NOT NULL DEFAULT 0 CHECK (received_minor >= 0),
    contribution_date text, method text, account_id text, txn_id text,
    status text NOT NULL DEFAULT 'EXPECTED' CHECK (status IN ('EXPECTED', 'PARTIAL', 'RECEIVED', 'WAIVED')),
    notes text, created_at bigint NOT NULL, updated_at bigint NOT NULL, deleted_at bigint, PRIMARY KEY (id, user_id)
);
ALTER TABLE public.life_event_contributions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "life_event_contributions_access_own" ON public.life_event_contributions;
CREATE POLICY "life_event_contributions_access_own" ON public.life_event_contributions FOR ALL TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE TABLE IF NOT EXISTS public.life_event_savings_allocations (
    id text NOT NULL, user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, event_id text NOT NULL,
    month text NOT NULL, planned_minor bigint NOT NULL DEFAULT 0 CHECK (planned_minor >= 0),
    actual_saved_minor bigint NOT NULL DEFAULT 0 CHECK (actual_saved_minor >= 0),
    from_account_id text, to_account_id text, goal_id text, txn_id text, allocation_date text, notes text,
    created_at bigint NOT NULL, updated_at bigint NOT NULL, deleted_at bigint, PRIMARY KEY (id, user_id)
);
ALTER TABLE public.life_event_savings_allocations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "life_event_savings_allocations_access_own" ON public.life_event_savings_allocations;
CREATE POLICY "life_event_savings_allocations_access_own" ON public.life_event_savings_allocations FOR ALL TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE TABLE IF NOT EXISTS public.life_event_funding_scenarios (
    id text NOT NULL, user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, event_id text NOT NULL,
    name text NOT NULL, personal_savings_minor bigint NOT NULL DEFAULT 0 CHECK (personal_savings_minor >= 0),
    monthly_savings_minor bigint NOT NULL DEFAULT 0 CHECK (monthly_savings_minor >= 0), saving_months integer NOT NULL DEFAULT 0 CHECK (saving_months >= 0),
    confirmed_contributions_minor bigint NOT NULL DEFAULT 0 CHECK (confirmed_contributions_minor >= 0),
    eligible_cash_minor bigint NOT NULL DEFAULT 0 CHECK (eligible_cash_minor >= 0),
    loan_principal_minor bigint NOT NULL DEFAULT 0 CHECK (loan_principal_minor >= 0),
    other_funding_minor bigint NOT NULL DEFAULT 0 CHECK (other_funding_minor >= 0), other_funding_label text,
    notes text, is_selected boolean NOT NULL DEFAULT false,
    created_at bigint NOT NULL, updated_at bigint NOT NULL, deleted_at bigint, PRIMARY KEY (id, user_id)
);
ALTER TABLE public.life_event_funding_scenarios ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "life_event_funding_scenarios_access_own" ON public.life_event_funding_scenarios;
CREATE POLICY "life_event_funding_scenarios_access_own" ON public.life_event_funding_scenarios FOR ALL TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE TABLE IF NOT EXISTS public.life_event_loan_offers (
    id text NOT NULL, user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, event_id text NOT NULL,
    lender_label text NOT NULL, principal_minor bigint NOT NULL CHECK (principal_minor > 0),
    annual_rate_bps integer NOT NULL DEFAULT 0 CHECK (annual_rate_bps >= 0), tenure_months integer NOT NULL CHECK (tenure_months > 0),
    processing_fee_minor bigint NOT NULL DEFAULT 0 CHECK (processing_fee_minor >= 0), gst_on_fee_bps integer NOT NULL DEFAULT 0 CHECK (gst_on_fee_bps >= 0),
    additional_charges_minor bigint NOT NULL DEFAULT 0 CHECK (additional_charges_minor >= 0),
    repayment_method text NOT NULL DEFAULT 'REDUCING_BALANCE' CHECK (repayment_method IN ('REDUCING_BALANCE', 'ZERO_INTEREST')),
    first_payment_date text, notes text, created_at bigint NOT NULL, updated_at bigint NOT NULL, deleted_at bigint, PRIMARY KEY (id, user_id)
);
ALTER TABLE public.life_event_loan_offers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "life_event_loan_offers_access_own" ON public.life_event_loan_offers;
CREATE POLICY "life_event_loan_offers_access_own" ON public.life_event_loan_offers FOR ALL TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE TABLE IF NOT EXISTS public.life_event_attachments (
    id text NOT NULL, user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, event_id text NOT NULL,
    expense_id text, vendor_id text, file_name text NOT NULL,
    mime_type text NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
    byte_size bigint NOT NULL CHECK (byte_size > 0 AND byte_size <= 10485760),
    storage_path text, local_uri text, created_at bigint NOT NULL, deleted_at bigint, PRIMARY KEY (id, user_id)
);
ALTER TABLE public.life_event_attachments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "life_event_attachments_access_own" ON public.life_event_attachments;
CREATE POLICY "life_event_attachments_access_own" ON public.life_event_attachments FOR ALL TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('event-attachments', 'event-attachments', false, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 10485760, allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

DROP POLICY IF EXISTS "event_attachments_select_own" ON storage.objects;
CREATE POLICY "event_attachments_select_own" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'event-attachments' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);
DROP POLICY IF EXISTS "event_attachments_insert_own" ON storage.objects;
CREATE POLICY "event_attachments_insert_own" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'event-attachments' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);
DROP POLICY IF EXISTS "event_attachments_delete_own" ON storage.objects;
CREATE POLICY "event_attachments_delete_own" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'event-attachments' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);

CREATE OR REPLACE FUNCTION public.delete_my_user_data() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_uid uuid := (SELECT auth.uid());
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION 'unauthorized' USING ERRCODE = '42501'; END IF;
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
    DELETE FROM public.profiles WHERE id = v_uid;
END;
$$;
REVOKE ALL ON FUNCTION public.delete_my_user_data() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_my_user_data() TO authenticated;
