# WealthOS V2.1 — Verified Real Baseline

**Audit Date:** 2026-12-23  
**Base Branch Verified:** `origin/main`  
**Verified `main` HEAD Commit:** `ad9d3661f6123cfafec51f8eaebc94fb189c15a2` (*Merge pull request #1 from SakthivelSwe/audit/end-to-end-audit*)  
**Working Feature Branch:** `feat/wealthos-v21` (branched cleanly from `ad9d3661f6123cfafec51f8eaebc94fb189c15a2`)

---

## 1. Environment & Deployment Alignment Matrix (Independently Verified)

| Target | Verified State | Evidence Observed | Drift / Gap |
| :--- | :--- | :--- | :--- |
| **Git `main` (`origin/main`)** | `ad9d3661f6123cfafec51f8eaebc94fb189c15a2` | `git rev-parse origin/main` | Hotfix commit `80be124` (`profiles.user_id` & idempotent `COMPLETE_SETUP.sql`) remained on `origin/audit/end-to-end-audit` and was **not merged** into `main`. |
| **Live Web (`https://wealthos-dw9.pages.dev/`)** | `HTTP 200`, SPA bundle `assets/index-Bkp0tRES.js` + `assets/index-ixPF5Ppt.css`, `/settings` `HTTP 200` | Live HTTP `GET` check `2026-12-23T04:01:12Z` | Serves `ad9d366` build with CSP, HSTS, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Permissions-Policy`, `no-cache` on HTML. (`Access-Control-Allow-Origin: *` still emitted by Cloudflare Pages static asset edge.) |
| **GitHub Actions (`verify`, `release`, `db-migrate`)** | Runs `51115286351`, `51115286540`, `51115286386` on `ad9d3661` all `completed/success` | GitHub REST API `/actions/runs/{id}/jobs` | `db-migrate.yml` prints a `::warning::` and exits `0` when `SUPABASE_DB_URL`/`SUPABASE_DB_PASSWORD` secrets are absent — green run status **does not prove** production SQL migrations executed. |
| **Supabase Schema & Migrations** | `8` migration files + `COMPLETE_SETUP.sql` | Direct file inspection of `supabase/` | `main` (`ad9d366`) contains `ERROR: 42703: column "id" does not exist` on `public.profiles` (PK is `user_id`), non-idempotent policies/publications in `COMPLETE_SETUP.sql`, and missing `user_monthly_plans` in `supabase_realtime`. |
| **Web Test & Audit Baseline (`wealthos-web`)** | `14` suites, `134` tests passing (`1268ms`), **`npm audit` 1 high** | `npm test`, `npm audit` | New advisory in `es-toolkit` (`GHSA-mc5p-3gj7-h877`) present on `main` (`ad9d366`). |
| **Android / Domain Baseline** | Room v6 (`6.json` exported), `:domain:test` (17/102), `:app:testDebugUnitTest` (6/43) | Repository & Gradle structure | No local `adb` on `PATH`; `androidTest` instrumentation not executed on a physical/emulator device in this environment. |

---

## 2. Repository Structure Confirmed on `ad9d366`
- `:domain`: Pure Kotlin financial engines (`Money`, `Ledger`, `Allocation`, `Baseline`, `Cycle`, `DebtPayoff`, `EmiSimulator`, `Forensics`, `HealthRules`, `LifeEvents`, `Planning`, `PlanReport`, `Recurrence`, `SipProjection`, `StatementParser` pipeline).
- `:app`: Kotlin + Jetpack Compose Android app backed by Room v6 + SQLCipher (`AppDatabase.kt`, `DatabaseFactory.kt`, `LifeEventEntities.kt`), Keystore-wrapped `AppSettings`, WorkManager (`RecurringWorker`, `DailyCheckInWorker`), `CloudSyncService`, `SupabaseSyncService`, `GeminiAIService`.
- `wealthos-web`: React 19 + TypeScript + Vite 8.4.5 SPA (`App.tsx`, `AppShell.tsx`, `useData.tsx`, `useAuth.tsx`, `backupCrypto.ts`, `backupRestore.ts`, route modules under `src/components/`, and pure TS financial libs under `src/lib/`).
- `supabase`: 8 sequential SQL migrations (`20261007` through `20261222`), `COMPLETE_SETUP.sql`, and 4 Edge Functions (`ai-analyze`, `ai-categorize`, `delete-account`, `health`).
- `shared-test-vectors`: Cross-platform JSON/CSV test vectors (`allocation.json`, `debt.json`, `emi.json`, `emi_extended.json`, `life_events.json`, `sip.json`, `parser/*.csv`).
