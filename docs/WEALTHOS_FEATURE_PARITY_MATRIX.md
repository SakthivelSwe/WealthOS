# WealthOS — Feature Parity Matrix (Web, Android, Supabase & Backup)

**Updated:** 2026-12-22  
**Baseline:** `audit/end-to-end-audit` + Planned Life Events & Marriage Planner Module

---

## 1. Existing Platform Parity

| Subsystem | Web (`wealthos-web`) | Android (`:app` + `:domain`) | Supabase Backend | `.wosenc` Backup | Parity Status |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **Double-Entry Ledger & Accounts** | `useData.tsx` + `validateBalancedJournal` | `LedgerRepository` + `JournalPosting` (Room v5) | `user_transactions`, `user_journal_entries`, `replace_journal_entries` RPC | Included (both) | **Full Parity** |
| **Zero-Float Minor-Unit Money** | `money.ts` (`BigInt` / `roundHalfUp`) | `Money.kt` (`Long` / `BigInteger`) | `bigint` columns + `numeric` SQL math | Integer minor units | **Full Parity** |
| **Bank Statement Import (CSV/TSV)** | `statementParser.ts` + `ImportStatementModal` | `StatementParser.kt` + `ImportViewModel` | Client-side parse → ledger batch | Imported txns included | **Full Parity** |
| **Authentication (Email/Password + OTP)** | `useAuth.tsx` + `LoginPage.tsx` | `SupabaseAuthService` + `SupabaseLoginSheet` | Supabase GoTrue | N/A | **Full Parity** |
| **Permanent Account Deletion** | `delete-account` Edge Function + `SettingsPage` | `delete-account` Edge Function + `PmosRoot` | `delete-account` + `delete_my_user_data()` | N/A | **Full Parity (Deploy Pending)** |
| **Monthly Plans & 50/30/20 / 6-Jar** | `PlansPage.tsx` + `allocation.ts` | `PlansScreen.kt` + `Allocation.kt` | `user_budgets`, `user_monthly_plans`, `salary_cycles` | Web full; Android partial | **Partial Sync Parity** |
| **SIP, Debt Payoff & Basic EMI** | `PlansPage` simulator tabs (`lib/*`) | `PlansScreen` + `:domain/planning/*` | Client deterministic math | Debts/Goals included | **Full Engine Parity** |
| **AI Coach & Categorizer** | `InsightsPage` -> `ai-analyze` / `ai-categorize` | `GeminiAIService` (local rule heuristics) | Deno Edge Functions -> Gemini | N/A | **Partial (Android Local Heuristic)** |
| **Encrypted `.wosenc` Backup** | `backupCrypto.ts` + `backupRestore.ts` | `CloudSyncService.kt` | Private `backups` Storage bucket | `WOSB` v1 envelope | **Aligned (Web exports extra tables)** |
| **Notifications & Reminders** | `NotificationsPage` (stored rows) | `NotificationHub` + `RecurringWorker` + `DailyCheckInWorker` | `user_notifications` | Not in backup | **Platform-Appropriate** |

---

## 2. Target Parity for New Modules (Phases 2–8)

| New Capability | Shared Domain (`:domain` & `src/lib`) | Web (`/life-events`) | Android (Compose) | Supabase (Migration + RLS) | `.wosenc` & Sync |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Life Events Core (`MARRIAGE`, `HOME_PURCHASE`, `VEHICLE`, `EDUCATION`, `EMERGENCY_FUND`, `FAMILY_FUNCTION`, `TRAVEL`, `OTHER`)** | `LifeEventPlanner` + test vectors | Full CRUD, archive, selector, countdown | Full CRUD, archive, selector, countdown | `life_events` + `life_event_dates` (RLS) | Synced + Backed up |
| **Event Categories (8 default groups + custom, deduplicated per user/event)** | Shared category taxonomy & budget aggregation | Category budget editor + custom category modal | Category budget editor + custom category sheet | `life_event_categories` + `life_event_category_budgets` (RLS) | Synced + Backed up |
| **Expenses & Partial Payment History (Ledger-Linked)** | Status machine (`PLANNED`..`REFUNDED`), overpayment & refund guards | Expense table, details drawer, add/edit/duplicate/delete, payment & refund modals | Expenses screen, details sheet, add/edit/pay/refund | `life_event_expenses` + `life_event_payments` + `txn_id` link | Synced + Backed up |
| **Vendor Directory & Quotation Savings** | Quoted vs Agreed vs Advance vs Outstanding math | Vendor directory, add/edit, linked expenses, quotation savings | Vendors screen, add/edit, linked expenses | `life_event_vendors` (RLS) | Synced + Backed up |
| **Family Contributions (Expected vs Received)** | Expected excluded from available cash; received reconciled only | Contributions table, status tracking, multiple entries per contributor | Contributions screen, add/receive/reconcile | `life_event_contributions` (RLS) | Synced + Backed up |
| **Monthly Savings Planner & Transfers** | Gap formula, zero/negative gap, past/changed dates, internal transfer exclusion | Monthly savings calendar, target vs actual, linked goal/account transfers | Savings screen, target setter, transfer recorder | `life_event_savings_allocations` (RLS) | Synced + Backed up |
| **Loan & Funding Simulator + Offer Comparison** | Exact reducing-balance EMI + processing fee + GST + schedule + affordability | Multi-source funding mix + side-by-side loan offer comparator | Loan Simulator & Offer Comparison screen | `life_event_funding_scenarios` + `life_event_loan_offers` | Synced + Backed up |
| **Budget vs Actual Reports & Exports** | Category planned/committed/paid/variance/utilization | Interactive report view + CSV + print-friendly PDF report | Reports screen + CSV share/export | Aggregated from persisted tables | N/A |
| **Receipts / Attachments** | File size & MIME allowlist validation | Private storage upload/download/delete (`event-attachments`) | App-private `FileProvider` storage + metadata | `life_event_attachments` + Storage RLS | Metadata synced |
| **Event Notifications & Optional AI Explanations** | Deterministic reminders & precomputed aggregate payload | Alerts + optional read-only AI variance/vendor summary | `NotificationHub` channels + reminders (privacy-masked) | `user_notifications` + `ai-analyze` extension | Deduplicated keys |
