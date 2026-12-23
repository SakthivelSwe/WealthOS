# WealthOS V2.1 — Cross-Platform Sync & Encrypted Backup Architecture

---

## 1. Android ↔ Web Cloud Synchronization (`SupabaseSyncService.kt` & `useData.tsx`)

### Entity Coverage Matrix (25 User-Owned Tables)
Both Android `SupabaseSyncService` and Web `DataProvider` (`useData.tsx`) synchronize:
1. Core Ledger & Master Data: `user_categories` (incl. `budget_limit_minor`, `updated_at`, `deleted_at`), `user_accounts` (incl. `account_role`, `bank_name`, `interest_rate_percent_bps`, `monthly_emi_paise`, `outstanding_paise`, `is_bnpl`, `deleted_at`), `user_transactions` (incl. `jar_bucket`, `spend_emotion_tag`, `payment_rail`, `rrn`, `counterparty_name`, `vpa`, `import_batch_id`, `user_overridden`, `is_recurring_mandate`, `deleted_at`), `user_journal_entries`.
2. Planning & Subscriptions: `user_goals`, `user_debts`, `user_chit_funds`, `user_recurring_transactions` (incl. `auto_post`, `renewal_date`, `reminder_days_before`, `cancellation_notes`, `archived`, `last_amount_minor`, `price_history`, `deleted_at`), `user_budgets`, `user_monthly_plans`, `salary_cycles`, `sinking_funds`, `mandates`, `merchant_rules`, `user_settings` (account-wide financial preferences), `user_financial_profiles`.
3. Life Events & Marriage Planner: `life_events`, `life_event_dates`, `life_event_categories`, `life_event_category_budgets`, `life_event_vendors`, `life_event_expenses`, `life_event_payments`, `life_event_contributions`, `life_event_savings_allocations`, `life_event_funding_scenarios`, `life_event_loan_offers`, `life_event_attachments`.
4. V2.1 Modules: `user_net_worth_valuations`, `user_reconciliation_sessions`.

### Sync Reliability Guarantees
- **Pagination & Batching:** All Android pulls use 1,000-row ranged `httpGetPaged`; Web uses paginated `fetchAllRows`; Android pushes batch in 200-row chunks.
- **Deterministic Last-Write-Wins (LWW) + Conflict Detection:** Records compare `updated_at` epoch milliseconds. If both local and remote changed since `lastSyncTimestamp`, LWW resolves by higher `updated_at`, increments `conflictCount`, and sets `SyncStatus.CONFLICT_DETECTED`. Remote `TxnEntity` updates use `@Update` (`updateTxns`) rather than `OnConflictStrategy.REPLACE` so SQLite `ON DELETE CASCADE` never wipes local `JournalEntryEntity` rows.
- **Tombstone Propagation:** Soft deletions (`deleted_at`) sync bidirectionally; deleted Android transactions delete stale remote `user_journal_entries` so Web balances remain exact.
- **Token Refresh:** `SupabaseAuthService.refreshSessionIfNeeded()` refreshes expired JWTs once via `/auth/v1/token?grant_type=refresh_token` when Android receives HTTP `401`.
- **Web Offline Outbox & Honest Status (`SyncStatus`):** Failed or offline Web mutations enqueue into `localStorage` (`outbox`) and auto-flush on `window` `'online'` events; `SyncStateSnapshot` (`SYNCED`, `PENDING`, `OFFLINE`, `FAILED`, `CONFLICT_DETECTED`) is displayed in both `SettingsPage.tsx` and Android `SupabaseLoginSheet.kt`.

---

## 2. Encrypted Backup & Restore (`.wosenc`)

- **Cipher & Wire Format:** `PBKDF2WithHmacSHA256` (100,000 iterations, 16-byte salt, 12-byte IV, AES-GCM-256) with `METADATA_BYTES` bound via AEAD AAD and SHA-256 checksum verification (`WOSB` magic).
- **Backward & Cross-Platform Compatibility:** Both Web (`backupCrypto.ts`) and Android (`CloudSyncService.kt`) accept `version = 1` and `version = 2` envelopes and parse both `camelCase` and `snake_case` JSON properties (`optStringLenient`, `normalizeBackupPayloadToDb`).
- **Complete Coverage:** Exports and restores `accounts`, `categories`, `txns`, `journal_entries`, `goals`, `debts`, `chits`, `recurring`, `budgets`, `settings`, `salary_cycles`, `net_worth_valuations`, `reconciliation_sessions`, and all 12 `life_event*` tables without losing existing user data.
- **Atomic Web Restore & Journal Check:** `useData.tsx:importAllData` validates per-transaction zero-sum balance via `validateBalancedJournal` and captures a full pre-import snapshot of React state and `localStorage` to roll back atomically if any error occurs.
