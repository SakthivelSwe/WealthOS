# WealthOS — Marriage & Life Events Financial Planner Architecture

**Version:** 1.0  
**Author:** Lead Architect (Phase 0)  
**Target Platforms:** Pure Kotlin (`:domain`), Android (`:app` Room v6 + Jetpack Compose), Web (`wealthos-web` React 19 + TS), Supabase PostgreSQL + RLS

---

## 1. Core Architectural Principles

1. **Event-Agnostic Foundation, Marriage-First Experience**:
   - The underlying domain and database model `LifeEvent` supports `MARRIAGE`, `HOME_PURCHASE`, `VEHICLE_PURCHASE`, `EDUCATION`, `EMERGENCY_FUND`, `FAMILY_FUNCTION`, `TRAVEL`, and `OTHER`.
   - `MARRIAGE` is the flagship template with wedding-specific milestones (Engagement, Wedding, Reception, Haldi/Sangeet/Custom dates), 8 curated default category groups, vendor tracking, and family contribution tracking.
2. **Three-Layer Financial Separation (No Double Counting)**:
   - **Layer A — Planning Records**: Estimated total budget, category budgets, `PLANNED` / `QUOTED` expenses, `EXPECTED` family contributions, monthly savings targets, and funding/loan simulations. **Zero impact on account balances or ledger.**
   - **Layer B — Financial Commitments**: `AGREED` vendor contracts, `ADVANCE_PAID` / `PARTIALLY_PAID` remaining payables, upcoming due dates. **Tracked as outstanding event obligations, distinct from cash spent.**
   - **Layer C — Actual Money Movements (Ledger-Authoritative)**: Real payments (`ADVANCE`, `INSTALLMENT`, `FINAL`), `REFUND`s, `RECEIVED` family contributions deposited into a real account, internal savings transfers to a dedicated goal/account, and loan disbursements/repayments. **Recorded in `txn` + balanced `journal_entry` rows via `LedgerRepository` (Android) and `addTransaction`/`updateTransaction`/`deleteTransaction` (Web).**
3. **Zero-Float Integer Minor-Unit & Exact Decimal Arithmetic**:
   - All monetary amounts stored as `Long` (Kotlin) / integer `number` (`bigint` in Postgres), representing minor units (e.g., paise for INR).
   - Interest rates stored in basis points (`interestRateBps`: e.g., `11.50%` = `1150` bps) or exact decimal string (`BigDecimal` in Kotlin, scaled `BigInt` in TypeScript) with `HALF_UP` rounding and final-EMI absorption.

---

## 2. Shared Financial Formulas & Invariants

### 2.1 Expense & Payment Lifecycle
For an `EventExpense`:
- `estimatedAmountMinor >= 0` (planned/quoted amount)
- `agreedAmountMinor >= 0` (final agreed amount; if unset, `estimatedAmountMinor`)
- `paidMinor = SUM(payments where kind IN ('ADVANCE', 'PAYMENT'))`
- `refundedMinor = SUM(payments where kind == 'REFUND')`
- `netPaidMinor = max(0, paidMinor - refundedMinor)` (if `refundedMinor > paidMinor`, reject or clamp invariant)
- `remainingPayableMinor`:
  - If `status == 'CANCELLED'` or `status == 'REFUNDED'`: `0`
  - Else: `max(0, agreedAmountMinor - netPaidMinor)`
- **Invariants**:
  - A new payment (`ADVANCE` or `PAYMENT`) of `amountMinor > 0` MUST NOT exceed `remainingPayableMinor` unless the user explicitly adjusts `agreedAmountMinor` first.
  - A `REFUND` of `amountMinor > 0` MUST NOT exceed `netPaidMinor`.
  - Advance is stored as a `LifeEventPayment(kind = 'ADVANCE')` (not added on top of `paidMinor` separately), preventing advance double-counting.
  - Deleting an expense soft-deletes or reverses its linked ledger transactions cleanly; editing payment amounts reconciles the linked ledger transaction atomically.

### 2.2 Vendor Balance & Quotation Savings
For an `EventVendor`:
- `quotedMinor`, `agreedMinor` (defaults to `quotedMinor` if not negotiated yet)
- `quotationSavingsMinor = max(0, quotedMinor - agreedMinor)` (if `agreedMinor > 0 && quotedMinor > agreedMinor`)
- `advancePaidMinor` & `totalPaidMinor`: derived from linked `LifeEventPayment` records (or vendor advance synced as an expense payment — never summed twice!)
- `remainingOutstandingMinor = max(0, agreedMinor - totalPaidMinor)`
- **Example Verification**: Quoted `₹80,000`, Agreed `₹70,000`, Advance `₹20,000` → Quotation Savings = `₹10,000`, Total Paid = `₹20,000`, Remaining Outstanding = `₹50,000`.

### 2.3 Family Contributions
For `EventContribution`:
- `expectedMinor >= 0`, `receivedMinor >= 0`
- `status`: `'EXPECTED' | 'PARTIAL' | 'RECEIVED' | 'WAIVED'`
- **Invariant**: `expectedMinor` is NEVER counted in `availableEventFundsMinor`. Only `receivedMinor` (from `PARTIAL`/`RECEIVED` entries) counts toward confirmed available funds. Multiple contributions from the same contributor are allowed as separate rows or linked receipts.

### 2.4 Dashboard Totals (Zero Double-Counting)
Given active (non-cancelled) expenses, vendors, contributions, and savings allocations for an event:
- `totalEstimatedBudgetMinor` = Event `estimatedBudgetMinor` (and reconciled against sum of category budgets `sumCategoryBudgetsMinor`, surfacing a variance indicator if category budgets exceed event budget).
- `totalCommittedMinor` = `SUM(expense.agreedAmountMinor)` for expenses with status in `('QUOTED', 'ADVANCE_PAID', 'PARTIALLY_PAID', 'FULLY_PAID')`.
- `totalPaidMinor` = `SUM(expense.netPaidMinor)` across all expenses (this is actual cash paid out).
- `outstandingPayablesMinor` = `SUM(expense.remainingPayableMinor)` across active non-cancelled expenses.
- `spentPlusCommittedMinor` = `totalCommittedMinor` (already equals `totalPaidMinor + outstandingPayablesMinor` for committed items; never add `paid` + `committed`!).
- `projectedFinalExpenditureMinor` = `totalPaidMinor + outstandingPayablesMinor + SUM(planned expense.estimatedAmountMinor where status == 'PLANNED')` (or `max(totalEstimatedBudgetMinor, committed + planned)` shown clearly with breakdown).
- `availableSavingsMinor` = `event.personalSavingsMinor + SUM(savingsAllocations.actualSavedMinor)` (clamped `>= 0`).
- `receivedContributionsMinor` = `SUM(contribution.receivedMinor)`.
- `expectedRemainingContributionsMinor` = `SUM(max(0, contribution.expectedMinor - contribution.receivedMinor))` where `status != 'WAIVED'`.
- `borrowedProceedsMinor` = `SUM(confirmed loan funding scenario proceeds allocated to event)`.
- `confirmedFundingMinor` = `availableSavingsMinor + receivedContributionsMinor + borrowedProceedsMinor`.

### 2.5 Monthly Savings Gap Formula
- `remainingTargetCostMinor` = `max(totalEstimatedBudgetMinor, totalCommittedMinor + plannedOnlyMinor)` (using `totalEstimatedBudgetMinor` as baseline, or `max(totalEstimatedBudgetMinor, projectedFinalExpenditureMinor)` — let's make both `budgetTargetMinor` and `projectedOvershootMinor` explicit, using `effectiveTargetMinor = totalEstimatedBudgetMinor` when budget > 0, and showing warning if projected > budget).
- Actually per spec §6.7:
  - `remainingFundingGapMinor = max(0, totalEstimatedBudgetMinor - availableSavingsMinor - receivedContributionsMinor - otherConfirmedFundingMinor)`
  - Also compute `netUncoveredGapAfterPaidMinor = max(0, (totalEstimatedBudgetMinor - totalPaidMinor) - max(0, availableSavingsMinor - 0))`? Wait — careful! Look closely at what happens once expenses are ALREADY paid out of savings vs out of pocket!
  - Let's define this cleanly and unambiguously:
    - If `personalSavingsMinor` represents savings earmarked/available **now** (plus `savingsAllocations` reserved for the event, plus `receivedContributionsMinor`), and some expenses have already been paid (`totalPaidMinor`):
    - Total remaining cost still to fund = `max(0, totalEstimatedBudgetMinor - totalPaidMinor)` OR total event cost `totalEstimatedBudgetMinor` minus cumulative funds raised/allocated (`cumulativePaidFromEvent + remainingAvailableEventSavings + receivedContributionsNotYetSpent + confirmedLoans`).
    - To prevent double-counting when a user pays a ₹20,000 advance out of their ₹1,00,000 earmarked wedding fund, we track `fundingSource`:
      - Total Event Cost = `totalEstimatedBudgetMinor`
      - Confirmed Funding Pool = `availableSavingsMinor` (remaining unspent savings allocated) + `receivedContributionsMinor` (or unspent portion) + `totalPaidMinor` (already paid toward the event!) + `otherConfirmedFundingMinor`.
      - Let's verify: Suppose Budget = ₹10,00,000. Initially Paid = ₹0, Available Savings = ₹2,00,000, Received Contributions = ₹1,00,000. Confirmed = ₹3,00,000. Gap = ₹7,00,000.
      - Now user pays ₹50,000 advance *from their event savings* (or linked account): if they reduce `availableSavingsMinor` by ₹50,000 (now ₹1,50,000) while `totalPaidMinor` increases by ₹50,000, then `Paid (₹50k) + Available (₹1.5L) + Contributions (₹1L) = ₹3,00,000`, so Gap remains **₹7,00,000**! If instead they paid ₹50,000 from fresh monthly salary (without touching the ₹2L savings), `Paid (₹50k) + Available (₹2L) + Contributions (₹1L) = ₹3.5L`, so Gap shrinks to **₹6.5L**!
      - We will document this exact invariant (`remainingFundingGap = max(0, targetCost - (totalPaid + availableSavings + unspentConfirmedFunding))`, or when user links a dedicated savings account/goal, `availableSavings` reflects its live ledger balance minus already-spent event outlays from other sources) and include explicit unit tests for all cases:
        1. Zero budget (`0` gap, `0` monthly required)
        2. Negative funding gap (surplus -> `0` gap, surplus reported separately)
        3. Zero remaining months (`remainingMonths == 0` -> full gap due immediately, `isImmediate = true`)
        4. Past wedding date (`daysRemaining < 0`, `remainingMonths == 0`, `isPastDue = true`)
        5. Wedding date changed (recalculates `remainingMonths` deterministically from `today` to `targetDate`)
        6. Uncertain contributions (excluded from confirmed gap until `RECEIVED`)
        7. Internal transfer between own accounts (`type = 'TRANSFER'` -> never counted as income or expense).

### 2.6 Extended EMI & Loan Comparison Engine
Extends `EmiSimulatorEngine` (`EmiSimulator.kt` & `emiSimulator.ts`):
- Inputs: `principalMinor`, `annualRateBps` (or exact decimal string, e.g. `"11.25"`), `tenureMonths`, `processingFeeMinor` (or `processingFeeBps`), `gstOnFeeBps` (e.g. `1800` = 18%), `additionalChargesMinor`, `repaymentMethod` (`REDUCING_BALANCE` | `ZERO_INTEREST`), `firstPaymentDate` (ISO `yyyy-MM-dd`).
- Outputs:
  - `monthlyEmiMinor`
  - `finalPaymentMinor` (absorbs final rounding tail, clamped `>= 0`)
  - `totalInterestMinor`
  - `totalPrincipalRepaidMinor` (`== principalMinor`)
  - `totalRepaymentMinor` (`principalMinor + totalInterestMinor`)
  - `processingFeeMinor`, `gstOnProcessingFeeMinor`, `upfrontFeesMinor = processingFeeMinor + gstOnProcessingFeeMinor + additionalChargesMinor`
  - `totalBorrowingCostMinor = totalInterestMinor + upfrontFeesMinor`
  - `effectiveTotalOutflowMinor = principalMinor + totalBorrowingCostMinor`
  - `schedule`: array of `{ installmentNumber, dueDate, openingBalanceMinor, emiMinor, principalMinor, interestMinor, closingBalanceMinor }`
- **Affordability & Comparison**:
  - Compares multiple offers side-by-side against `monthlyIncomeMinor`, `existingEmisMinor`, `regularMonthlyExpensesMinor`, and `declaredRepaymentBudgetMinor`.
  - Computes `postEmiDisposableMinor = monthlyIncomeMinor - existingEmisMinor - regularMonthlyExpensesMinor - newEmiMinor`.
  - Displays mandatory disclaimer: *"Illustrative calculation only. Actual lender terms may differ."*
  - Never auto-recommends or initiates personal loans.

---

## 3. Additive Database Schema Plan

### 3.1 New Tables (Supabase PostgreSQL + Room v6)
All new tables carry `id text`, `user_id uuid` (Supabase), `created_at bigint`, `updated_at bigint`, `deleted_at bigint` (where soft-delete applies), and strict Supabase RLS (`auth.uid() = user_id`):
1. `life_events` (`id`, `user_id`, `event_type`, `name`, `primary_date`, `city`, `venue`, `currency`, `estimated_budget_minor`, `personal_savings_minor`, `monthly_saving_capacity_minor`, `notes`, `status` [`ACTIVE` | `ARCHIVED` | `COMPLETED`], `linked_account_id`, `linked_goal_id`, `created_at`, `updated_at`, `deleted_at`)
2. `life_event_dates` (`id`, `user_id`, `event_id`, `label`, `event_date`, `notes`, `sort_order`, `created_at`, `updated_at`)
3. `life_event_categories` (`id`, `user_id`, `name`, `group_code`, `is_custom`, `sort_order`, `archived`, `created_at`, `updated_at`) — user-scoped reusable categories (seeded once per user, never duplicated per event!)
4. `life_event_category_budgets` (`id`, `user_id`, `event_id`, `category_id`, `allocated_minor`, `notes`, `created_at`, `updated_at`) — unique `(event_id, category_id)`
5. `life_event_vendors` (`id`, `user_id`, `event_id`, `name`, `category_id`, `contact_number`, `location`, `quoted_minor`, `agreed_minor`, `due_date`, `agreement_notes`, `rating`, `created_at`, `updated_at`, `deleted_at`)
6. `life_event_expenses` (`id`, `user_id`, `event_id`, `category_id`, `vendor_id`, `title`, `estimated_minor`, `agreed_minor`, `status`, `expense_date`, `due_date`, `payment_method`, `payment_account_id`, `invoice_number`, `notes`, `is_actual`, `created_at`, `updated_at`, `deleted_at`)
7. `life_event_payments` (`id`, `user_id`, `event_id`, `expense_id`, `txn_id`, `payment_kind` [`ADVANCE` | `INSTALLMENT` | `FINAL` | `REFUND`], `amount_minor`, `payment_date`, `payment_method`, `account_id`, `reference_note`, `created_at`, `updated_at`, `deleted_at`)
8. `life_event_contributions` (`id`, `user_id`, `event_id`, `contributor_name`, `relationship_label`, `expected_minor`, `received_minor`, `contribution_date`, `method`, `account_id`, `txn_id`, `status` [`EXPECTED` | `PARTIAL` | `RECEIVED` | `WAIVED`], `notes`, `created_at`, `updated_at`, `deleted_at`)
9. `life_event_savings_allocations` (`id`, `user_id`, `event_id`, `month` [`YYYY-MM`], `planned_minor`, `actual_saved_minor`, `from_account_id`, `to_account_id`, `goal_id`, `txn_id`, `allocation_date`, `notes`, `created_at`, `updated_at`, `deleted_at`)
10. `life_event_funding_scenarios` (`id`, `user_id`, `event_id`, `name`, `personal_savings_minor`, `monthly_savings_minor`, `savings_months`, `confirmed_contributions_minor`, `eligible_cash_minor`, `loan_principal_minor`, `other_funding_minor`, `other_funding_label`, `notes`, `is_selected`, `created_at`, `updated_at`)
11. `life_event_loan_offers` (`id`, `user_id`, `event_id`, `lender_label`, `principal_minor`, `annual_rate_bps`, `tenure_months`, `processing_fee_minor`, `gst_on_fee_bps`, `additional_charges_minor`, `repayment_method`, `first_payment_date`, `notes`, `created_at`, `updated_at`)
12. `life_event_attachments` (`id`, `user_id`, `event_id`, `expense_id`, `vendor_id`, `file_name`, `mime_type`, `byte_size`, `storage_path`, `local_uri`, `created_at`, `deleted_at`)

### 3.2 Zero Destructive Migration Guarantee
- All existing tables (`account`, `category`, `txn`, `journal_entry`, `goal`, `debt`, `chit_fund`, `recurring_txn`, `app_notification`, `salary_cycles`, and Supabase `user_*` tables) remain untouched.
- Room `AppDatabase` upgrades `5 -> 6` via additive `AutoMigration(from = 5, to = 6)` with `6.json` exported and verified by automated migration tests from v1..v5 -> v6.
- Supabase migration `20261222000001_life_events_marriage_planner.sql` adds only `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, RLS policies, Realtime publication entries, private `event-attachments` Storage bucket policies, and extends `delete_my_user_data()` safely.
