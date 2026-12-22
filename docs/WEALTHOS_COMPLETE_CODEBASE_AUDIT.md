# WealthOS — Complete Codebase Audit

**Audit Date:** 2026-12-22  
**Repository:** `SakthivelSwe/WealthOS` (Branch: `audit/end-to-end-audit`, branched from `main` at `745b8d2`)  
**Live Web Deployment Inspected:** `https://wealthos-dw9.pages.dev/` and `https://wealthos-dw9.pages.dev/settings` (HTTP inspection)  
**Scope:** Kotlin Android (`:domain`, `:app`), React/TypeScript Web (`wealthos-web`), Supabase Backend (`migrations/`, `functions/`, `COMPLETE_SETUP.sql`), CI/CD (`.github/workflows/`), and Documentation (`docs/`).

---

## 1. Executive Summary & Live Deployment Verification

### 1.1 Repository vs. Live Deployment Alignment
- **Live Site (`https://wealthos-dw9.pages.dev/` & `/settings`)**:
  - HTTP `GET /` and `GET /settings` both return `HTTP 200` with `<title>WealthOS — Personal Finance OS</title>` and SPA bundle `/assets/index-C7xhinY-.js` (matching `wealthos-web/public/_redirects` SPA fallback `/* /index.html 200`).
  - **Deployment Drift Confirmed**: The live Cloudflare Pages site is currently serving the pre-audit `main` (`745b8d2`) bundle (`index-C7xhinY-.js`) and returns `Access-Control-Allow-Origin: *` without `Content-Security-Policy`, `Strict-Transport-Security`, `X-Frame-Options`, or `Permissions-Policy` headers. Those security headers exist on the local `audit/end-to-end-audit` branch (`wealthos-web/public/_headers`) and are built into `dist/_headers`, pending deployment.
  - **Browser Automation Status**: Live interactive DOM inspection via `chrome_devtools` could not connect because local Chrome remote debugging (`DevToolsActivePort`) was not active during this audit session. Static HTML/header verification and local Vite build verification succeeded.

### 1.2 Architectural State Overview
WealthOS is a dual-platform personal finance platform:
1. **Android (`:domain` + `:app`)**: Offline-first Jetpack Compose app backed by Room v5 + SQLCipher (`pmos.db`), Android Keystore key wrapping (`DatabaseKeyProvider`, `KeystoreKeyWrapper`), manual/on-launch two-way sync (`SupabaseSyncService`) across 8 tables, encrypted `.wosenc` snapshot backups (`CloudSyncService`), WorkManager recurring/check-in jobs, and pure-Kotlin deterministic financial engines in `:domain`.
2. **Web (`wealthos-web`)**: React 19 + TypeScript + Vite SPA backed by Supabase PostgreSQL (RLS-protected), `localStorage` fallback cache (`wealthos_v2_<uid>_*`), Realtime `postgres_changes`, `.wosenc` PBKDF2/AES-GCM encrypted backups (`backupCrypto.ts` + `backupRestore.ts`), and Deno Edge Functions (`ai-analyze`, `ai-categorize`, `delete-account`, `health`).

---

## 2. Inventory of Existing, Partial, and Missing Functionality

### 2.1 Existing Working Functionality
- **Double-Entry Financial Ledger**: Pure-Kotlin `JournalPosting` + `LedgerIntegrityValidator` and Web `validateBalancedJournal` + `replace_journal_entries` RPC enforce zero-sum journal legs per transaction (`SUM(amount_minor) = 0`).
- **Integer Minor-Unit Money Core**: `Money.kt` (`Long` + `Currency`), `money.ts` (`BigInt` / `roundHalfUp`), and `shared-test-vectors/` (`allocation.json`, `debt.json`, `emi.json`, `sip.json`, `parser/*.csv`).
- **Accounts & Balances**: Derived from `opening_balance_minor + SUM(non-deleted journal entries)`; segregated by currency and strategic account roles (`INCOME_VAULT`, `DAILY_UPI_SPEND`, `EMERGENCY_RESERVE`, `WEALTH_PORTFOLIO`, `LIABILITY_LOAN`).
- **Bank Statement Import**: RFC4180 CSV/TSV parsing, UPI narration decoding, RRN deduplication, Axis & HDFC shared test vectors, and bounded file reads (10 MB Android / safe text check Web).
- **Planning & Simulators**: 6-Jar / 3-Box / 50-30-20 allocation (`AllocationEngine` / `allocation.ts`), SIP projection (`SipProjection` / `sipProjection.ts`), Snowball/Avalanche debt payoff (`DebtPayoff` / `debtPayoff.ts`), basic EMI simulator (`EmiSimulator` / `emiSimulator.ts`), Cycle Forensics, Sinking Funds, Mandates, and Payday Wizard.
- **Encrypted Backup (`.wosenc`)**: Cross-platform `WOSB` v1 envelope (PBKDF2-HMAC-SHA256 100k + AES-GCM + AEAD metadata AAD) with camelCase/snake_case normalization (`backupRestore.ts`).
- **Security Hardening on `audit/end-to-end-audit`**: Fixed SQLCipher zero-key bug (`DatabaseFactory.kt`), `SECURITY DEFINER` IDOR in `20261210000001_security_integrity_hardening.sql`, Keystore-wrapped `AppSettings`, `AppLock` foreground idle + `FLAG_SECURE` default, `delete-account` Edge Function, and `public/_headers`.

### 2.2 Partially Implemented Functionality
- **EMI & Loan Simulator**: Supports basic principal, APR, and tenure, but lacks processing fees, GST on processing fees, additional charges, first payment date, full amortization schedule table/display, and side-by-side multi-offer loan comparison against monthly repayment capacity.
- **Cloud Sync Parity (Android ↔ Web)**: Android `SupabaseSyncService` syncs 8 core tables (`categories`, `accounts`, `transactions`, `journal_entries`, `goals`, `debts`, `chit_funds`, `recurring_transactions`) without pagination and skips `salary_cycles`, `sinking_funds`, `mandates`, `merchant_rules`, `user_monthly_plans`, `user_financial_profiles`, and `user_settings`.
- **Encrypted Backup Parity**: Android `CloudSyncService` exports 8 tables (omitting `budgets`, `settings`, `salary_cycles`, `sinking_funds`, etc. that Web `SettingsPage` exports).
- **AI Insights**: Edge Functions `ai-analyze` and `ai-categorize` exist and validate JSON schemas, while Android `GeminiAIService` primarily runs local regex/rule heuristics (`(Local Rule Heuristic)`) rather than calling authenticated Edge Functions or supporting Life Events explanations.
- **Notifications**: Android `NotificationHub` + `RecurringWorker` + `DailyCheckInWorker` handle nightly check-ins and recurring bills with `VISIBILITY_PRIVATE`, whereas Web notifications are passive stored rows without proactive budget/due-date alerts.

### 2.3 Missing Functionality
- **Life Events & Marriage Financial Planner Module**: Completely absent on Web (`/life-events`), Android Compose, Room (`AppDatabase` v5), Supabase PostgreSQL, `.wosenc` backups, and sync.
- **Loan & Funding Comparison Planner**: No multi-source funding gap comparison (personal savings + monthly savings + family contributions + optional personal loans) or side-by-side loan offer comparator.
- **Event Attachments / Receipts**: No receipt or vendor agreement attachment workflow on either Web or Android.
- **Budget vs Actual Event Reports**: No category-wise planned/committed/paid/variance reports or printable/PDF + CSV event reports.

---

## 3. Detailed Issues & Defect Register

| ID | Sev | File Path | Symbol / Component | Root Cause | Actual Impact | Recommended Correction | Regression Test Required |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- | :--- |
| **AUD-001** | **P0** | `wealthos-web/public/_headers`, `supabase/migrations/20261210000001_security_integrity_hardening.sql` | Live deployment drift vs branch | Hardening migration, `delete-account` Edge Function, and Cloudflare `_headers` exist on `audit/end-to-end-audit` only; live `wealthos-dw9.pages.dev` serves `main` (`745b8d2`). | Live site lacks CSP/HSTS/XFO headers; live Supabase lacks `auth.uid()` checks on `SECURITY DEFINER` RPCs until deployed. | Deploy `20261210000001` + new Life Events migration, Edge Functions, and Cloudflare build together per release checklist. | Header & RLS verification check + `audit_hardening_regression.test.js`. |
| **AUD-002** | **P1** | `wealthos-web/src/lib/emiSimulator.ts`, `wealthos-web/src/components/plans/EmiSimulatorTab.tsx` | `calculateEmi`, `EmiSimulatorTab` | `EmiSimulatorTab` uses `parseFloat(rateStr) \|\| 0`; `calculateEmi` uses `Math.round(annualPercent * 100)`, omits processing fee, GST, additional charges, start date, repayment schedule, and multi-offer comparison. | Fractional APR rounding via float; users cannot compute true effective borrowing cost (fees + GST) or compare loan offers safely. | Parse percentage strings cleanly to integer basis points without `parseFloat`; extend shared EMI engine & Kotlin `EmiSimulatorEngine` with fees, GST, schedule, and offer comparison. | Shared EMI & Loan Comparison vector tests in Kotlin + JS. |
| **AUD-003** | **P1** | `wealthos-web/src/components/insights/InsightsPage.tsx` | `periodTxns`, `monthlyTrend`, `categoryBreakdown`, `nwsBreakdown` | `periodTxns` does not filter by primary `currency`; chart transforms divide by hardcoded `/ 100` instead of `Math.pow(10, minorUnit)`. | Multi-currency users get mixed-currency totals in Insights charts and 100x scaling errors for 0-decimal currencies like JPY. | Filter `periodTxns` by `(!t.currency \|\| t.currency === currency)` and scale using `getCurrencyInfo(currency).minorUnit`. | Multi-currency Insights aggregation unit test. |
| **AUD-004** | **P1** | `wealthos-web/src/components/settings/SettingsPage.tsx` | `incomeStr` initialization (`basis_income_minor / 100`) | Hardcoded `/ 100` instead of `Math.pow(10, getCurrencyInfo(currency).minorUnit)`. | JPY or 3-decimal currencies display incorrect baseline monthly income in Settings. | Format using currency's exact `minorUnit`. | Settings currency minor-unit formatting test. |
| **AUD-005** | **P1** | `app/src/main/kotlin/app/privatemoney/cloud/SupabaseSyncService.kt` | `pullFromSupabase`, `pushToSupabase` | Pull queries omit PostgREST `Range` pagination (capped at 1000 rows by PostgREST default) and do not sync `salary_cycles`, `sinking_funds`, `mandates`, `user_monthly_plans`, or new Life Events tables. | Ledgers >1000 rows truncate silently during Android pull; planning/event entities fail to sync between Android and Web. | Add paginated `Range` fetching (`limit=1000&offset=...`), idempotent upsert/merge for planning & Life Events tables, and tombstone handling. | `SupabaseSyncServiceTest` covering pagination & Life Events sync. |
| **AUD-006** | **P1** | `app/src/main/kotlin/app/privatemoney/cloud/CloudSyncService.kt` | `createBackupEnvelope`, `restoreFromEnvelope` | Android `.wosenc` backup omits `budgets`, `settings`, `salaryCycles`, `sinkingFunds`, `mandates`, and will need Life Events entities. | Restoring Android backup onto Web or new Android phone drops planning & Life Events data. | Extend `CloudSyncService` & `backupRestore.ts` to include all additive Life Events entities while preserving v1 backward compatibility. | Round-trip `.wosenc` interop test (v1 legacy + v2 extended payload). |
| **AUD-007** | **P2** | `wealthos-web/src/hooks/useData.tsx` | `addTransaction`, `updateTransaction`, `deleteTransaction`, CRUD hooks | Cloud write errors are logged via `console.warn` and local state still shows the optimistic mutation without surfacing a persistent sync warning state to the UI. | Users may assume a transaction or edit synced to Supabase when the network or RLS rejected it. | Track `syncError` / `pendingSync` status in `DataContext` and surface non-intrusive sync warning/retry UI when cloud writes fail. | `useData` cloud failure surface test. |
| **AUD-008** | **P2** | `wealthos-web/src/components/shared/Sidebar.tsx`, `FloatingNav.tsx` | Legacy navigation components | Superseded by `AppShell.tsx` during FinTech 2.0 redesign (`745b8d2`), leaving dead code in `src/components/shared/`. | Maintenance confusion when updating navigation routes (e.g., adding `/life-events`). | Remove dead references or clearly deprecate/clean up unused components after verifying zero imports. | Production `tsc && vite build` clean. |
| **AUD-009** | **P2** | `wealthos-web/src/components/plans/PlansPage.tsx`, `SettingsPage.tsx` | Form validation & accessibility | `SettingsPage` sidebar tabs use inline styles without `aria-selected`/`role="tablist"`; some modals lack inline field validation feedback and mobile sticky action bars. | Reduced keyboard/screen-reader usability and cramped mobile tab switching. | Upgrade `SettingsPage` and new `/life-events` UI with semantic ARIA roles, inline validation, skeleton/empty states, and mobile single-column responsiveness. | Playwright / DOM accessibility & mobile viewport (`390px`) overflow tests. |
| **AUD-010** | **P2** | `app/src/androidTest/` & `app/src/test/` | Room migration test coverage | `AppDatabase` migrations `1->2->3->4->5` rely on AutoMigration without a dedicated `MigrationTestHelper` instrumented/unit verification across all historical schema JSONs. | Schema regressions on upgrade could corrupt or block existing user databases. | Add `MigrationTestHelper` (or SQLite schema upgrade test) verifying `1 -> ... -> 6` without data loss. | `AppDatabaseMigrationTest` covering all schema versions. |
| **AUD-011** | **P3** | `wealthos-web/vite.config.ts` | Bundle chunking | Production build emits `index-*.js` at `626 kB` (>500 kB Vite warning). | Slightly slower initial cold load on 3G mobile networks. | Keep new `/life-events` module code-split via `React.lazy` and optimize vendor chunks if safe. | `npm run build` chunk verification. |

---

## 4. Verification Baseline Confirmed Directly from Source & Tool Runs
- **Web Unit & Integration Tests (`cd wealthos-web && npm test`)**: `14` suites, `123` tests passing (`0` fail).
- **Web Build (`cd wealthos-web && npm run build`)**: Clean `tsc && vite build` (`0` TypeScript errors).
- **Kotlin Domain & Android Unit Tests (`./gradlew :domain:test :app:testDebugUnitTest`)**: Clean pass (`BUILD SUCCESSFUL`).
- **Room Database Version**: `5` (`app/schemas/app.privatemoney.data.local.AppDatabase/1.json` through `5.json`).
- **Supabase Migrations Present**: `20261007000000_init.sql`, `20261014000000_web_sync.sql`, `20261023000000_financial_integrity.sql`, `20261023000001_monthly_salary_plans.sql`, `20261024000000_wealthos_v2.sql`, `20261209000001_schema_parity_fixes.sql`, `20261210000001_security_integrity_hardening.sql`.
