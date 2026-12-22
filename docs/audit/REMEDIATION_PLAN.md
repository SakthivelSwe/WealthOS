# WealthOS — Audit Remediation Log & Next Action Plan

This log tracks every concrete change implemented on `audit/end-to-end-audit` after branching from `main` (`745b8d224d3b5c60c2e7b0a68001a66423c0e1be`), followed by operational actions required before live deployment.

---

## 1. Code, Migration & Workflow Fixes Implemented

### Backend (`supabase/`)
- **Created** `supabase/migrations/20261210000001_security_integrity_hardening.sql`:
  - Fixed cross-tenant `SECURITY DEFINER` IDOR in `replace_journal_entries`, `get_account_balance_totals`, `get_period_totals`, `get_safe_to_spend` by validating `auth.uid()` and revoking public/anon execution.
  - Enforced zero-sum balance, non-null account/category target, and active parent transaction invariant in `replace_journal_entries`.
  - Fixed `get_account_balance_totals` deleted-row leak and overflow; fixed `get_safe_to_spend` calendar month-end calculation (`date_trunc`) and overflow.
  - Fixed `consume_ai_quota` `NULL` / negative `p_limit` bypass.
  - Enabled `flyway_schema_history` RLS, added `profiles_update_own` policy, bounded `user_monthly_plans` pct checks, restricted `backups` storage MIME types, added `auto_post` schema parity to `user_recurring_transactions` and `user_categories` realtime publication, and added `delete_my_user_data()` atomic cleanup RPC.
- **Updated** `supabase/COMPLETE_SETUP.sql` & `supabase/config.toml` to mirror `20261210000001` and `[functions.delete-account]`.
- **Created** `supabase/functions/delete-account/index.ts` and **hardened** `_shared/guard.ts`, `_shared/gemini.ts`, `_shared/validate.ts`, `ai-analyze/index.ts`, `ai-categorize/index.ts`, and `health/index.ts`.

### Android (`app/` & `domain/`)
- **Database & Keystore Security**: Fixed zero-key `DatabaseFactory.kt` SQLCipher reference bug + added legacy re-key migration & `PRAGMA cipher_memory_security = ON`; wrapped secret keys in `AppSettings.kt` via `KeystoreKeyWrapper`; set `blockScreenshots` default to `true`.
- **AppLock, Biometrics & Lifecycle**: Fixed `0L` PIN prompt lock loop (`AppLock.kt`), moved foreground idle timeout loop out of `@Composable` into `MainActivity` lifecycle scope, deferred Android 13 `POST_NOTIFICATIONS` permission dialog until after Onboarding completes (`MainActivity.kt` + `PmosRoot.kt`), gated deep links behind lock state (`MainActivity.kt`), added `biometricReauth` before disabling `FLAG_SECURE` or App Lock, added `BootReceiver` action allowlist, added in-app Delete Account UI & OS-biometric-removal safe recovery state (`PmosRoot.kt`).
- **Sync, Backup, Imports & Notifications**: Fixed `SupabaseAuthService` `https://` + exact host verification and logout cleanup; fixed `SupabaseSyncService` HTTP 409 `user_journal_entries` conflict & synced `auto_post`; fixed `CloudSyncService` & `CloudBackupSheet` 50 MB bounds, balanced journal restore guard, and prominent min-6-char passphrase flow; bounded `ImportViewModel` to 10 MB streaming reads with binary magic-byte rejection; removed unimplemented PDF/XLSX badges/claims from `ImportScreen.kt` & `PmosRoot.kt`; fixed `RecurringWorker` soft-deleted recurrence wedge (`getTxnIncludingDeleted`), lock-screen privacy masking on `NightlyReminderReceiver` / `NotificationHub`, and distinct pending-intent IDs (`105` vs `108`).
- **Instrumentation & Tests**: Added `DatabaseSecurityInstrumentedTest.kt`, fixed stale assertions in `E2EUITest.kt` & `LedgerScreenTest.kt` (`4/4` passing on `Pixel_7` AVD), plus unit tests (`MoneyTest.kt`, `EmiSimulatorTest.kt`, `ImportSecurityTest.kt`).

### Web (`wealthos-web/`) & CI/CD (`.github/workflows/`)
- **Security Headers & Packages**: Added `wealthos-web/public/_headers` (CSP, HSTS, X-Frame-Options, Referrer-Policy, Permissions-Policy, Asset cache policy) and ran `npm audit fix` upgrading `react-router` / `react-router-dom` (0 npm vulnerabilities).
- **Auth & Privacy**: Fixed `supabase.ts` offline refresh preservation and runtime config token cleanup; removed production email OTP dev bypass & wired `delete-account` + user-scoped localStorage cache purge in `useAuth.tsx`; fixed confirm-password match + recovery cancel in `LoginPage.tsx`; user-scoped wishlist/UPI-Lite/check-in storage keys.
- **Ledger, Restore & Multi-Currency**: Created `src/lib/backupRestore.ts` (`normalizeBackupPayloadToDb`, `deduplicateJournalEntries`, `validateBalancedJournal`, `daysBetweenLocalYmd`); paginated `user_transactions` & `user_journal_entries` in `useData.tsx`; enforced balanced journal validation & rollback on insert error; fixed `parseMoney` (`"Rs."` bug), `Dashboard` & `PlansPage` multi-currency filtering, `ImportStatementModal` binary check & safe transfer mapping, and `SettingsPage` 6-char passphrase / 50 MB limit / leading-whitespace CSV formula escaping.
- **Workflows**: Pinned `setup-node@v4.4.0` and `db-migrate.yml` action SHAs, removed CLI Flyway password exposure, expanded `float-math-check`, and isolated `release.yml` branch builds to `edge` prerelease.

---

## 2. Pending Owner Deployment & Device Operational Tasks

1. **Apply SQL Migration (`supabase db push` or SQL Editor)**: Deploy `supabase/migrations/20261210000001_security_integrity_hardening.sql` to production Supabase, then verify multi-user RLS (`User A` vs `User B` vs `anon`) against all hardened RPCs.
2. **Deploy Supabase Edge Functions**: Run `supabase functions deploy delete-account ai-analyze ai-categorize health` and confirm `ALLOWED_ORIGINS` / `AI_DAILY_LIMIT` env vars.
3. **Redeploy Cloudflare Pages (`wealthos-web`)**: Build and deploy updated bundle so `public/_headers` and `react-router-dom` fix are active at `https://wealthos-dw9.pages.dev/`.
4. **Physical Android Handset Verification**: Sideload signed non-production APK on your physical phone (SQLCipher DB re-key, `FLAG_SECURE` `0`-byte `screencap`, and `4/4` instrumentation tests already passed on `Pixel_7` AVD) and confirm physical fingerprint/device-credential `BiometricPrompt` re-auth UX, notification privacy on OS lock screen, and existing DB upgrade with a `.wosenc` backup safety copy.
5. **Web Chunk Optimization (Low Priority)**: Vite warns `index-*.js` is `626 kB`; split chart/planner dependencies further in a subsequent performance pass if needed.
