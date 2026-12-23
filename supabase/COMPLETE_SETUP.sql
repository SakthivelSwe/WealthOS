-- ==============================================================================
-- WealthOS / Private Money OS: COMPLETE IDEMPOTENT SUPABASE SETUP
-- Safe to run on BOTH a brand-new Supabase project AND an existing database.
-- Zero destructive statements. Every user-owned table has strict RLS.
-- Includes:
--   1. Core backup, sync & AI usage tables + hardened quota RPC
--   2. Web <-> Android sync tables + v2 multi-bank / salary cycles / profiles
--   3. Schema parity columns & double-entry deduplication indexes
--   4. Hardened SECURITY DEFINER ledger & planning RPCs (with auth.uid() checks)
--   5. Life Events & Marriage Financial Planner (12 tables, indexes, bucket, RLS)
--   6. Atomic account cleanup RPC delete_my_user_data()
--   7. Idempotent Realtime publication registration
-- ==============================================================================

-- ============================================================
-- 1. CORE TABLES (profiles, backup_objects, sync_metadata, ai_usage)
-- ============================================================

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

-- profiles (PK is user_id)
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles for insert to authenticated
  with check ((select auth.uid()) = user_id);
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "profiles_delete_own" on public.profiles;
create policy "profiles_delete_own" on public.profiles for delete to authenticated
  using ((select auth.uid()) = user_id);

-- backup_objects
drop policy if exists "backup_select_own" on public.backup_objects;
create policy "backup_select_own" on public.backup_objects for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists "backup_insert_own" on public.backup_objects;
create policy "backup_insert_own" on public.backup_objects for insert to authenticated
  with check ((select auth.uid()) = user_id);
drop policy if exists "backup_update_own" on public.backup_objects;
create policy "backup_update_own" on public.backup_objects for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "backup_delete_own" on public.backup_objects;
create policy "backup_delete_own" on public.backup_objects for delete to authenticated
  using ((select auth.uid()) = user_id);

-- sync_metadata
drop policy if exists "sync_select_own" on public.sync_metadata;
create policy "sync_select_own" on public.sync_metadata for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists "sync_insert_own" on public.sync_metadata;
create policy "sync_insert_own" on public.sync_metadata for insert to authenticated
  with check ((select auth.uid()) = user_id);
drop policy if exists "sync_update_own" on public.sync_metadata;
create policy "sync_update_own" on public.sync_metadata for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "sync_delete_own" on public.sync_metadata;
create policy "sync_delete_own" on public.sync_metadata for delete to authenticated
  using ((select auth.uid()) = user_id);

-- ai_usage: users may read their own counters; only server-side code (service role) may write.
drop policy if exists "ai_usage_select_own" on public.ai_usage;
create policy "ai_usage_select_own" on public.ai_usage for select to authenticated
  using ((select auth.uid()) = user_id);

-- Private bucket for client-side-encrypted backups. Path convention: <user_id>/<file>.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('backups', 'backups', false, 52428800, array['application/octet-stream'])
on conflict (id) do update
  set public = false,
      file_size_limit = 52428800,
      allowed_mime_types = array['application/octet-stream'];

drop policy if exists "backups_objects_select_own" on storage.objects;
create policy "backups_objects_select_own" on storage.objects for select to authenticated
  using (bucket_id = 'backups' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "backups_objects_insert_own" on storage.objects;
create policy "backups_objects_insert_own" on storage.objects for insert to authenticated
  with check (bucket_id = 'backups' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "backups_objects_update_own" on storage.objects;
create policy "backups_objects_update_own" on storage.objects for update to authenticated
  using (bucket_id = 'backups' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'backups' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "backups_objects_delete_own" on storage.objects;
create policy "backups_objects_delete_own" on storage.objects for delete to authenticated
  using (bucket_id = 'backups' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ============================================================
-- 2. WEB <-> ANDROID SYNC TABLES
-- ============================================================

-- ACCOUNTS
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

-- CATEGORIES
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
alter table public.user_categories add column if not exists budget_limit_minor bigint;

-- TRANSACTIONS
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

-- JOURNAL ENTRIES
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

-- Partial unique indexes to prevent duplicate journal entries (F-02)
create unique index if not exists user_journal_entries_dedup_acct_idx
  on public.user_journal_entries (user_id, txn_id, account_id)
  where account_id is not null;
create unique index if not exists user_journal_entries_dedup_cat_idx
  on public.user_journal_entries (user_id, txn_id, category_id)
  where category_id is not null and account_id is null;

-- GOALS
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

-- DEBTS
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

-- CHIT FUNDS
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

-- RECURRING TRANSACTIONS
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
  auto_post boolean not null default false,
  created_at bigint not null,
  updated_at bigint not null,
  primary key (id, user_id)
);
create index if not exists user_recurring_user_idx on public.user_recurring_transactions (user_id);
alter table public.user_recurring_transactions add column if not exists auto_post boolean not null default false;

-- BUDGETS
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

-- USER SETTINGS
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

-- NOTIFICATIONS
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

-- RLS for core sync tables (idempotent)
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
    execute format('drop policy if exists "%s_select_own" on public.%I', t, t);
    execute format('create policy "%s_select_own" on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t, t);
    execute format('drop policy if exists "%s_insert_own" on public.%I', t, t);
    execute format('create policy "%s_insert_own" on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t, t);
    execute format('drop policy if exists "%s_update_own" on public.%I', t, t);
    execute format('create policy "%s_update_own" on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t, t);
    execute format('drop policy if exists "%s_delete_own" on public.%I', t, t);
    execute format('create policy "%s_delete_own" on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t, t);
  end loop;
end
$$;

drop policy if exists "user_settings_select_own" on public.user_settings;
create policy "user_settings_select_own" on public.user_settings for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "user_settings_insert_own" on public.user_settings;
create policy "user_settings_insert_own" on public.user_settings for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "user_settings_update_own" on public.user_settings;
create policy "user_settings_update_own" on public.user_settings for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "user_settings_delete_own" on public.user_settings;
create policy "user_settings_delete_own" on public.user_settings for delete to authenticated using ((select auth.uid()) = user_id);

-- ============================================================
-- 3. MONTHLY SALARY / INCOME PLANNING
-- ============================================================

create table if not exists public.user_monthly_plans (
    id                              text        not null,
    user_id                         uuid        not null references auth.users(id) on delete cascade,
    month                           text        not null,
    currency                        text        not null default 'INR',
    status                          text        not null default 'DRAFT'
                                        check (status in ('DRAFT','ACTIVE','CLOSED')),
    confirmed_income_minor          bigint      not null default 0,
    estimated_income_minor          bigint      not null default 0,
    income_source                   text,
    income_received_date            text,
    needs_pct                       integer     not null default 50,
    wants_pct                       integer     not null default 30,
    savings_pct                     integer     not null default 20,
    committed_bills_minor           bigint      not null default 0,
    committed_debt_payments_minor   bigint      not null default 0,
    committed_savings_minor         bigint      not null default 0,
    buffer_pct                      integer     not null default 5,
    notes                           text,
    created_at                      bigint      not null,
    updated_at                      bigint      not null,
    primary key (id, user_id),
    unique (user_id, month)
);

alter table public.user_monthly_plans enable row level security;

drop policy if exists "Users see own monthly plans" on public.user_monthly_plans;
create policy "Users see own monthly plans"
    on public.user_monthly_plans for all to authenticated
    using ((select auth.uid()) = user_id)
    with check ((select auth.uid()) = user_id);

create index if not exists user_monthly_plans_month_idx
    on public.user_monthly_plans (user_id, month desc);

do $$
begin
    if not exists (
        select 1 from pg_constraint
        where conrelid = 'public.user_monthly_plans'::regclass
          and conname = 'user_monthly_plans_pct_bounds'
    ) then
        alter table public.user_monthly_plans add constraint user_monthly_plans_pct_bounds check (
            needs_pct >= 0 and wants_pct >= 0 and savings_pct >= 0
            and (needs_pct + wants_pct + savings_pct) <= 100
            and buffer_pct >= 0 and buffer_pct <= 100
            and confirmed_income_minor >= 0 and estimated_income_minor >= 0
            and committed_bills_minor >= 0 and committed_debt_payments_minor >= 0
            and committed_savings_minor >= 0
        ) not valid;
    end if;
end $$;

-- ============================================================
-- 4. WEALTHOS V2 EXTENSIONS (multi-bank, salary cycles, profiles, sinking funds, rules, mandates)
-- ============================================================

alter table public.user_transactions add column if not exists jar_bucket text;
alter table public.user_transactions add column if not exists spend_emotion_tag text
    check (spend_emotion_tag in ('NEED', 'PLANNED_WANT', 'REGRET_LEAK', 'UNPLANNED_TRANSFER', 'INCOME', 'UNCATEGORISED') or spend_emotion_tag is null);
alter table public.user_transactions add column if not exists payment_rail text
    check (payment_rail in ('UPI_P2M', 'UPI_P2A', 'UPI_AUTOPAY', 'IMPS_NEFT_RTGS', 'NON_UPI') or payment_rail is null);
alter table public.user_transactions add column if not exists rrn text;
alter table public.user_transactions add column if not exists counterparty_name text;
alter table public.user_transactions add column if not exists vpa text;
alter table public.user_transactions add column if not exists import_batch_id text;
alter table public.user_transactions add column if not exists user_overridden boolean not null default false;
alter table public.user_transactions add column if not exists is_recurring_mandate boolean not null default false;

create unique index if not exists user_txn_unique_rrn
    on public.user_transactions (user_id, rrn)
    where rrn is not null;

alter table public.user_accounts add column if not exists account_role text
    check (account_role in ('INCOME_VAULT', 'DAILY_UPI_SPEND', 'EMERGENCY_RESERVE', 'WEALTH_PORTFOLIO', 'LIABILITY_LOAN') or account_role is null);
alter table public.user_accounts add column if not exists bank_name text;
alter table public.user_accounts add column if not exists interest_rate_percent_bps integer default 0;
alter table public.user_accounts add column if not exists monthly_emi_paise bigint default 0;
alter table public.user_accounts add column if not exists outstanding_paise bigint default 0;
alter table public.user_accounts add column if not exists is_bnpl boolean not null default false;

create table if not exists public.salary_cycles (
    id                          text        not null,
    user_id                     uuid        not null references auth.users(id) on delete cascade,
    cycle_start_date            text        not null,
    salary_paise                bigint      not null check (salary_paise >= 0),
    baseline_paise              bigint      not null check (baseline_paise >= 0),
    emi_paise                   bigint      not null default 0 check (emi_paise >= 0),
    framework                   text        not null check (framework in ('SIX_JAR', 'THREE_BOX', 'FIFTY_THIRTY_TWENTY', 'CUSTOM')),
    jar_amounts                 jsonb       not null default '{}'::jsonb,
    days_in_cycle               integer     not null check (days_in_cycle > 0),
    daily_safe_upi_paise        bigint      not null default 0,
    net_worth_snapshot_paise    bigint,
    checklist_state             jsonb       not null default '{}'::jsonb,
    created_at                  bigint      not null,
    primary key (id, user_id),
    unique (user_id, cycle_start_date)
);
alter table public.salary_cycles enable row level security;
drop policy if exists "salary_cycles_access_own" on public.salary_cycles;
create policy "salary_cycles_access_own" on public.salary_cycles for all to authenticated
    using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create index if not exists salary_cycles_user_date_idx on public.salary_cycles (user_id, cycle_start_date desc);

create table if not exists public.user_financial_profiles (
    user_id                     uuid        primary key references auth.users(id) on delete cascade,
    income_schedule_type        text        not null default 'VARIABLE_WINDOW' check (income_schedule_type in ('VARIABLE_WINDOW', 'FIXED_DATE', 'IRREGULAR')),
    payday_window_start_day     integer     not null default 2 check (payday_window_start_day between 1 and 31),
    payday_window_end_day       integer     not null default 5 check (payday_window_end_day between 1 and 31),
    expected_salary_min_paise   bigint,
    expected_salary_max_paise   bigint,
    fixed_baseline_paise        bigint,
    baseline_method             text        not null default 'ESTIMATE_55_PERCENT' check (baseline_method in ('USER_ENTERED', 'HISTORY_MEDIAN', 'ESTIMATE_55_PERCENT')),
    lifestyle_creep_lock        boolean     not null default true,
    needs_buffer_paise          bigint      not null default 150000,
    allocation_framework        text        not null default 'SIX_JAR' check (allocation_framework in ('SIX_JAR', 'THREE_BOX', 'FIFTY_THIRTY_TWENTY', 'CUSTOM')),
    custom_bps                  jsonb,
    play_to_long_term_shift     boolean     not null default false,
    upi_needs_allowance_paise   bigint      not null default 0,
    emergency_target_months     integer     not null default 7 check (emergency_target_months between 1 and 36),
    survival_threshold_paise    bigint,
    small_scan_threshold_paise  bigint      not null default 20000,
    ego_check_threshold_paise   bigint      not null default 200000,
    cooldown_hours              integer     not null default 48,
    currency                    text        not null default 'INR',
    locale                      text        not null default 'en-IN',
    timezone                    text        not null default 'Asia/Kolkata',
    language                    text        not null default 'en' check (language in ('en', 'ta')),
    updated_at                  bigint      not null default 0
);
alter table public.user_financial_profiles enable row level security;
drop policy if exists "user_financial_profiles_access_own" on public.user_financial_profiles;
create policy "user_financial_profiles_access_own" on public.user_financial_profiles for all to authenticated
    using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create table if not exists public.sinking_funds (
    id                          text        not null,
    user_id                     uuid        not null references auth.users(id) on delete cascade,
    name                        text        not null,
    target_paise                bigint      not null check (target_paise > 0),
    current_paise               bigint      not null default 0,
    target_date                 text        not null,
    monthly_allocation_paise    bigint      not null default 0,
    archived                    boolean     not null default false,
    created_at                  bigint      not null,
    updated_at                  bigint      not null,
    primary key (id, user_id)
);
alter table public.sinking_funds enable row level security;
drop policy if exists "sinking_funds_access_own" on public.sinking_funds;
create policy "sinking_funds_access_own" on public.sinking_funds for all to authenticated
    using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create index if not exists sinking_funds_user_idx on public.sinking_funds (user_id);

create table if not exists public.merchant_rules (
    id                          text        not null,
    user_id                     uuid        not null references auth.users(id) on delete cascade,
    merchant_pattern            text        not null,
    category_id                 text,
    jar_bucket                  text,
    spend_emotion_tag           text,
    is_recurring_mandate        boolean     not null default false,
    created_at                  bigint      not null,
    primary key (id, user_id)
);
alter table public.merchant_rules enable row level security;
drop policy if exists "merchant_rules_access_own" on public.merchant_rules;
create policy "merchant_rules_access_own" on public.merchant_rules for all to authenticated
    using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create index if not exists merchant_rules_user_idx on public.merchant_rules (user_id);

create table if not exists public.mandates (
    id                          text        not null,
    user_id                     uuid        not null references auth.users(id) on delete cascade,
    merchant_name               text        not null,
    amount_paise                bigint      not null check (amount_paise >= 0),
    frequency                   text        not null default 'MONTHLY' check (frequency in ('DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY')),
    next_deduction_date         text        not null,
    account_id                  text,
    payment_rail                text        not null default 'UPI_AUTOPAY',
    active                      boolean     not null default true,
    created_at                  bigint      not null,
    updated_at                  bigint      not null,
    primary key (id, user_id)
);
alter table public.mandates enable row level security;
drop policy if exists "mandates_access_own" on public.mandates;
create policy "mandates_access_own" on public.mandates for all to authenticated
    using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create index if not exists mandates_user_idx on public.mandates (user_id);

do $$
begin
    if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'flyway_schema_history') then
        execute 'alter table public.flyway_schema_history enable row level security';
    end if;
end $$;

-- ============================================================
-- 5. HARDENED SECURITY DEFINER RPCs
-- ============================================================

create or replace function public.consume_ai_quota(p_user uuid, p_limit integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
    new_count integer;
    v_day date := (now() at time zone 'Asia/Kolkata')::date;
begin
    if p_user is null or p_limit is null or p_limit < 0 then
        return false;
    end if;

    insert into public.ai_usage (user_id, day, request_count)
    values (p_user, v_day, 1)
    on conflict (user_id, day)
    do update set request_count = public.ai_usage.request_count + 1
    returning request_count into new_count;

    if new_count > p_limit then
        update public.ai_usage set request_count = p_limit where user_id = p_user and day = v_day;
        return false;
    end if;
    return true;
end;
$$;
revoke all on function public.consume_ai_quota(uuid, integer) from public, anon, authenticated;
grant execute on function public.consume_ai_quota(uuid, integer) to service_role;

create or replace function public.replace_journal_entries(
    p_user_id uuid,
    p_txn_id  text,
    p_entries jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_uid uuid := (select auth.uid());
    v_sum numeric;
    v_has_null_leg boolean;
begin
    if v_uid is null or p_user_id is distinct from v_uid then
        raise exception 'forbidden: caller does not match p_user_id' using errcode = '42501';
    end if;
    if p_txn_id is null or length(trim(p_txn_id)) = 0 then
        raise exception 'invalid p_txn_id' using errcode = '22023';
    end if;
    if p_entries is null or jsonb_typeof(p_entries) <> 'array' then
        raise exception 'p_entries must be a JSON array' using errcode = '22023';
    end if;
    if not exists (
        select 1 from public.user_transactions t
        where t.user_id = p_user_id and t.id = p_txn_id and t.deleted_at is null
    ) then
        raise exception 'transaction not found or deleted' using errcode = '22023';
    end if;
    if jsonb_array_length(p_entries) > 0 then
        select
            coalesce(sum((e->>'amount_minor')::numeric), 0),
            bool_or(nullif(e->>'account_id', '') is null and nullif(e->>'category_id', '') is null)
        into v_sum, v_has_null_leg
        from jsonb_array_elements(p_entries) as e;
        if v_has_null_leg then
            raise exception 'each journal entry must target an account_id or category_id' using errcode = '22023';
        end if;
        if v_sum <> 0 then
            raise exception 'journal entries must balance to zero (sum=%)', v_sum using errcode = '22023';
        end if;
    end if;
    delete from public.user_journal_entries where user_id = p_user_id and txn_id = p_txn_id;
    if jsonb_array_length(p_entries) > 0 then
        insert into public.user_journal_entries (user_id, txn_id, account_id, category_id, amount_minor)
        select
            p_user_id,
            p_txn_id,
            nullif(entry->>'account_id', '')::text,
            nullif(entry->>'category_id', '')::text,
            (entry->>'amount_minor')::bigint
        from jsonb_array_elements(p_entries) as entry;
    end if;
end;
$$;
revoke all on function public.replace_journal_entries(uuid, text, jsonb) from public, anon;
grant execute on function public.replace_journal_entries(uuid, text, jsonb) to authenticated;

create or replace function public.get_account_balance_totals(p_user_id uuid)
returns table(
    account_id      text,
    opening_balance bigint,
    journal_delta   bigint,
    current_balance bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
    v_uid uuid := (select auth.uid());
begin
    if v_uid is null or p_user_id is distinct from v_uid then
        raise exception 'forbidden: caller does not match p_user_id' using errcode = '42501';
    end if;
    return query
    select
        a.id,
        a.opening_balance_minor,
        coalesce(sum(case when t.id is not null then je.amount_minor::numeric else 0 end), 0)::bigint,
        (a.opening_balance_minor::numeric + coalesce(sum(case when t.id is not null then je.amount_minor::numeric else 0 end), 0))::bigint
    from public.user_accounts a
    left join public.user_journal_entries je on je.user_id = a.user_id and je.account_id = a.id
    left join public.user_transactions t on t.user_id = je.user_id and t.id = je.txn_id and t.deleted_at is null
    where a.user_id = p_user_id
    group by a.id, a.opening_balance_minor;
end;
$$;
revoke all on function public.get_account_balance_totals(uuid) from public, anon;
grant execute on function public.get_account_balance_totals(uuid) to authenticated;

create or replace function public.get_period_totals(
    p_user_id   uuid,
    p_from_date text,
    p_to_date   text
)
returns table(
    txn_type    text,
    total_minor bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
    v_uid uuid := (select auth.uid());
begin
    if v_uid is null or p_user_id is distinct from v_uid then
        raise exception 'forbidden: caller does not match p_user_id' using errcode = '42501';
    end if;
    if p_from_date is null or p_to_date is null
       or p_from_date !~ '^\d{4}-\d{2}-\d{2}$'
       or p_to_date !~ '^\d{4}-\d{2}-\d{2}$' then
        raise exception 'from_date and to_date must be YYYY-MM-DD' using errcode = '22023';
    end if;
    return query
    select
        t.type::text,
        coalesce(sum(t.amount_minor::numeric), 0)::bigint
    from public.user_transactions t
    where t.user_id = p_user_id
      and t.deleted_at is null
      and t.local_date >= p_from_date
      and t.local_date <= p_to_date
    group by t.type;
end;
$$;
revoke all on function public.get_period_totals(uuid, text, text) from public, anon;
grant execute on function public.get_period_totals(uuid, text, text) to authenticated;

create or replace function public.get_safe_to_spend(
    p_user_id uuid,
    p_month   text
)
returns table(
    confirmed_income_minor      bigint,
    actual_expense_minor        bigint,
    committed_obligations_minor bigint,
    buffer_minor                bigint,
    safe_to_spend_minor         bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
    v_uid uuid := (select auth.uid());
    v_from text;
    v_to text;
begin
    if v_uid is null or p_user_id is distinct from v_uid then
        raise exception 'forbidden: caller does not match p_user_id' using errcode = '42501';
    end if;
    if p_month is null or p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' then
        raise exception 'p_month must be YYYY-MM' using errcode = '22023';
    end if;
    v_from := p_month || '-01';
    v_to := to_char((date_trunc('month', to_date(v_from, 'YYYY-MM-DD')) + interval '1 month - 1 day')::date, 'YYYY-MM-DD');
    return query
    with plan as (
        select
            ump.confirmed_income_minor,
            (ump.committed_bills_minor::numeric + ump.committed_debt_payments_minor::numeric + ump.committed_savings_minor::numeric) as total_committed,
            ump.buffer_pct
        from public.user_monthly_plans ump
        where ump.user_id = p_user_id and ump.month = p_month
        limit 1
    ),
    expenses as (
        select coalesce(sum(t.amount_minor::numeric), 0) as total_expense
        from public.user_transactions t
        where t.user_id = p_user_id
          and t.type = 'EXPENSE'
          and t.deleted_at is null
          and t.local_date >= v_from
          and t.local_date <= v_to
    ),
    calc as (
        select
            coalesce(plan.confirmed_income_minor, 0)::numeric as inc,
            expenses.total_expense::numeric as exp,
            coalesce(plan.total_committed, 0)::numeric as comm,
            coalesce(round((plan.confirmed_income_minor::numeric * plan.buffer_pct::numeric) / 100.0), 0) as buf
        from expenses
        left join plan on true
    )
    select
        calc.inc::bigint,
        calc.exp::bigint,
        calc.comm::bigint,
        calc.buf::bigint,
        greatest(0::numeric, calc.inc - calc.exp - calc.comm - calc.buf)::bigint
    from calc;
end;
$$;
revoke all on function public.get_safe_to_spend(uuid, text) from public, anon;
grant execute on function public.get_safe_to_spend(uuid, text) to authenticated;

-- ============================================================
-- 6. LIFE EVENTS & MARRIAGE FINANCIAL PLANNER (12 tables + private bucket)
-- ============================================================

create table if not exists public.life_events (
    id                                      text        not null,
    user_id                                 uuid        not null references auth.users(id) on delete cascade,
    event_type                              text        not null check (event_type in ('MARRIAGE', 'HOME_PURCHASE', 'VEHICLE_PURCHASE', 'EDUCATION', 'EMERGENCY_FUND', 'FAMILY_FUNCTION', 'TRAVEL', 'OTHER')),
    name                                    text        not null,
    primary_date                            text,
    city                                    text,
    venue                                   text,
    currency                                text        not null default 'INR',
    estimated_budget_minor                  bigint      not null default 0 check (estimated_budget_minor >= 0),
    personal_savings_minor                  bigint      not null default 0 check (personal_savings_minor >= 0),
    monthly_saving_capacity_minor           bigint      not null default 0 check (monthly_saving_capacity_minor >= 0),
    family_contribution_expectation_minor   bigint      not null default 0 check (family_contribution_expectation_minor >= 0),
    additional_funding_req_minor            bigint      not null default 0 check (additional_funding_req_minor >= 0),
    notes                                   text,
    status                                  text        not null default 'ACTIVE' check (status in ('ACTIVE', 'ARCHIVED', 'COMPLETED')),
    linked_account_id                       text,
    linked_goal_id                          text,
    created_at                              bigint      not null,
    updated_at                              bigint      not null,
    deleted_at                              bigint,
    primary key (id, user_id)
);
alter table public.life_events enable row level security;
drop policy if exists "life_events_access_own" on public.life_events;
create policy "life_events_access_own" on public.life_events for all to authenticated
    using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create index if not exists life_events_user_status_idx on public.life_events (user_id, status, primary_date);

create table if not exists public.life_event_dates (
    id text not null, user_id uuid not null references auth.users(id) on delete cascade, event_id text not null,
    label text not null, event_date text not null, notes text, sort_order integer not null default 0,
    created_at bigint not null, updated_at bigint not null, deleted_at bigint, primary key (id, user_id)
);
alter table public.life_event_dates enable row level security;
drop policy if exists "life_event_dates_access_own" on public.life_event_dates;
create policy "life_event_dates_access_own" on public.life_event_dates for all to authenticated
    using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create index if not exists life_event_dates_event_idx on public.life_event_dates (user_id, event_id, event_date);

create table if not exists public.life_event_categories (
    id text not null, user_id uuid not null references auth.users(id) on delete cascade,
    group_code text not null check (group_code in ('VENUE', 'FOOD', 'CLOTHING', 'PHOTOGRAPHY', 'DECORATION', 'TRAVEL', 'CEREMONY', 'OTHER')),
    name text not null, is_custom boolean not null default false, sort_order integer not null default 0,
    archived boolean not null default false, created_at bigint not null, updated_at bigint not null, primary key (id, user_id)
);
alter table public.life_event_categories enable row level security;
drop policy if exists "life_event_categories_access_own" on public.life_event_categories;
create policy "life_event_categories_access_own" on public.life_event_categories for all to authenticated
    using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create unique index if not exists life_event_categories_unique_name
    on public.life_event_categories (user_id, group_code, lower(trim(name)));

create table if not exists public.life_event_category_budgets (
    id text not null, user_id uuid not null references auth.users(id) on delete cascade, event_id text not null,
    category_id text not null, allocated_minor bigint not null default 0 check (allocated_minor >= 0), notes text,
    created_at bigint not null, updated_at bigint not null, primary key (id, user_id), unique (user_id, event_id, category_id)
);
alter table public.life_event_category_budgets enable row level security;
drop policy if exists "life_event_category_budgets_access_own" on public.life_event_category_budgets;
create policy "life_event_category_budgets_access_own" on public.life_event_category_budgets for all to authenticated
    using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create index if not exists life_event_cat_budgets_event_idx on public.life_event_category_budgets (user_id, event_id);

create table if not exists public.life_event_vendors (
    id text not null, user_id uuid not null references auth.users(id) on delete cascade, event_id text not null,
    name text not null, category_id text, contact_number text, location text,
    quoted_minor bigint not null default 0 check (quoted_minor >= 0), agreed_minor bigint not null default 0 check (agreed_minor >= 0),
    due_date text, agreement_notes text, rating integer check (rating is null or rating between 1 and 5),
    created_at bigint not null, updated_at bigint not null, deleted_at bigint, primary key (id, user_id)
);
alter table public.life_event_vendors enable row level security;
drop policy if exists "life_event_vendors_access_own" on public.life_event_vendors;
create policy "life_event_vendors_access_own" on public.life_event_vendors for all to authenticated
    using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create index if not exists life_event_vendors_event_idx on public.life_event_vendors (user_id, event_id);

create table if not exists public.life_event_expenses (
    id text not null, user_id uuid not null references auth.users(id) on delete cascade, event_id text not null,
    category_id text not null, vendor_id text, title text not null,
    estimated_minor bigint not null default 0 check (estimated_minor >= 0), agreed_minor bigint not null default 0 check (agreed_minor >= 0),
    status text not null default 'PLANNED' check (status in ('PLANNED', 'QUOTED', 'ADVANCE_PAID', 'PARTIALLY_PAID', 'FULLY_PAID', 'CANCELLED', 'REFUNDED')),
    expense_date text, due_date text, payment_method text, payment_account_id text, invoice_number text, notes text,
    is_actual boolean not null default false, created_at bigint not null, updated_at bigint not null, deleted_at bigint, primary key (id, user_id)
);
alter table public.life_event_expenses enable row level security;
drop policy if exists "life_event_expenses_access_own" on public.life_event_expenses;
create policy "life_event_expenses_access_own" on public.life_event_expenses for all to authenticated
    using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create index if not exists life_event_expenses_event_idx on public.life_event_expenses (user_id, event_id, due_date);

create table if not exists public.life_event_payments (
    id text not null, user_id uuid not null references auth.users(id) on delete cascade, event_id text not null,
    expense_id text not null, txn_id text,
    payment_kind text not null check (payment_kind in ('ADVANCE', 'INSTALLMENT', 'FINAL', 'REFUND')),
    amount_minor bigint not null check (amount_minor > 0), payment_date text not null,
    payment_method text, account_id text, reference_note text,
    created_at bigint not null, updated_at bigint not null, deleted_at bigint, primary key (id, user_id)
);
alter table public.life_event_payments enable row level security;
drop policy if exists "life_event_payments_access_own" on public.life_event_payments;
create policy "life_event_payments_access_own" on public.life_event_payments for all to authenticated
    using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create index if not exists life_event_payments_expense_idx on public.life_event_payments (user_id, event_id, expense_id);

create table if not exists public.life_event_contributions (
    id text not null, user_id uuid not null references auth.users(id) on delete cascade, event_id text not null,
    contributor_name text not null, relationship_label text,
    expected_minor bigint not null default 0 check (expected_minor >= 0), received_minor bigint not null default 0 check (received_minor >= 0),
    contribution_date text, method text, account_id text, txn_id text,
    status text not null default 'EXPECTED' check (status in ('EXPECTED', 'PARTIAL', 'RECEIVED', 'WAIVED')),
    notes text, created_at bigint not null, updated_at bigint not null, deleted_at bigint, primary key (id, user_id)
);
alter table public.life_event_contributions enable row level security;
drop policy if exists "life_event_contributions_access_own" on public.life_event_contributions;
create policy "life_event_contributions_access_own" on public.life_event_contributions for all to authenticated
    using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create index if not exists life_event_contributions_event_idx on public.life_event_contributions (user_id, event_id);

create table if not exists public.life_event_savings_allocations (
    id text not null, user_id uuid not null references auth.users(id) on delete cascade, event_id text not null,
    month text not null, planned_minor bigint not null default 0 check (planned_minor >= 0),
    actual_saved_minor bigint not null default 0 check (actual_saved_minor >= 0),
    from_account_id text, to_account_id text, goal_id text, txn_id text, allocation_date text, notes text,
    created_at bigint not null, updated_at bigint not null, deleted_at bigint, primary key (id, user_id)
);
alter table public.life_event_savings_allocations enable row level security;
drop policy if exists "life_event_savings_allocations_access_own" on public.life_event_savings_allocations;
create policy "life_event_savings_allocations_access_own" on public.life_event_savings_allocations for all to authenticated
    using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create index if not exists life_event_savings_event_idx on public.life_event_savings_allocations (user_id, event_id, month);

create table if not exists public.life_event_funding_scenarios (
    id text not null, user_id uuid not null references auth.users(id) on delete cascade, event_id text not null,
    name text not null, personal_savings_minor bigint not null default 0 check (personal_savings_minor >= 0),
    monthly_savings_minor bigint not null default 0 check (monthly_savings_minor >= 0), saving_months integer not null default 0 check (saving_months >= 0),
    confirmed_contributions_minor bigint not null default 0 check (confirmed_contributions_minor >= 0),
    eligible_cash_minor bigint not null default 0 check (eligible_cash_minor >= 0),
    loan_principal_minor bigint not null default 0 check (loan_principal_minor >= 0),
    other_funding_minor bigint not null default 0 check (other_funding_minor >= 0), other_funding_label text,
    notes text, is_selected boolean not null default false,
    created_at bigint not null, updated_at bigint not null, deleted_at bigint, primary key (id, user_id)
);
alter table public.life_event_funding_scenarios enable row level security;
drop policy if exists "life_event_funding_scenarios_access_own" on public.life_event_funding_scenarios;
create policy "life_event_funding_scenarios_access_own" on public.life_event_funding_scenarios for all to authenticated
    using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create index if not exists life_event_funding_event_idx on public.life_event_funding_scenarios (user_id, event_id);

create table if not exists public.life_event_loan_offers (
    id text not null, user_id uuid not null references auth.users(id) on delete cascade, event_id text not null,
    lender_label text not null, principal_minor bigint not null check (principal_minor > 0),
    annual_rate_bps integer not null default 0 check (annual_rate_bps >= 0), tenure_months integer not null check (tenure_months > 0),
    processing_fee_minor bigint not null default 0 check (processing_fee_minor >= 0), gst_on_fee_bps integer not null default 0 check (gst_on_fee_bps >= 0),
    additional_charges_minor bigint not null default 0 check (additional_charges_minor >= 0),
    repayment_method text not null default 'REDUCING_BALANCE' check (repayment_method in ('REDUCING_BALANCE', 'ZERO_INTEREST')),
    first_payment_date text, notes text, created_at bigint not null, updated_at bigint not null, deleted_at bigint, primary key (id, user_id)
);
alter table public.life_event_loan_offers enable row level security;
drop policy if exists "life_event_loan_offers_access_own" on public.life_event_loan_offers;
create policy "life_event_loan_offers_access_own" on public.life_event_loan_offers for all to authenticated
    using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create index if not exists life_event_loan_offers_event_idx on public.life_event_loan_offers (user_id, event_id);

create table if not exists public.life_event_attachments (
    id text not null, user_id uuid not null references auth.users(id) on delete cascade, event_id text not null,
    expense_id text, vendor_id text, file_name text not null,
    mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
    byte_size bigint not null check (byte_size > 0 and byte_size <= 10485760),
    storage_path text, local_uri text, created_at bigint not null, deleted_at bigint, primary key (id, user_id)
);
alter table public.life_event_attachments enable row level security;
drop policy if exists "life_event_attachments_access_own" on public.life_event_attachments;
create policy "life_event_attachments_access_own" on public.life_event_attachments for all to authenticated
    using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create index if not exists life_event_attachments_event_idx on public.life_event_attachments (user_id, event_id, expense_id);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('event-attachments', 'event-attachments', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update
  set public = false,
      file_size_limit = 10485760,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

drop policy if exists "event_attachments_select_own" on storage.objects;
create policy "event_attachments_select_own" on storage.objects for select to authenticated
    using (bucket_id = 'event-attachments' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "event_attachments_insert_own" on storage.objects;
create policy "event_attachments_insert_own" on storage.objects for insert to authenticated
    with check (bucket_id = 'event-attachments' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "event_attachments_delete_own" on storage.objects;
create policy "event_attachments_delete_own" on storage.objects for delete to authenticated
    using (bucket_id = 'event-attachments' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ============================================================
-- 6B. V2.1 ENHANCEMENTS (TOMBSTONES, RECURRING BILLS, NET WORTH, RECONCILIATION)
-- ============================================================

alter table public.user_recurring_transactions
    add column if not exists renewal_date text,
    add column if not exists reminder_days_before integer not null default 3,
    add column if not exists cancellation_notes text,
    add column if not exists archived boolean not null default false,
    add column if not exists last_amount_minor bigint,
    add column if not exists price_history jsonb not null default '[]'::jsonb,
    add column if not exists deleted_at bigint;

alter table public.user_accounts add column if not exists deleted_at bigint;
alter table public.user_categories add column if not exists updated_at bigint not null default 0;
alter table public.user_categories add column if not exists deleted_at bigint;
alter table public.user_goals add column if not exists deleted_at bigint;
alter table public.user_debts add column if not exists deleted_at bigint;
alter table public.user_chit_funds add column if not exists deleted_at bigint;
alter table public.user_budgets add column if not exists deleted_at bigint;
alter table public.user_monthly_plans add column if not exists deleted_at bigint;
alter table public.sinking_funds add column if not exists deleted_at bigint;
alter table public.mandates add column if not exists deleted_at bigint;
alter table public.merchant_rules add column if not exists updated_at bigint not null default 0;
alter table public.merchant_rules add column if not exists deleted_at bigint;

create table if not exists public.user_net_worth_valuations (
    id              text        not null,
    user_id         uuid        not null references auth.users(id) on delete cascade,
    account_id      text,
    asset_label     text        not null,
    asset_kind      text        not null default 'INVESTMENT'
                                check (asset_kind in ('INVESTMENT', 'FIXED_DEPOSIT', 'REAL_ESTATE', 'GOLD', 'RETIREMENT', 'LIABILITY', 'OTHER_ASSET')),
    valuation_minor bigint      not null default 0,
    currency        text        not null default 'INR' check (char_length(currency) = 3),
    valuation_date  text        not null,
    fx_rate_bps     bigint,
    notes           text,
    created_at      bigint      not null,
    updated_at      bigint      not null,
    deleted_at      bigint,
    primary key (id, user_id)
);
alter table public.user_net_worth_valuations enable row level security;
drop policy if exists "user_net_worth_valuations_access_own" on public.user_net_worth_valuations;
create policy "user_net_worth_valuations_access_own" on public.user_net_worth_valuations for all to authenticated
    using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create index if not exists user_nw_valuations_user_date_idx on public.user_net_worth_valuations (user_id, valuation_date desc);

create table if not exists public.user_reconciliation_sessions (
    id                      text    not null,
    user_id                 uuid    not null references auth.users(id) on delete cascade,
    account_id              text    not null,
    currency                text    not null default 'INR' check (char_length(currency) = 3),
    statement_start_date    text    not null,
    statement_end_date      text    not null,
    opening_balance_minor   bigint  not null default 0,
    statement_closing_minor bigint  not null default 0,
    ledger_closing_minor    bigint  not null default 0,
    status                  text    not null default 'UNRECONCILED'
                                    check (status in ('FULLY_RECONCILED', 'PARTIALLY_RECONCILED', 'UNRECONCILED')),
    matched_count           integer not null default 0 check (matched_count >= 0),
    unmatched_count         integer not null default 0 check (unmatched_count >= 0),
    duplicate_count         integer not null default 0 check (duplicate_count >= 0),
    import_batch_id         text,
    notes                   text,
    created_at              bigint  not null,
    updated_at              bigint  not null,
    deleted_at              bigint,
    primary key (id, user_id)
);
alter table public.user_reconciliation_sessions enable row level security;
drop policy if exists "user_reconciliation_sessions_access_own" on public.user_reconciliation_sessions;
create policy "user_reconciliation_sessions_access_own" on public.user_reconciliation_sessions for all to authenticated
    using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create index if not exists user_recon_sessions_user_idx on public.user_reconciliation_sessions (user_id, statement_end_date desc);

-- ============================================================
-- 7. ATOMIC ACCOUNT DELETION RPC (profiles PK is user_id)
-- ============================================================

create or replace function public.delete_my_user_data()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_uid uuid := (select auth.uid());
begin
    if v_uid is null then
        raise exception 'unauthorized' using errcode = '42501';
    end if;

    delete from public.user_reconciliation_sessions where user_id = v_uid;
    delete from public.user_net_worth_valuations where user_id = v_uid;
    delete from public.life_event_attachments where user_id = v_uid;
    delete from public.life_event_loan_offers where user_id = v_uid;
    delete from public.life_event_funding_scenarios where user_id = v_uid;
    delete from public.life_event_savings_allocations where user_id = v_uid;
    delete from public.life_event_contributions where user_id = v_uid;
    delete from public.life_event_payments where user_id = v_uid;
    delete from public.life_event_expenses where user_id = v_uid;
    delete from public.life_event_vendors where user_id = v_uid;
    delete from public.life_event_category_budgets where user_id = v_uid;
    delete from public.life_event_categories where user_id = v_uid;
    delete from public.life_event_dates where user_id = v_uid;
    delete from public.life_events where user_id = v_uid;
    delete from public.mandates where user_id = v_uid;
    delete from public.merchant_rules where user_id = v_uid;
    delete from public.sinking_funds where user_id = v_uid;
    delete from public.salary_cycles where user_id = v_uid;
    delete from public.user_financial_profiles where user_id = v_uid;
    delete from public.user_monthly_plans where user_id = v_uid;
    delete from public.user_notifications where user_id = v_uid;
    delete from public.user_journal_entries where user_id = v_uid;
    delete from public.user_transactions where user_id = v_uid;
    delete from public.user_budgets where user_id = v_uid;
    delete from public.user_recurring_transactions where user_id = v_uid;
    delete from public.user_chit_funds where user_id = v_uid;
    delete from public.user_debts where user_id = v_uid;
    delete from public.user_goals where user_id = v_uid;
    delete from public.user_accounts where user_id = v_uid;
    delete from public.user_categories where user_id = v_uid;
    delete from public.user_settings where user_id = v_uid;
    delete from public.backup_objects where user_id = v_uid;
    delete from public.sync_metadata where user_id = v_uid;
    delete from public.ai_usage where user_id = v_uid;
    delete from public.profiles where user_id = v_uid;
end;
$$;
revoke all on function public.delete_my_user_data() from public, anon;
grant execute on function public.delete_my_user_data() to authenticated;

-- ============================================================
-- 8. IDEMPOTENT REALTIME PUBLICATION REGISTRATION
-- ============================================================

do $$
declare
    tbl text;
begin
    foreach tbl in array array[
        'user_accounts',
        'user_categories',
        'user_transactions',
        'user_journal_entries',
        'user_goals',
        'user_debts',
        'user_chit_funds',
        'user_recurring_transactions',
        'user_budgets',
        'user_settings',
        'user_notifications',
        'salary_cycles',
        'user_financial_profiles',
        'user_monthly_plans',
        'sinking_funds',
        'merchant_rules',
        'mandates',
        'user_net_worth_valuations',
        'user_reconciliation_sessions',
        'life_events',
        'life_event_dates',
        'life_event_categories',
        'life_event_category_budgets',
        'life_event_vendors',
        'life_event_expenses',
        'life_event_payments',
        'life_event_contributions',
        'life_event_savings_allocations',
        'life_event_funding_scenarios',
        'life_event_loan_offers',
        'life_event_attachments'
    ]
    loop
        begin
            execute format('alter publication supabase_realtime add table public.%I', tbl);
        exception
            when duplicate_object then null;
            when undefined_object then null;
        end;
    end loop;
end $$;
