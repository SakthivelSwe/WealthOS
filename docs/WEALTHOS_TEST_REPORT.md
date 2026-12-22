# WealthOS — Test & Verification Report

**Date:** 2026-12-22  
**Branch:** `audit/end-to-end-audit`  
**Scope:** Domain (`:domain`), Android (`:app`), Web (`wealthos-web`), Supabase Migrations, Encrypted Backups (`.wosenc`), and Browser E2E.

---

## 1. Automated Test Execution Summary

| Suite / Command | Outcome | Exact Counts & Timing |
| :--- | :---: | :--- |
| **Kotlin Domain Tests** (`.\gradlew.bat :domain:test --no-daemon`) | **PASS** | `17` suites, `102` tests, `0` failures, `0` errors, `0` skipped |
| **Android App Unit Tests** (`.\gradlew.bat :app:testDebugUnitTest --no-daemon`) | **PASS** | `6` suites, `43` tests, `0` failures, `0` errors, `0` skipped |
| **Android Compose Instrumentation Compile** (`.\gradlew.bat :app:compileDebugAndroidTestKotlin --no-daemon`) | **PASS** | Clean compilation of `LifeEventsScreenTest.kt` + existing instrumentation suites |
| **Android Lint & Debug APK** (`.\gradlew.bat :app:lintDebug :app:assembleDebug --no-daemon`) | **PASS** | `BUILD SUCCESSFUL` (`abortOnError = true`, `0` lint errors) |
| **Web Unit & Integration Tests** (`cd wealthos-web; npm test`) | **PASS** | `14` suites, `134` tests, `0` failures, `0` skipped (`938.80ms`) |
| **Web TypeScript & Production Build** (`cd wealthos-web; npm run build`) | **PASS** | Clean `tsc && vite build` (`vite v8.4.5`, `848ms`, `LifeEventsPage` code-split) |
| **Web Dependency Security Audit** (`cd wealthos-web; npm audit`) | **PASS** | `0` vulnerabilities across `83` packages (resolved `vite` critical advisory via `npm audit fix`) |
| **CI Float-Math Grep Checks** (`git grep` matching `.github/workflows/verify.yml`) | **PASS** | `0` code matches in Kotlin `:domain` money/planning files and Web financial libs/`LifeEvents`/`EmiSimulatorTab` |
| **Static Secret Scan** (`git grep` across tracked/untracked source & artifacts) | **PASS** | `0` hardcoded secrets (`AIza`, `sb_secret_`, `service_role` tokens, `AKIA`, `BEGIN PRIVATE KEY`) |
| **Web Headless Chromium E2E + Responsive Check** (Playwright vs `vite dev` on `127.0.0.1:4174`) | **PASS** | `26/26` checks passed; `0` native `alert`/`confirm`/`prompt` dialogs; `0` console/page errors; `overflow=False` across Desktop (`1280×800`), Tablet (`768×1024`), and Mobile (`390×844`), including Light/Midnight/Dark themes, validation errors, long-title wrapping, payment/refund lifecycle, vendor ₹80k/₹70k savings, Offer A/B comparison + 24-row schedule, CSV download, and Archive Plan |

---

## 2. New Test Coverage Added

### 2.1 Pure Kotlin Domain Tests (`domain/src/test/kotlin/app/privatemoney/domain/`)
- **`LifeEventsTest.kt`**:
  - Photography vendor example (`₹80,000` quoted / `₹70,000` agreed / `₹20,000` advance → `₹10,000` savings, `₹50,000` remaining).
  - Expense payment lifecycle: partial payment, full payment, overpayment rejection, refund, over-refund rejection, and cancelled expense payment blocking.
  - Dashboard & monthly savings gap edge cases: zero budget, very large multi-crore (`₹5 Cr` / `₹6 Cr`) budget, past wedding date, zero remaining months, negative funding gap (surplus), and expected vs received contributions separation.
  - `Money.parsePercentBps` zero-float parsing (`"11.5"` → `1150`, `"18%"` → `1800`, `"0.05"` → `5`).
- **`EmiSimulatorTest.kt`** (extended):
  - `testLoanOfferFeesGstScheduleAndComparison`: processing fee + `18%` GST + additional charges, `24`-month schedule closing at `0` balance with sum of principal equal to loan principal, `0%` APR zero-interest mode, and multi-offer comparison (`Offer A` vs `Offer B`).

### 2.2 Android Unit & Compose UI Tests (`app/src/test/` & `app/src/androidTest/`)
- **`LifeEventIntegrationTest.kt`**:
  - Room `6.json` exported schema verification for all 12 Life Events tables (`life_event`, `life_event_date`, `life_event_category`, `life_event_category_budget`, `life_event_vendor`, `life_event_expense`, `life_event_payment`, `life_event_contribution`, `life_event_savings_allocation`, `life_event_funding_scenario`, `life_event_loan_offer`, `life_event_attachment`).
  - Shared vector parity check against `shared-test-vectors/life_events.json`.
  - Lock-screen notification privacy masking verification.
- **`LifeEventsUiHelpersTest.kt`** (5 unit tests):
  - Zero-float `minorToInputString` formatting across `INR` (2), `JPY` (0), `KWD` (3), zero, negative, trailing-zero trimming, and large balances.
  - Vendor ₹80k/₹70k/₹20k quotation savings and advance reconciliation.
  - Expense overpayment and over-refund blocking.
  - Loan offer comparison (`Offer A` vs `Offer B`), mandatory disclaimer, and closing balance `0`.
  - Savings gap edge cases (zero budget, past target date, negative funding gap / surplus).
- **`LifeEventsScreenTest.kt`** (2 Compose UI tests, compile-verified):
  - Empty state rendering (`le_empty_state` + "Create Marriage / Event Plan").
  - Populated Marriage Dashboard + tab navigation (`Expenses`, `Vendors`, `Loan Sim` disclaimer, `Reports` CSV button) in `ThemeMode.LIGHT`.

### 2.3 Web Unit & Integration Tests (`wealthos-web/test/`)
- **`lifeEvents.test.js`**: Shared vector parity (`life_events.json`), partial/full/overpayment/refund/cancelled flows, countdown date changes, past/zero-month dates, category deduplication, overspending reports, funding mix simulator, and bps parsing.
- **`emi.test.js`** (extended): `emi_extended.json` multi-offer comparison, processing fees + GST + schedule closing balance `0`, `0%` APR loan parity.
- **`lifeEventsIntegration.test.js`**: Supabase migration `20261222000001` non-destructive DDL + RLS verification, Room `6.json` parity, `.wosenc` encrypted backup round-trip preserving Life Events + v1 legacy backward compatibility, zero-float guard across Web financial files.

---

## 3. Not Run / Blocked Checks (Reported Honestly)
- **Android Emulator / Physical Device Instrumentation (`adb`)**: `adb` is not installed on `PATH` in this session's shell environment; `connectedDebugAndroidTest` compiled cleanly (`:app:compileDebugAndroidTestKotlin`) but was not executed on a device/emulator. Run `./gradlew connectedDebugAndroidTest` with an emulator/device attached before tagging a public APK release.
- **Live Multi-User Supabase RLS & Storage Execution**: Migrations `20261210000001_security_integrity_hardening.sql` and `20261222000001_life_events_marriage_planner.sql` have not been applied to production Supabase by the agent; multi-user (`User A` vs `User B` vs `anon`) RLS execution against live Postgres remains pending post-migration verification.
- **Live `https://wealthos-dw9.pages.dev/` Interactive Browser Automation**: `chrome_devtools` could not connect because Chrome remote debugging (`DevToolsActivePort`) was not open; HTTP `GET /` and `GET /settings` (`HTTP 200`) and response headers were verified directly.
