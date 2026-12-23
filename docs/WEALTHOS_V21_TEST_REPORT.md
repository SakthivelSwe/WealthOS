# WealthOS V2.1 Test Report

**Branch:** `feat/wealthos-v21` (branched from `ad9d3661f6123cfafec51f8eaebc94fb189c15a2`)  
**Verification Policy:** Zero skipped assertions, zero mocked financial formulas in domain unit tests, exact post-edit execution counts only.

---

## 1. Automated Execution Summary

| Suite / Gate | Command | Scope & Counts | Duration | Status |
| :--- | :--- | :--- | :--- | :--- |
| Kotlin `:domain:test` | `.\gradlew.bat :domain:test --no-daemon` | `18` suites, `107` tests (`0` fail, `0` skipped) | Included in Gradle run (`1m 39s`) | **PASS** |
| Android `:app:testDebugUnitTest` | `.\gradlew.bat :app:testDebugUnitTest --no-daemon` | `8` suites, `47` tests (`0` fail, `0` skipped) | Included in Gradle run (`1m 39s`) | **PASS** |
| Android Lint | `.\gradlew.bat :app:lintDebug --no-daemon` | `lintAnalyzeDebug`, `lintAnalyzeDebugUnitTest`, `lintAnalyzeDebugAndroidTest` (`abortOnError = true`) | Included in Gradle run (`1m 39s`) | **PASS** |
| Android Debug APK + Instrumentation Compile | `.\gradlew.bat :app:assembleDebug :app:compileDebugAndroidTestKotlin --no-daemon` | Debug APK build + Android instrumentation test compilation | Included in Gradle run (`1m 39s`) | **PASS** |
| Web Unit & Parity Suite | `cd wealthos-web ; npm test` | `15` suites, `144` tests (`144` pass, `0` fail, `0` skipped) | `847.19ms` | **PASS** |
| Web TypeScript & Production Build | `cd wealthos-web ; npm run build` | `tsc && vite build` (`2912` modules transformed) | `1.04s` | **PASS** |
| Dependency Vulnerability Audit | `cd wealthos-web ; npm audit` | Production + dev dependencies | `<1s` | **PASS (`0` vulnerabilities)** |
| Playwright Responsive & Interactive E2E | `python e2e_v21.py` | `12` routes × `3` viewports (`1280x800`, `768x1024`, `390x844`) + V2.1 interactive flows (`0` pageerrors, `0` horizontal overflow > 4px) | `37s` | **PASS** |
| SQL Schema & Setup Audit | `python verify_sql.py` | `COMPLETE_SETUP.sql` + additive migrations (`TABLES=35`, `POLICIES=44`, `INDEXES=37`, `DELETE_TARGETS=35`, `REALTIME=31`, `DOLLAR_QUOTES=20`, `ERRORS=0`) | `<1s` | **PASS** |
| Float-Math Guard (`Web` & `:domain`) | `git grep -n -E ...` | `parseFloat` in Web money libs/hooks/types/plans: `0` matches; `.toDouble()`/`.toFloat()` in `:domain`: only `DuplicateDetector.kt:87` string Levenshtein similarity | `<1s` | **PASS** |

---

## 2. New & Expanded V2.1 Regression Suites

### 2.1 Kotlin `:domain` (`V21EnginesTest.kt`)
- `CashFlowForecastTest` — verifies 30d/90d/6m/12m horizons, Conservative vs Expected vs Optimistic scenario rules, uncertain salary exclusion, planned-only Life Event exclusion, internal savings account scope toggle, and shared JSON test vectors (`shared-test-vectors/v21_engines.json`).
- `BankReconciliationTest` — verifies RRN exact match, amount+date+type scoring, in-file duplicate detection, soft-deleted transaction exclusion, and opening/closing balance discrepancy reporting.
- `SubscriptionsTest` — verifies weekly/biweekly/monthly/quarterly/yearly annualization with integer minor-unit math, paused/cancelled separation, and upcoming due-date classification.
- `NetWorthTest` — verifies multi-currency segregation, manual valuation date attribution, linked loan/account non-double-counting, and shared vector parity.
- Currency minor-unit coverage updated across `Money.kt` (`Currency.KWD` 3 decimal places, `INR` 2, `JPY` 0), `Baseline.kt`, and `StatementParser.kt`.

### 2.2 Android `:app` (`V21SyncAndSchemaTest.kt`, `V21VectorParityTest.kt`)
- Verifies Room `version = 7` schema snapshot export (`app/schemas/app.privatemoney.data.local.AppDatabase/7.json`) and V2.1 table/column entity defaults (`NetWorthValuationEntity`, `ReconciliationSessionEntity`, v2 sync metadata fields).
- Verifies cross-platform parity against `shared-test-vectors/v21_engines.json` (`CashFlowForecast`, `BankReconciliation`, `Subscriptions`, `NetWorth`) matching Web output down to minor units.
- Exercises `BackupEnvelopeTest` and `SupabaseSyncServiceTest` LWW conflict/pagination/tombstone paths.

### 2.3 Web (`wealthos-web/test/v21_engines.test.js`, `wealthos-web/test/v21_backup_and_sync.test.js`)
- Shared vector parity for Cash-Flow Forecasting, Bank Reconciliation, Subscriptions, and Net Worth.
- Phase 1 minor-unit & multi-currency checks (`INR` / `JPY` / `KWD`) and self-transfer exclusion in forensics.
- AES-256-GCM `.wosenc` round-trip, wrong passphrase failure, truncated/tampered magic rejection, unbalanced journal rejection on import, and backward compatibility with minimal v1 backups lacking V2.1 keys.

### 2.4 Playwright Responsive & Interactive E2E (`e2e_v21.py`)
- Executed against `npx vite preview --port 4173 --host 127.0.0.1` serving the production `dist/` bundle in Demo Mode (synthetic HTTPS preview storage override to avoid hitting remote auth):
  - **12 Routes Verified:** `/`, `/accounts`, `/ledger`, `/plans`, `/life-events`, `/cash-flow`, `/reconciliation`, `/subscriptions`, `/net-worth`, `/insights`, `/notifications`, `/settings`.
  - **3 Viewports per Route:** Desktop (`1280x800`), Tablet (`768x1024`), Mobile (`390x844`) — `0` blank renders, `0` horizontal overflows (`scrollWidth - innerWidth <= 4px`), `0` uncaught `pageerror` events.
  - **Interactive Journeys Verified:**
    - `/cash-flow`: switching `Conservative` scenario and `6 Months` horizon + verifying `Assumptions` disclosure.
    - `/reconciliation`: pasting statement CSV into `#recon-csv-input`, running `Run Statement Reconciliation`, verifying parsed `Statement Line Items`.
    - `/subscriptions`: opening `Add Subscription / Bill` modal, verifying `role="dialog"`, closing with `Escape`.
    - `/net-worth`: opening `Add Manual Valuation` modal, verifying `role="dialog"`, closing with `Escape`.
    - `/settings`: opening `Cloud Sync & Backup` tab and verifying `Sync Status` panel.

---

## 3. Environment Limitations (Explicitly Not Executed Locally)

1. **Android Connected Device / Emulator Instrumentation Tests (`:app:connectedDebugAndroidTest`):** Compiled cleanly via `:app:compileDebugAndroidTestKotlin`, **not executed at runtime** because no Android emulator or physical USB device (`adb`) is attached in this Windows workspace. Physical hardware testing (SQLCipher/Keystore biometric unlock on real device) remains pending.
2. **Live Non-Admin Multi-User Supabase RLS Runtime Tests:** SQL tables, policies, indexes, `delete-account` cleanup targets, and Realtime publication entries passed `verify_sql.py` statically (`ERRORS=0`). Live SQL execution (`20261223000001_v21_enhancements.sql`) and User A / User B / Anonymous runtime queries must be run against a staging or disposable Supabase project by the maintainer (per non-destructive workspace guardrails).
3. **Cloudflare Pages Live Preview Deployment Verification:** Local production bundle build (`npm run build`) and preview Playwright tests passed; live HTTPS deployment headers (`CSP`, `HSTS`, route refresh) must be re-verified after merging `feat/wealthos-v21` to `main` and deploying via Cloudflare Pages.
