# WealthOS — Implementation Roadmap & Acceptance Gates

**Execution Plan:** Sequential / Coordinated Architecture-First Delivery  
**Start Date:** 2026-12-22

---

## Phase Overview & Acceptance Criteria

| Phase | Title | Key Deliverables | Acceptance Criteria |
| :---: | :--- | :--- | :--- |
| **0** | **Full Codebase Audit & Architecture** | `WEALTHOS_COMPLETE_CODEBASE_AUDIT.md`, `WEALTHOS_FEATURE_PARITY_MATRIX.md`, `WEALTHOS_MARRIAGE_PLANNER_ARCHITECTURE.md`, `WEALTHOS_IMPLEMENTATION_ROADMAP.md` | Every claim verified against actual source code & tests; live deployment drift documented; zero assumptions. |
| **1** | **Critical Financial-Integrity & UX Fixes** | Fix `EmiSimulatorTab` float input parsing, `InsightsPage` multi-currency filter & minor-unit divisor, `SettingsPage` minor-unit income formatting, and clean up dead nav references | Zero `parseFloat` in money/rate paths; multi-currency totals isolated; existing 123 Web + Kotlin tests pass. |
| **2** | **Shared Financial Models, Calculations & Vectors** | Pure Kotlin (`domain/planning/LifeEvents.kt`, extended `EmiSimulator.kt`) + TypeScript (`src/lib/lifeEvents.ts`, extended `emiSimulator.ts`) + `shared-test-vectors/life_events.json` & `emi_extended.json` | Identical outputs on both platforms across 25+ financial edge cases (zero budget, overpayment, refund, 0% EMI, final rounding, past date, negative gap). |
| **3** | **Additive DB Migrations, DAOs & Repositories** | Room `v6` (`6.json`), entities, `LifeEventDao`, `LifeEventRepository`; Supabase `20261222000001_life_events_marriage_planner.sql`, `COMPLETE_SETUP.sql` | Room upgrade `1..5 -> 6` passes without data loss; Supabase SQL has RLS on every table & zero destructive statements. |
| **4** | **Web Marriage & Life Events Experience** | Route `/life-events` in `App.tsx`, `AppShell.tsx` nav, Dashboard, Create/Edit Plan Wizard, Category Budgets, Expenses + Partial Payments Drawer, Vendors, Contributions, Savings Calendar, Reports & CSV/PDF Print | Responsive Desktop/Tablet/Mobile (`390px` zero horizontal overflow), accessible ARIA/keyboard support, real persisted state & ledger integration. |
| **5** | **Android Marriage & Life Events Experience** | Compose screens (Life Events, Create Plan, Dashboard, Timeline, Expenses, Add/Edit Expense, Vendors, Contributions, Savings, Reports) + `LifeEventsViewModel` | Matches Dark/Midnight/Light themes, TalkBack semantics, offline-first SQLCipher writes, ledger atomicity. |
| **6** | **Funding Scenarios & Loan Comparison Simulator** | Web + Android Loan & Funding Simulator (multi-source funding mix, extended EMI with processing fee + GST + schedule, multi-offer comparison, affordability check + disclaimer) | Exact decimal/integer parity; disclaimer displayed; never auto-suggests or creates loans. |
| **7** | **Sync, Backup, Attachments & Notifications** | Extend `backupRestore.ts`, `CloudSyncService.kt`, `SupabaseSyncService.kt` (paginated + Life Events), attachment validation, Web + Android due-date/overspend/savings reminders, optional AI explainers | Round-trip `.wosenc` v1 & extended payload compatibility; idempotent sync; privacy-masked lock-screen notifications; read-only AI. |
| **8** | **UX, Accessibility & Performance Polish** | Settings organization, empty/skeleton states, search/filters, confirmation dialogs, keyboard shortcuts, lazy route splitting | Clean `tsc && vite build`, zero console errors, responsive checks on desktop & mobile. |
| **9** | **Full Regression & Financial Reconciliation** | Run `:domain:test`, `:app:testDebugUnitTest`, `:app:lintDebug`, `:app:assembleDebug`, Web `npm test`, `npm run build`, float-math check, secret scan | 100% test pass with zero skipped/relaxed assertions; zero float math in domain/financial libs. |
| **10** | **Security Review & Release Documentation** | `WEALTHOS_TEST_REPORT.md`, `WEALTHOS_SECURITY_REVIEW.md`, `WEALTHOS_RELEASE_CHECKLIST.md` | Complete inventory of added/modified files, migrations, exact test outputs, limitations, deploy & rollback instructions. |
