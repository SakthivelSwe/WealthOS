# WealthOS — Security & Privacy Review

**Date:** 2026-12-22  
**Branch:** `audit/end-to-end-audit`

---

## 1. Security Controls Verified Across Existing & New Modules

1. **Zero Hardcoded Secrets & Supply Chain Hygiene**:
   - No `GEMINI_API_KEY`, Supabase `service_role` keys, or AWS/PEM credentials exist in Web bundles (`wealthos-web/dist/`), Android APK (`app-debug.apk`), or tracked Git files (`0` secret hits).
   - `npm audit fix` resolved the `vite` critical advisory (`GHSA-p4f5-76q4-ffq7`), bringing `wealthos-web` to **`0` vulnerabilities across `83` packages**.
2. **Row Level Security (RLS) & Multi-Tenant Isolation**:
   - Every new Supabase table (`life_events`, `life_event_dates`, `life_event_categories`, `life_event_category_budgets`, `life_event_vendors`, `life_event_expenses`, `life_event_payments`, `life_event_contributions`, `life_event_savings_allocations`, `life_event_funding_scenarios`, `life_event_loan_offers`, `life_event_attachments`) enables RLS with `(SELECT auth.uid()) = user_id` for `authenticated` only.
   - All 4 pre-existing `SECURITY DEFINER` RPCs (`replace_journal_entries`, `get_account_balance_totals`, `get_period_totals`, `get_safe_to_spend`) enforce `auth.uid()` parity and revoke `anon`/`PUBLIC` execute permissions (`20261210000001`).
   - `delete_my_user_data()` and `supabase/functions/delete-account/index.ts` purge all 12 new Life Events tables and the private `event-attachments` Storage bucket alongside `backups` and `auth.users`.
3. **Attachment Upload & MIME/Size Validation**:
   - Client (`useData.tsx`), PostgreSQL `CHECK` constraint (`life_event_attachments`), and Supabase Storage bucket `event-attachments` (`public = false`) enforce a strict `10 MB` (`10,485,760` bytes) cap and MIME allowlist (`image/jpeg`, `image/png`, `image/webp`, `application/pdf`), scoped to `<userId>/<eventId>/...` storage folders.
4. **CSV Export Formula Injection Shield**:
   - Both Web (`SettingsPage.tsx`, `LifeEventsReportsTab.tsx`) and Android (`CsvFormat.escapeText`) prefix cells starting with whitespace/control characters followed by `= + - @` or `\t \r \n` with `'`.
5. **Local Storage & Android Encryption**:
   - Android `pmos.db` uses SQLCipher AES-256 with Keystore-wrapped 32-byte key (`DatabaseFactory.kt`), `AppSettings` encrypts cloud tokens via `KeystoreKeyWrapper`, and `FLAG_SECURE` (`blockScreenshots = true`) is enabled by default.
   - Android lock-screen notifications (`NotificationHub.sendLifeEventReminder` & `sendBillDueReminder`) use `VISIBILITY_PRIVATE` with sanitized `publicVersion` and mask amounts/titles when `maskAmounts` is enabled.
6. **AI Data Minimization & Read-Only Guardrails**:
   - AI explanations in `/life-events` and `/insights` send only precomputed integer aggregates, never raw attachments or credentials, and never mutate budgets, transactions, or balances.
7. **Loan Simulator Neutrality**:
   - The Loan & Funding Simulator never pulls user data into third-party lender systems, never auto-recommends or initiates personal loans, and always displays `"Illustrative calculation only. Actual lender terms may differ."`.

---

## 2. Residual Operational Security Actions (Pre-Production)
- Deploy `20261210000001_security_integrity_hardening.sql` and `20261222000001_life_events_marriage_planner.sql` to Supabase and execute a two-user (`User A` vs `User B` vs `anon`) RLS verification query.
- Deploy updated Edge Functions (`delete-account`, `ai-analyze`, `ai-categorize`, `health`) to Supabase.
- Redeploy `wealthos-web` to Cloudflare Pages so `public/_headers` (CSP, HSTS, X-Frame-Options, Referrer-Policy, Permissions-Policy) and the Vite/Router security fixes take effect on `https://wealthos-dw9.pages.dev/`.
