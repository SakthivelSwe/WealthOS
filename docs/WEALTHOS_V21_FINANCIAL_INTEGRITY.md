# WealthOS V2.1 — Financial Integrity Audit & Remediation Report

**Branch:** `feat/wealthos-v21` (from `main` `ad9d3661f6123cfafec51f8eaebc94fb189c15a2`)  
**Scope:** `:domain`, `:app`, `wealthos-web`, `shared-test-vectors/`

---

## 1. Core Financial Invariants Enforced

1. **Integer Minor Units & BigInt Arithmetic:** All monetary calculations across `:domain` (`Money`, `JournalPosting`, `AllocationEngine`, `DebtPayoff`, `EmiSimulator`, `SipProjection`, `LifeEventsEngine`, `CashFlowForecastEngine`, `SubscriptionsEngine`, `NetWorthEngine`) and `wealthos-web/src/lib/` operate strictly on integer minor units (`Long` / `BigInt`) with documented `HALF_UP` rounding.
2. **Currency-Specific `minorUnit` (INR=2, JPY=0, KWD=3, USD/EUR/GBP=2):**
   - Added `Currency.KWD` to [Money.kt](file:///c:/Projects/WealthOS/domain/src/main/kotlin/app/privatemoney/domain/model/Money.kt) and [types/index.ts](file:///c:/Projects/WealthOS/wealthos-web/src/types/index.ts).
   - Fixed hardcoded `/ 100` & `* 100` bugs in `Dashboard.tsx` chart tooltips, `InsightsPage.tsx` chart tooltips, `AccountsPage.tsx`, `LedgerPage.tsx`, `PlansPage.tsx` (category budget modal), `PlansScreen.kt`, `GeminiAIService.kt`, `Baseline.kt`, `baseline.ts`, `StatementParser.kt`, and `statementParser.ts` (`parseMoney`, `minorToInputString`, and `currencyDivisor = Math.pow(10, minorUnit)`).
   - Fixed `BigInt` formatting/math in `formatMoney` (`types/index.ts`), `allocation.ts`, `debtPayoff.ts`, `sipProjection.ts`, `emiSimulator.ts`, and `healthRules.ts`, and removed `parseFloat` from `DebtSimulatorTab.tsx` (`parseAprToBps`).
3. **Authoritative Derived Account Balances:**
   - Verified `useData.tsx` derives and exports `computedAccounts` (`opening_balance_minor + SUM(non-deleted journal entries)`) and `netWorthByCurrency` (`computeNetWorthByCurrency`).
4. **Double-Entry Ledger & Transfer Separation:**
   - Enforced balanced zero-sum journal legs (`JournalPosting.isBalanced` on Android, `validateBalancedJournal` on Web `addTransaction`, `updateTransaction`, and `importAllData`).
   - Fixed `forensics.ts` to skip own-account transfers (`to_account_id` / `isSelfTransfer`) while preserving `UPI_P2A` cash-leak heuristics.
   - Fixed `StatementParser.kt` so incoming self-transfer credits map cleanly instead of inverting into debits; updated `ImportViewModel.kt` to retain `Classifier` category/emotion/jar classification and `rrn`.
   - Enforced non-null `category_id` (`cat_other` / `cat_income_other`) on Web manual `EXPENSE`/`INCOME` submissions (`LedgerPage.tsx`, `NewTransactionModal.tsx`), and currency mismatch validation in `LedgerRepository.kt:replace()` and `record()`.
5. **Multi-Currency Isolation:**
   - Filtered totals by active currency in `PlansViewModel.kt`, `InsightsViewModel.kt`, `PlansPage.tsx`, `Dashboard.tsx`, `InsightsPage.tsx`, `CashFlowForecastEngine`, `SubscriptionsEngine`, and segregated `NetWorthEngine` strictly by currency.
6. **Life Events & Marriage Planner Invariants:**
   - Enforced matching account currency on payment, contribution deposit, and internal savings transfer (`LifeEventRepository.kt`, `useData.tsx`).
   - Fixed `deleteSavingsAllocation` to soft-delete linked `TRANSFER` journal transactions and reverse goal contribution increments atomically.
   - Fixed `upsertContribution` to soft-delete stale ledger `INCOME` entries and post reconciled amounts when `receivedMinor` changes.
   - Made `upsertCategoryBudget` use deterministic `lecb_${eventId}_${categoryId}` IDs on both platforms.

---

## 2. Static Float-Math Verification
- `wealthos-web/src/lib/**/*.ts` (`parseFloat`): **0 matches**.
- `domain/src/main/kotlin/**/*.kt` (`.toDouble()` / `.toFloat()` / `Double.` / `Float.`): **0 financial matches** (only `DuplicateDetector.kt:87` string Levenshtein similarity score).
