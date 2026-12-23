# WealthOS V2.1 — Security & Privacy Hardening Report

---

## 1. Critical Security & Privacy Fixes Implemented

1. **Dependency Vulnerability Resolved:**
   - Executed `npm audit fix` in `wealthos-web`, eliminating the `es-toolkit` advisory (`GHSA-mc5p-3gj7-h877`); verified `npm audit` reports `0` known vulnerabilities.
2. **Android Re-Authentication Bypass Closed ([MainActivity.kt](file:///c:/Projects/WealthOS/app/src/main/kotlin/app/privatemoney/MainActivity.kt)):**
   - Previously, `promptReauth` silently invoked `onVerified(true)` whenever `BiometricAuth.isAvailable(this)` was `false` (blocking screenshot disable, app-lock disable, or vault deletion without verification).
   - Fixed to require an explicit `AlertDialog` security confirmation (`CONFIRM` phrase entry) when device biometrics are unavailable.
3. **Database `profiles.user_id` & Complete Account Deletion:**
   - Fixed all SQL RLS & helper references from nonexistent `profiles.id` to `profiles.user_id` across migrations `20261210000001`, `20261222000001`, [COMPLETE_SETUP.sql](file:///c:/Projects/WealthOS/supabase/COMPLETE_SETUP.sql), [delete-account/index.ts](file:///c:/Projects/WealthOS/supabase/functions/delete-account/index.ts), and `20261223000001_v21_enhancements.sql`.
   - Updated Web client fallback (`useAuth.tsx`) and Postgres `delete_my_user_data()` to clean all 35 user-owned tables and recursive `event-attachments` storage paths.
4. **Magic-Byte Attachment Upload Validation ([useData.tsx](file:///c:/Projects/WealthOS/wealthos-web/src/hooks/useData.tsx)):**
   - `uploadLifeEventAttachment` now reads the file header and verifies binary signatures for JPEG (`FF D8 FF`), PNG (`89 50 4E 47`), WebP (`RIFF....WEBP`), and PDF (`%PDF`) before calling Supabase Storage, preventing MIME-type spoofing.
5. **Lock-Screen Privacy & Notification Hygiene ([NotificationHub.kt](file:///c:/Projects/WealthOS/app/src/main/kotlin/app/privatemoney/notification/NotificationHub.kt), `NightlyReminderReceiver.kt`, `DailyCheckInWorker.kt`, `RecurringWorker.kt`):**
   - Unified lock-screen redaction across `hideSensitiveNotificationDetails` and `maskAmounts` with `VISIBILITY_PRIVATE` + generic `publicVersion`.
   - Enforced `isQuietHours(settings)` across all notification dispatchers and added deterministic `dedupKey` deduplication in `NotificationRepository`.
6. **Additive Database RLS for V2.1 Tables (`20261223000001_v21_enhancements.sql`):**
   - Enabled strict RLS (`(SELECT auth.uid()) = user_id` for `authenticated` only) on `user_net_worth_valuations` and `user_reconciliation_sessions`.

---

## 2. Live HTTP & Environment Verification Notes
- Live Cloudflare Pages deployment (`https://wealthos-dw9.pages.dev/`) verified serving strict CSP, `Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Permissions-Policy`, and `Cache-Control: no-cache, no-store, must-revalidate` on HTML.
- Note on unverified external runtime targets: No live non-admin multi-user Supabase integration test or `adb` physical device run was possible in this environment (no Supabase service/user test credentials or `adb` device attached). No claims are made for unexecuted hardware/cloud runtime steps; static RLS, SQL verification (`verify_sql.py`), and client/Android unit suites all passed locally.
