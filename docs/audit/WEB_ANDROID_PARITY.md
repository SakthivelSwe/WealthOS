# WealthOS — Web, Android & Supabase Parity Matrix

**Truthfulness Standard**: This matrix separates **Live Row Sync**, **Encrypted Snapshot Backup**, **Local-Only Device Features**, and **Platform-Specific Differences** verified directly from current source code on `audit/end-to-end-audit`.

---

## 1. Architecture & Source-of-Truth Differences

1. **Android (`app/` + `domain/`)**: **Offline-First Local Authoritative** (`SQLCipher` Room DB `pmos.db` unlocked via Android Keystore). All daily ledger operations run instantaneously offline.
   - **Sync (`SupabaseSyncService.kt`)**: **Manual / on-launch two-way sync of 8 core tables** (`user_categories`, `user_accounts`, `user_transactions`, `user_journal_entries`, `user_goals`, `user_debts`, `user_chit_funds`, `user_recurring_transactions` including new `auto_post` schema parity). It is **NOT** WebSocket realtime and does **not** sync `salary_cycles`, `sinking_funds`, `merchant_rules`, `mandates`, `user_monthly_plans`, `user_budgets`, `user_notifications`, `user_settings`, or `user_financial_profiles`.
   - **Backup (`CloudSyncService.kt`)**: Uploads/downloads encrypted `.wosenc` (`WOSB` v1) snapshots containing accounts, categories, transactions (including soft-deleted tombstones), journal entries, goals, debts, chit funds, and recurring rules to/from the private Supabase `backups` bucket or local share sheet.
2. **Web (`wealthos-web/`)**: **Cloud-Authoritative (`Supabase Postgres`) + Offline Cache Fallback**.
   - **Realtime Sync (`useData.tsx`)**: Subscribes to `postgres_changes` across all user tables (now including `user_categories`). Uses `localStorage` (`wealthos_v2_<uid>_*`) for cached read resilience; writes warn/fail locally if Supabase writes fail without silently reporting full cloud success (`ImportResult.partialSuccess`).
   - **Backup (`backupCrypto.ts` + `backupRestore.ts`)**: Exports/imports `.wosenc` (`WOSB` v1) covering budgets, settings, salary cycles, financial profiles, sinking funds, mandates, merchant rules, and monthly plans in addition to the 8 Android tables, normalizing camelCase ↔ snake_case transparently.

---

## 2. Feature & Security Parity Matrix

| Capability | Web (`wealthos-web`) | Android (`app/`) | Backend / Notes | Parity Status |
| :--- | :---: | :---: | :--- | :---: |
| **Email + Password Auth / Sign-Up / Recovery** | Full + Cancel Recovery | Full (`SupabaseAuthService`) | Strictly HTTPS + host validated on both | **Matched** |
| **Email OTP Auth** | Supported (dev fallback strictly blocked in prod) | Supported via GoTrue | Same Supabase Auth endpoint | **Matched** |
| **Full Account Deletion (`auth.users` + Data + Storage)** | Calls `delete-account` Edge Function + fallback cleanup | `deleteCloudAndLocalAccount` calls `delete-account` Edge Function + local DB wipe | Requires deploying `supabase/functions/delete-account` + `20261210000001` | **Aligned (Deploy Pending)** |
| **Encrypted `.wosenc` Backup / Restore** | Min 6-char passphrase, 50 MB guard, normalizes Android camelCase | Min 6-char passphrase prompt, 50 MB streaming cap, atomic Room TX + balanced journal verification | Identical PBKDF2-HMAC-SHA256 (100k) + AES-GCM-256 + AAD format | **Aligned** |
| **CSV / TSV Bank Statement Import** | Streaming size/binary guard, previews before commit, safe transfer reclassification | Bounded 10 MB stream read, magic-byte binary rejection, `Currency` & type mapping fixed | Both share Axis & HDFC vectors | **Aligned** |
| **CSV Export Formula Injection Shield** | Escapes leading whitespace/control chars + `= + - @` (`SettingsPage.tsx`) | Escapes leading whitespace/control chars + `= + - @` (`CsvFormat.escapeText`) | Identical spreadsheet safety | **Matched** |
| **Money String Parsing (`Rs. 1,500.00`)** | `parseMoney` strips prefix dots | `Money.parseIndian` strips prefix dots | Both yield `150000` paise | **Matched** |
| **Biometric App Lock & `FLAG_SECURE`** | N/A (Browser session + Signout cache wipe + Privacy Masking) | Default `FLAG_SECURE = true`, idle timer, biometric re-auth before opt-out | Android OS native protections | **Platform-Appropriate** |
| **AI Coach & Categorizer** | Edge Function (`ai-analyze`, `ai-categorize`) with `https:` citation filter | `GeminiAIService` remote + explicit `(Local Rule Heuristic)` fallback label | AI strictly read-only on both platforms | **Aligned** |
| **Planning Sync to Cloud** | Full cloud persistence across all 17 tables | `salary_cycles`, `sinking_funds`, `merchant_rules`, `mandates`, `user_monthly_plans`, `user_budgets`, `user_settings`, `user_financial_profiles` remain local Room + `.wosenc` only | Tracked in `REMEDIATION_PLAN.md` as P1 enhancement | **Partial Parity (Documented)** |
| **Nightly Check-In / Bills Notification** | Modal in UI; user-scoped cooldown `localStorage` | AlarmManager + WorkManager `RecurringWorker` w/ `VISIBILITY_PRIVATE` mask & catch-up | Native background scheduling on Android only | **Platform-Appropriate** |
