# WealthOS — Comprehensive End-to-End Product, Security & Architecture Audit

**Baseline Inspected**: `main` at commit `745b8d224d3b5c60c2e7b0a68001a66423c0e1be`  
**Audit & Fix Branch**: `audit/end-to-end-audit`  
**Live Deployment Inspected (Headers Only)**: `https://wealthos-dw9.pages.dev/` (not modified or redeployed)  
**Platforms**: Native Android (Kotlin + Jetpack Compose + Room + SQLCipher), Web (`wealthos-web`: React 19 + TypeScript + Vite), Supabase Backend (PostgreSQL + RLS + Storage + Deno Edge Functions)

---

## 1. Executive Summary

WealthOS implements a strong deterministic core in pure Kotlin (`:domain`) and TypeScript (`wealthos-web/src/lib`), backed by double-entry journal legs, integer minor-unit (`Long` / `BigInt`) arithmetic, and PBKDF2 + AES-GCM encrypted `.wosenc` backups. The **Premium FinTech 2.0** visual redesign (`745b8d2`) unified dark, light, and OLED/midnight themes while keeping existing domain hooks intact.

However, an independent source-to-bytecode audit of `main` (`745b8d2`) uncovered **multiple Critical and High-priority vulnerabilities and correctness bugs** that prevented historical documentation (`AUDIT.md`, `PROJECT_STATUS.md`) from being taken at face value:

1. **Android Local Database Zero-Key Vulnerability (Critical)**: Bytecode inspection of `net.zetetic.database.sqlcipher` (`sqlcipher-android:4.19.0`) confirmed `SupportOpenHelperFactory` retains the passphrase `byte[]` by reference and opens SQLite lazily on the first query. `DatabaseFactory.kt` zeroed `passphrase.fill(0)` synchronously before returning the builder, causing `pmos.db` to initialize with `0x00 * 32` instead of the Keystore-derived secret.
2. **Supabase `SECURITY DEFINER` Cross-Tenant IDOR (Critical)**: `replace_journal_entries`, `get_account_balance_totals`, `get_period_totals`, and `get_safe_to_spend` accepted `p_user_id` without checking `p_user_id = (SELECT auth.uid())` and lacked `REVOKE ALL` from `anon`, enabling cross-user balance reads and journal mutation in SQL.
3. **Auth, App-Lock & Storage Weaknesses (Critical / High)**: `AppLock` entered an instant re-lock loop at `0L` timeout during OS PIN prompts and lacked foreground idle checks; `AppSettings` stored `supabaseAccessToken`, `supabaseAnonKey`, and `autoVaultKey` in plain `SharedPreferences`; `blockScreenshots` (`FLAG_SECURE`) defaulted to `false`; Web lacked a `delete-account` Edge Function to remove `auth.users` and retained user caches after `signOut()`.
4. **Live Web Deployment & Dependency Posture (High)**: `https://wealthos-dw9.pages.dev/` returned zero security headers (`Content-Security-Policy`, `Strict-Transport-Security`, `X-Frame-Options`, `Permissions-Policy`) with `Access-Control-Allow-Origin: *`, while `wealthos-web` carried two High `react-router-dom` advisories (`npm audit`).
5. **Financial & Sync/Restore Bugs (High / Medium)**: `"Rs. 1,500.00"` parsed to `₹0.15` (`15` minor units) on both Kotlin and Web because the period in `"Rs."` became the decimal separator; Web capped fetches at 500 transactions / 1000 journal rows; Android -> Web `.wosenc` restore passed camelCase fields into snake_case Postgres tables; `RecurringWorker` froze if an auto-posted recurring instance was soft-deleted.

Every code, schema, security header, Edge Function, workflow, and test fix listed in `REMEDIATION_PLAN.md` has been implemented on `audit/end-to-end-audit` and verified with local automated suites, Playwright headless Chromium E2E checks, and connected `Pixel_7` AVD (Android 13) instrumentation (`4/4` tests passing + live `FLAG_SECURE` `0`-byte screenshot capture proof). **Live cloud SQL migration deployment, Supabase Edge Function deployment, Cloudflare deployment, and physical Android handset hardware verification remain pending authorization/execution (see `RELEASE_READINESS.md`).**

---

## 2. Repository Architecture & Source-of-Truth Separation

| Layer | Web (`wealthos-web`) | Android (`:app` + `:domain`) | Authoritative State |
| :--- | :--- | :--- | :--- |
| **Domain Math** | `src/lib/*` (`money.ts`, `allocation.ts`, `forensics.ts`, etc.) | `domain/` pure Kotlin (`Money.kt`, `RecurrenceEngine.kt`, `EmiSimulator.kt`) | Shared deterministic rules; zero floating point in money ledger paths |
| **Ledger Store** | Supabase PostgreSQL (`user_transactions`, `user_journal_entries`) + `localStorage` fallback cache (`wealthos_v2_<uid>_*`) | Local SQLCipher Room `pmos.db` (`AppDatabase`) encrypted by Android Keystore AES-256-GCM wrapped 32-byte key + Keystore-wrapped `AppSettings` | **Web**: Cloud PostgreSQL. **Android**: Local device SQLCipher DB |
| **Sync / Replication** | `postgres_changes` Supabase Realtime channel (updated in fix branch to include `user_categories`) | Manual/on-demand `SupabaseSyncService` (two-way sync of **8 entities**: categories, accounts, txns, journal entries, goals, debts, chit funds, recurring txns) | **NOT continuous real-time multi-master sync**. Backup (`.wosenc`) and manual sync are distinct mechanisms |
| **Encrypted Snapshots** | `backupCrypto.ts` (`WOSB` v1 PBKDF2-HMAC-SHA256 100k + AES-GCM-256) + `backupRestore.ts` | `CloudSyncService.kt` (`WOSB` v1 + Supabase `backups` private bucket) | Portable cross-platform encrypted snapshot archive |
| **AI Services** | Invokes `ai-analyze` / `ai-categorize` Deno Edge Functions using JWT; precomputed integers only | `GeminiAIService` remote endpoint (`ai-categorize` / `ai-analyze`) with explicit rule-based fallback labeled `(Local Rule Heuristic)` | Read-only advisory output; requires human approval before altering ledger state |

---

## 3. UI & Redesign Verification (`Premium FinTech 2.0`)

- **Palette & Themes**: Consistent dark (`#10131D` / `#1E2535` / `#7957E8`), light (`#F6F7FC` / `#FFFFFF` / `#7557E8`), and OLED/midnight tokens verified across Web CSS tokens and Jetpack Compose `Theme.kt`.
- **Dashboard `"AVAILABLE LIQUID BALANCE"` & `"VAULT"` Audit**:
  - **Web** (`HoloCard3D.tsx` + `Dashboard.tsx`): Displays **Total Net Worth** (sum of primary-currency accounts where `include_in_net_worth == true`) and **Available Liquid Balance** (sum of primary-currency `BANK`, `CASH`, `UPI_WALLET`, and `SAVINGS` accounts computed strictly from `opening_balance_minor + SUM(non-deleted journal entries)`). The `"VAULT"` branding reflects the local/cloud double-entry vault and does **not** claim live bank-feed integration.
  - **Android** (`HomeScreen.kt` + `HomeViewModel.kt`): Hero card labels `state.availableMinor` as `"AVAILABLE LIQUID BALANCE"` with a `#38D9A9` `"VAULT"` status badge reflecting the on-device encrypted SQLCipher vault (`"ENCRYPTED"` badge in top bar). Multi-currency segregation is enforced in `HomeViewModel` and `AccountsScreen`.
- **Playwright Browser Verification (Local Vite Dev Server)**: Verified 0 console/page errors across Login, Dashboard, Ledger, Accounts, Plans (all tabs), Insights, and Settings; confirmed zero horizontal overflow (`scrollWidth <= 394`) across `390x844` mobile and `1440x900` desktop viewports.

---

## 4. Prioritized Feature Gaps & Recommended Additions

| Priority | Feature | Platform | User Value | Effort | Security / Integrity Constraint |
| :---: | :--- | :--- | :--- | :--- | :--- |
| **P1** | Server-side balance & period RPC wiring (`get_account_balance_totals`) in Web `useData` | Web | Eliminates client-side sum cost above 10k entries once hardened migration is live | Medium | Requires deploying `20261210000001` (`auth.uid()` enforcement) first |
| **P1** | Android Room DB ↔ Supabase sync parity for `salary_cycles`, `sinking_funds`, `user_monthly_plans`, `user_financial_profiles`, `mandates` | Android | Prevents Android-created plans/cycles from staying device-only unless `.wosenc` is exported | Medium–High | Must preserve tombstone deletes and stable IDs without overwriting local edits silently |
| **P2** | Automated cross-platform `.wosenc` golden binary fixture test (Android Kotlin <-> Web JS) | Both | Guarantees byte-for-byte decryption parity across CI runs | Low | Zero real user data; deterministic synthetic test passphrase |
| **P2** | Biometric re-authentication gate before Web/Android account deletion & backup passphrase export | Android (Fixed for AppLock/Screenshot opt-out); expand to Export/Delete | Protects destructive/export flows on unlocked devices | Low | Android `BiometricAuth` already supports re-auth callback (`promptReauth`) |
| **P3** | Android Instrumentation (`androidTest`) Compose & Room migration matrix in CI (emulator) | Android | Verifies real `SQLCipher` JNI key opening and biometric flows under OS lifecycle | Medium | Requires KVM/emulator runner in GitHub Actions |
