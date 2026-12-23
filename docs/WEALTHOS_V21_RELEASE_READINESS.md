# WealthOS V2.1 Release Readiness & Deployment Guide

**Target Branch:** `feat/wealthos-v21` (branched from `main` `ad9d3661f6123cfafec51f8eaebc94fb189c15a2`)  
**Policy:** No automatic mutation of production Supabase data or automatic push to `main`.

---

## 1. Release Readiness Matrix

| Component / Gate | Verification Method | Result | Maintainer Action Needed for Production |
| :--- | :--- | :--- | :--- |
| Kotlin `:domain` Financial Engines | `:domain:test` (`18` suites, `107` tests) + shared vectors + `git grep` float scan | **READY** | None |
| Android `:app` Logic & Room v7 Schema | `:app:testDebugUnitTest` (`8` suites, `47` tests), `7.json` snapshot, `:app:lintDebug`, `:app:assembleDebug` | **READY** | Sign release AAB/APK with release keystore & run on physical Android device |
| Android Instrumentation Suite | `:app:compileDebugAndroidTestKotlin` | **COMPILED ONLY** | Run `:app:connectedDebugAndroidTest` on physical/emulator device |
| Web Core & V2.1 Engines | `npm test` (`15` suites, `144` tests), `tsc && vite build`, `npm audit` (`0` vulns) | **READY** | Ensure `VITE_SUPABASE_ANON_KEY` & `VITE_SUPABASE_URL` are set in Cloudflare Pages |
| Web Responsive & Interactive UX | Playwright `12` routes × `3` viewports + interactive V2.1 checks | **READY** | Verify live headers/CSP on Cloudflare preview deploy after merge |
| Supabase Migrations (`20261223000001_v21_enhancements.sql`) | Static SQL & policy/index/delete-target audit (`verify_sql.py`: `0` errors) | **READY FOR STAGING APPLY** | Apply `20261223000001_v21_enhancements.sql` (plus `COMPLETE_SETUP.sql` parity) and run User A / User B RLS test |
| Cross-Platform Sync & Backups | `.wosenc` v1/v2 round-trip tests, outbox/LWW conflict handling, atomic restore rollback | **READY** | Test live two-device sync after deploying `20261223000001_v21_enhancements.sql` |

---

## 2. Additive Database Migrations Added

1. [supabase/migrations/20261223000001_v21_enhancements.sql](file:///c:/Projects/WealthOS/supabase/migrations/20261223000001_v21_enhancements.sql)
   - Adds non-destructive V2.1 columns (`currency`, `is_liability`, `paused_at`, `deleted_at`, updated metadata fields) to existing sync tables where absent.
   - Adds `public.user_net_worth_valuations` and `public.user_reconciliation_sessions` with `user_id` ownership, `deleted_at`, `updated_at`, composite indexes, and strict `auth.uid() = user_id` RLS policies (`SELECT`, `INSERT`, `UPDATE`, `DELETE`).
   - Preserves existing `public.profiles` schema alignment (`user_id` PK fix applied across `20261210000001_security_integrity_hardening.sql`, `20261222000001_life_events_marriage_planner.sql`, `supabase/COMPLETE_SETUP.sql`, and `supabase/functions/delete-account/index.ts`).
2. Android Room `version = 6 -> 7`
   - `AutoMigration(from = 6, to = 7)` configured in `AppDatabase.kt` with exported schema snapshot `app/schemas/app.privatemoney.data.local.AppDatabase/7.json`.
   - Zero destructive table drops (`fallbackToDestructiveMigration` disabled).

---

## 3. Production Deployment Instructions (Staged Sequence)

### Step 1: Backup Production Before Changes
- In Supabase Dashboard → **Database → Backups**, verify an up-to-date snapshot or export a `pg_dump --schema-only --data-only` before running any SQL.
- Export `.wosenc` backups from Web (`/settings → Cloud Sync & Backup`) and Android (`Settings → Cloud & Backups`).

### Step 2: Apply Supabase SQL to Staging First, Then Production
1. Apply any unapplied prerequisite migrations and `supabase/migrations/20261223000001_v21_enhancements.sql` via `supabase db push` (or Supabase SQL Editor in a single transaction).
2. Deploy updated `supabase/functions/delete-account/index.ts` if not yet redeployed (`supabase functions deploy delete-account`).
3. Verify RLS isolation using two separate non-admin accounts (User A & User B) and an anonymous client against `user_net_worth_valuations`, `user_reconciliation_sessions`, `user_life_events`, `user_transactions`, and `user_accounts`.

### Step 3: Deploy Web (`wealthos-web`) to Cloudflare Pages
1. Merge `feat/wealthos-v21` into `main` via Pull Request after reviewing diffs and CI checks (`verify.yml`).
2. Confirm Cloudflare Pages environment variables for both Preview and Production:
   - `VITE_SUPABASE_URL=https://zahzagnindkkttdpmqii.supabase.co`
   - `VITE_SUPABASE_ANON_KEY=<project anon key>`
3. Build command: `cd wealthos-web && npm ci && npm run build`, output directory: `wealthos-web/dist`.
4. After deployment, verify `/`, `/settings`, `/life-events`, `/cash-flow`, `/reconciliation`, `/subscriptions`, `/net-worth` return HTTP 200 on direct reload, serve expected `CSP`/`HSTS`/`X-Content-Type-Options` headers, and bundle `index-*.js` without errors.

### Step 4: Android APK/AAB Release Verification
1. Run `./gradlew :domain:test :app:testDebugUnitTest :app:lintDebug :app:connectedDebugAndroidTest` against a real Android device or emulator with SQLCipher + Keystore biometric lock enabled.
2. Build signed release bundle (`./gradlew :app:bundleRelease` or `assembleRelease` with release keystore outside git).
3. Test upgrading an existing v6 install to v7 without clearing app data, and verify both v1 and v2 `.wosenc` backups restore accurately.

---

## 4. Rollback & Recovery Procedures

- **Web Rollback:** In Cloudflare Pages → **Deployments**, click **Rollback to this deployment** on the prior `ad9d366` build (zero schema incompatibility since `20261223000001_v21_enhancements.sql` is strictly additive).
- **Database Rollback:** Because no existing columns/tables were dropped, old Web/Android clients continue working against the extended schema. If new tables must be removed in an emergency after backup, use an explicit additive down script only on empty/newly created tables (`user_net_worth_valuations`, `user_reconciliation_sessions`).
- **User Data Recovery:** If any local client state is disrupted, restore the pre-upgrade `.wosenc` encrypted backup via Web (`/settings → Cloud Sync & Backup → Restore Backup`) or Android (`Restore Backup`), both of which validate AES-GCM integrity, preview entity counts, check journal balance invariants, and perform atomic rollback if any record fails validation.
