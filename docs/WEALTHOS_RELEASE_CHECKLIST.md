# WealthOS — Release Checklist, Deployment & Rollback Guide

**Target Branch:** `audit/end-to-end-audit`  
**Date:** 2026-12-22

---

## 1. Pre-Deployment Checklist

- [x] Domain unit tests pass (`17` suites, `102` tests, `0` failures)
- [x] Android unit tests pass (`5` suites, `38` tests, `0` failures)
- [x] Android Lint & Debug APK build pass (`:app:lintDebug`, `:app:assembleDebug`)
- [x] Room v6 schema exported (`6.json`) with strictly additive `AutoMigration(from = 5, to = 6)`
- [x] Web unit & integration tests pass (`14` suites, `134` tests, `0` failures)
- [x] Web TypeScript & Vite production build succeed (`0` errors)
- [x] Web `npm audit` reports `0` vulnerabilities (`83` packages)
- [x] Zero float-math checks pass across Kotlin & Web financial modules
- [x] Static secret scan passes (`0` secrets in APK and Web `dist/`)
- [x] Playwright headless Chromium E2E & responsive checks pass (`1280×800`, `768×1024`, `390×844`)
- [ ] Apply Supabase migrations `20261210000001` & `20261222000001` to production DB
- [ ] Verify multi-user RLS (`User A` vs `User B` vs `anon`) against live Supabase
- [ ] Deploy Edge Functions (`delete-account`, `ai-analyze`, `ai-categorize`, `health`)
- [ ] Deploy updated `wealthos-web` build to Cloudflare Pages (`wealthos-dw9.pages.dev`)
- [ ] Run `./gradlew connectedDebugAndroidTest` on Android emulator/physical handset & verify Room upgrade from v5 -> v6 with a `.wosenc` backup first

---

## 2. Deployment Instructions

### Step 1: Take Pre-Upgrade Backups
1. Export an encrypted `.wosenc` backup from both Android Settings and Web Settings before applying migrations or upgrading the APK.

### Step 2: Apply Additive Supabase Migrations (Non-Destructive)
```powershell
cd c:\Projects\WealthOS\wealthos-web
$env:SUPABASE_DB_PASSWORD = "<YOUR_SUPABASE_DB_PASSWORD>"
npm run db:migrate
```
Or run `supabase/migrations/20261210000001_security_integrity_hardening.sql` followed by `supabase/migrations/20261222000001_life_events_marriage_planner.sql` in the Supabase SQL Editor.

### Step 3: Deploy Supabase Edge Functions
```powershell
supabase functions deploy delete-account ai-analyze ai-categorize health
```
Verify `ALLOWED_ORIGINS` includes `https://wealthos-dw9.pages.dev` and `AI_DAILY_LIMIT` is configured.

### Step 4: Deploy Web to Cloudflare Pages
```powershell
cd c:\Projects\WealthOS\wealthos-web
npm ci
npm test
npm run build
npx wrangler pages deploy dist --project-name=wealthos-dw9
```
Ensure `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are configured in Cloudflare Pages environment variables, then verify security headers with `curl -I https://wealthos-dw9.pages.dev/`.

### Step 5: Build & Install Signed Android Release
1. Tag release (`git tag v0.3.0 && git push origin v0.3.0`) to trigger `.github/workflows/release.yml`, OR build locally with your release keystore environment variables set.
2. Verify APK checksum and signer certificate before installing over an existing device build.

---

## 3. Rollback & Recovery Instructions

1. **Web Rollback**: In Cloudflare Pages → Deployments, click **Rollback to this deployment** on the previous working deployment (`745b8d2`) — zero data loss because Supabase migrations are strictly additive.
2. **Supabase Migration Rollback**: Because `20261222000001_life_events_marriage_planner.sql` only adds new `life_event*` tables and does not alter or drop existing ledger tables (`user_accounts`, `user_transactions`, `user_journal_entries`), earlier Web/Android clients continue functioning normally against the existing schema. Do **not** drop tables if users have already saved Life Events data; disable `/life-events` UI instead or restore from Supabase PITR backup if ever needed.
3. **Android Rollback**: If upgrading an existing device install encounters any issue, do **not** uninstall without exporting `.wosenc` first (or use your pre-upgrade `.wosenc` snapshot to restore onto a clean install).
