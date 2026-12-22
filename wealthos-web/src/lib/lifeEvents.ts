/**
 * WealthOS Life Events & Marriage Financial Planner Domain Engine
 * Deterministic integer minor-unit calculations. Zero floating-point arithmetic.
 * Shared specification and test vectors with Kotlin :domain LifeEventsEngine.
 */

import { calculatePercentage } from './money';

export type LifeEventType =
  | 'MARRIAGE'
  | 'HOME_PURCHASE'
  | 'VEHICLE_PURCHASE'
  | 'EDUCATION'
  | 'EMERGENCY_FUND'
  | 'FAMILY_FUNCTION'
  | 'TRAVEL'
  | 'OTHER';

export type LifeEventStatus = 'ACTIVE' | 'ARCHIVED' | 'COMPLETED';

export type EventCategoryGroup =
  | 'VENUE'
  | 'FOOD'
  | 'CLOTHING'
  | 'PHOTOGRAPHY'
  | 'DECORATION'
  | 'TRAVEL'
  | 'CEREMONY'
  | 'OTHER';

export type EventExpenseStatus =
  | 'PLANNED'
  | 'QUOTED'
  | 'ADVANCE_PAID'
  | 'PARTIALLY_PAID'
  | 'FULLY_PAID'
  | 'CANCELLED'
  | 'REFUNDED';

export type EventPaymentKind = 'ADVANCE' | 'INSTALLMENT' | 'FINAL' | 'REFUND';

export type ContributionStatus = 'EXPECTED' | 'PARTIAL' | 'RECEIVED' | 'WAIVED';

export interface DefaultEventCategoryTemplate {
  id: string;
  groupCode: EventCategoryGroup;
  name: string;
  sortOrder: number;
}

export const DEFAULT_MARRIAGE_CATEGORIES: DefaultEventCategoryTemplate[] = [
  // VENUE
  { id: 'lec_venue_hall', groupCode: 'VENUE', name: 'Marriage hall', sortOrder: 10 },
  { id: 'lec_venue_advance', groupCode: 'VENUE', name: 'Venue advance', sortOrder: 11 },
  { id: 'lec_venue_accommodation', groupCode: 'VENUE', name: 'Accommodation', sortOrder: 12 },
  { id: 'lec_venue_utilities', groupCode: 'VENUE', name: 'Electricity and facilities', sortOrder: 13 },
  // FOOD
  { id: 'lec_food_catering', groupCode: 'FOOD', name: 'Catering', sortOrder: 20 },
  { id: 'lec_food_breakfast', groupCode: 'FOOD', name: 'Breakfast', sortOrder: 21 },
  { id: 'lec_food_lunch', groupCode: 'FOOD', name: 'Lunch', sortOrder: 22 },
  { id: 'lec_food_dinner', groupCode: 'FOOD', name: 'Dinner', sortOrder: 23 },
  { id: 'lec_food_snacks', groupCode: 'FOOD', name: 'Snacks', sortOrder: 24 },
  { id: 'lec_food_beverages', groupCode: 'FOOD', name: 'Beverages', sortOrder: 25 },
  // CLOTHING
  { id: 'lec_clothing_bride', groupCode: 'CLOTHING', name: 'Bride clothing', sortOrder: 30 },
  { id: 'lec_clothing_groom', groupCode: 'CLOTHING', name: 'Groom clothing', sortOrder: 31 },
  { id: 'lec_clothing_family', groupCode: 'CLOTHING', name: 'Family clothing', sortOrder: 32 },
  { id: 'lec_clothing_jewellery', groupCode: 'CLOTHING', name: 'Jewellery', sortOrder: 33 },
  { id: 'lec_clothing_accessories', groupCode: 'CLOTHING', name: 'Accessories', sortOrder: 34 },
  // PHOTOGRAPHY
  { id: 'lec_photo_photography', groupCode: 'PHOTOGRAPHY', name: 'Photography', sortOrder: 40 },
  { id: 'lec_photo_videography', groupCode: 'PHOTOGRAPHY', name: 'Videography', sortOrder: 41 },
  { id: 'lec_photo_prewedding', groupCode: 'PHOTOGRAPHY', name: 'Pre-wedding shoot', sortOrder: 42 },
  { id: 'lec_photo_albums', groupCode: 'PHOTOGRAPHY', name: 'Albums', sortOrder: 43 },
  // DECORATION
  { id: 'lec_decor_stage', groupCode: 'DECORATION', name: 'Stage decoration', sortOrder: 50 },
  { id: 'lec_decor_flowers', groupCode: 'DECORATION', name: 'Flowers', sortOrder: 51 },
  { id: 'lec_decor_lighting', groupCode: 'DECORATION', name: 'Lighting', sortOrder: 52 },
  { id: 'lec_decor_mandap', groupCode: 'DECORATION', name: 'Mandap', sortOrder: 53 },
  { id: 'lec_decor_entrance', groupCode: 'DECORATION', name: 'Entrance decoration', sortOrder: 54 },
  // TRAVEL
  { id: 'lec_travel_vehicle', groupCode: 'TRAVEL', name: 'Vehicle rental', sortOrder: 60 },
  { id: 'lec_travel_bus_train', groupCode: 'TRAVEL', name: 'Bus or train', sortOrder: 61 },
  { id: 'lec_travel_fuel', groupCode: 'TRAVEL', name: 'Fuel', sortOrder: 62 },
  { id: 'lec_travel_guest', groupCode: 'TRAVEL', name: 'Guest transportation', sortOrder: 63 },
  // CEREMONY
  { id: 'lec_ceremony_priest', groupCode: 'CEREMONY', name: 'Priest', sortOrder: 70 },
  { id: 'lec_ceremony_ritual', groupCode: 'CEREMONY', name: 'Ritual materials', sortOrder: 71 },
  { id: 'lec_ceremony_invitations', groupCode: 'CEREMONY', name: 'Invitations', sortOrder: 72 },
  { id: 'lec_ceremony_gifts', groupCode: 'CEREMONY', name: 'Gifts', sortOrder: 73 },
  { id: 'lec_ceremony_misc', groupCode: 'CEREMONY', name: 'Miscellaneous ceremony costs', sortOrder: 74 },
  // OTHER
  { id: 'lec_other_makeup', groupCode: 'OTHER', name: 'Makeup', sortOrder: 80 },
  { id: 'lec_other_entertainment', groupCode: 'OTHER', name: 'Entertainment', sortOrder: 81 },
  { id: 'lec_other_guest_stay', groupCode: 'OTHER', name: 'Guest accommodation', sortOrder: 82 },
  { id: 'lec_other_printing', groupCode: 'OTHER', name: 'Printing', sortOrder: 83 },
  { id: 'lec_other_emergency', groupCode: 'OTHER', name: 'Emergency expenses', sortOrder: 84 },
];

export interface EventExpenseRecord {
  id: string;
  categoryId: string;
  vendorId?: string | null;
  title: string;
  estimatedMinor: number;
  agreedMinor: number;
  status: EventExpenseStatus;
  dueDate?: string | null;
  isActual?: boolean;
  deletedAt?: number | null;
}

export interface EventPaymentRecord {
  id: string;
  expenseId: string;
  paymentKind: EventPaymentKind;
  amountMinor: number;
  paymentDate: string;
  deletedAt?: number | null;
}

export interface EventVendorRecord {
  id: string;
  name: string;
  categoryId?: string | null;
  quotedMinor: number;
  agreedMinor: number;
  dueDate?: string | null;
  deletedAt?: number | null;
}

export interface EventContributionRecord {
  id: string;
  contributorName: string;
  expectedMinor: number;
  receivedMinor: number;
  status: ContributionStatus;
  deletedAt?: number | null;
}

export interface EventCategoryBudgetRecord {
  categoryId: string;
  allocatedMinor: number;
}

export interface EventSavingsAllocationRecord {
  id: string;
  month: string; // YYYY-MM
  plannedMinor: number;
  actualSavedMinor: number;
  deletedAt?: number | null;
}

export interface ExpenseSummary {
  expenseId: string;
  effectiveCommitmentMinor: number;
  advancePaidMinor: number;
  regularPaidMinor: number;
  grossPaidMinor: number;
  refundedMinor: number;
  netPaidMinor: number;
  remainingPayableMinor: number;
  derivedStatus: EventExpenseStatus;
}

export interface PaymentValidationResult {
  valid: boolean;
  error?: string;
}

export interface VendorFinancialSummary {
  vendorId: string;
  quotedMinor: number;
  effectiveAgreedMinor: number;
  quotationSavingsMinor: number;
  advancePaidMinor: number;
  totalPaidMinor: number;
  remainingOutstandingMinor: number;
}

export interface EventCountdown {
  targetDate: string | null;
  daysRemaining: number | null;
  remainingSavingMonths: number;
  isPastDue: boolean;
  isToday: boolean;
  lessThanOneMonthRemaining: boolean;
}

export interface CategoryBudgetReportRow {
  categoryId: string;
  budgetedMinor: number;
  plannedOnlyMinor: number;
  committedMinor: number;
  paidMinor: number;
  outstandingMinor: number;
  projectedTotalMinor: number;
  varianceMinor: number;
  remainingBudgetMinor: number;
  utilizationPct: number;
  isOverspent: boolean;
  isUnbudgetedSpend: boolean;
}

export interface MarriageDashboardSummary {
  estimatedBudgetMinor: number;
  sumCategoryBudgetsMinor: number;
  budgetReconciliationDeltaMinor: number;
  totalPaidMinor: number;
  totalCommittedMinor: number;
  plannedOnlyMinor: number;
  outstandingVendorPayablesMinor: number;
  projectedFinalExpenditureMinor: number;
  availableSavingsMinor: number;
  actualSavingsTransferredMinor: number;
  receivedContributionsMinor: number;
  expectedPendingContributionsMinor: number;
  otherConfirmedFundingMinor: number;
  confirmedFundingTotalMinor: number;
  remainingFundingGapMinor: number;
  fundingSurplusMinor: number;
  requiredMonthlySavingsMinor: number;
  budgetUtilizationPct: number;
  committedUtilizationPct: number;
  countdown: EventCountdown;
}

export interface FundingMixInput {
  totalEstimatedBudgetMinor: number;
  personalSavingsMinor: number;
  monthlySavingsMinor: number;
  savingMonths: number;
  confirmedContributionsMinor: number;
  eligibleCashMinor: number;
  loanPrincipalMinor: number;
  otherFundingMinor: number;
}

export interface FundingMixResult {
  totalEstimatedBudgetMinor: number;
  totalProjectedMonthlySavingsMinor: number;
  nonLoanFundingMinor: number;
  totalFundingWithLoanMinor: number;
  uncoveredGapWithoutLoanMinor: number;
  uncoveredGapWithLoanMinor: number;
  surplusMinor: number;
}

function parseYmdUtcEpochDays(ymd: string): { year: number; month: number; day: number; epochDays: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((ymd || '').trim());
  if (!m) return null;
  const year = parseInt(m[1], 10);
  const month = parseInt(m[2], 10);
  const day = parseInt(m[3], 10);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const utcMs = Date.UTC(year, month - 1, day);
  const check = new Date(utcMs);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() + 1 !== month || check.getUTCDate() !== day) {
    return null;
  }
  return { year, month, day, epochDays: Math.floor(utcMs / 86400000) };
}

export function calculateEventCountdown(targetDateYmd: string | null | undefined, todayYmd: string): EventCountdown {
  if (!targetDateYmd) {
    return {
      targetDate: null,
      daysRemaining: null,
      remainingSavingMonths: 0,
      isPastDue: false,
      isToday: false,
      lessThanOneMonthRemaining: false,
    };
  }
  const target = parseYmdUtcEpochDays(targetDateYmd);
  const today = parseYmdUtcEpochDays(todayYmd);
  if (!target || !today) {
    return {
      targetDate: targetDateYmd,
      daysRemaining: null,
      remainingSavingMonths: 0,
      isPastDue: false,
      isToday: false,
      lessThanOneMonthRemaining: false,
    };
  }

  const daysRemaining = target.epochDays - today.epochDays;
  const isPastDue = daysRemaining < 0;
  const isToday = daysRemaining === 0;

  let remainingSavingMonths = 0;
  if (daysRemaining > 0) {
    const rawMonths = (target.year - today.year) * 12 + (target.month - today.month) - (target.day < today.day ? 1 : 0);
    remainingSavingMonths = Math.max(0, rawMonths);
  }

  return {
    targetDate: targetDateYmd,
    daysRemaining,
    remainingSavingMonths,
    isPastDue,
    isToday,
    lessThanOneMonthRemaining: daysRemaining > 0 && remainingSavingMonths === 0,
  };
}

export function computeExpenseSummary(
  expense: EventExpenseRecord,
  allPayments: EventPaymentRecord[]
): ExpenseSummary {
  const activePayments = allPayments.filter(p => p.expenseId === expense.id && !p.deletedAt);

  let advancePaidMinor = 0;
  let regularPaidMinor = 0;
  let refundedMinor = 0;

  for (const p of activePayments) {
    const amt = Math.max(0, Math.trunc(p.amountMinor));
    if (p.paymentKind === 'ADVANCE') {
      advancePaidMinor += amt;
    } else if (p.paymentKind === 'INSTALLMENT' || p.paymentKind === 'FINAL') {
      regularPaidMinor += amt;
    } else if (p.paymentKind === 'REFUND') {
      refundedMinor += amt;
    }
  }

  const grossPaidMinor = advancePaidMinor + regularPaidMinor;
  const netPaidMinor = Math.max(0, grossPaidMinor - refundedMinor);

  const isCancelled = expense.status === 'CANCELLED';
  const rawAgreed = Math.max(0, Math.trunc(expense.agreedMinor));
  const rawEstimated = Math.max(0, Math.trunc(expense.estimatedMinor));
  const effectiveCommitmentMinor = isCancelled ? 0 : (rawAgreed > 0 ? rawAgreed : rawEstimated);

  let derivedStatus: EventExpenseStatus;
  if (isCancelled) {
    derivedStatus = 'CANCELLED';
  } else if (refundedMinor > 0 && netPaidMinor === 0) {
    derivedStatus = 'REFUNDED';
  } else if (effectiveCommitmentMinor > 0 && netPaidMinor >= effectiveCommitmentMinor) {
    derivedStatus = 'FULLY_PAID';
  } else if (netPaidMinor > 0 && advancePaidMinor > 0 && regularPaidMinor === 0) {
    derivedStatus = 'ADVANCE_PAID';
  } else if (netPaidMinor > 0) {
    derivedStatus = 'PARTIALLY_PAID';
  } else if (expense.status === 'QUOTED') {
    derivedStatus = 'QUOTED';
  } else {
    derivedStatus = 'PLANNED';
  }

  const remainingPayableMinor =
    derivedStatus === 'CANCELLED' || derivedStatus === 'REFUNDED'
      ? 0
      : Math.max(0, effectiveCommitmentMinor - netPaidMinor);

  return {
    expenseId: expense.id,
    effectiveCommitmentMinor,
    advancePaidMinor,
    regularPaidMinor,
    grossPaidMinor,
    refundedMinor,
    netPaidMinor,
    remainingPayableMinor,
    derivedStatus,
  };
}

export function validateExpensePayment(
  expense: EventExpenseRecord,
  existingPayments: EventPaymentRecord[],
  kind: EventPaymentKind,
  amountMinor: number
): PaymentValidationResult {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    return { valid: false, error: 'Payment amount must be a positive integer in minor units.' };
  }
  const summary = computeExpenseSummary(expense, existingPayments);

  if (summary.derivedStatus === 'CANCELLED') {
    return { valid: false, error: 'Cannot record payments or refunds for a cancelled expense.' };
  }

  if (kind === 'REFUND') {
    if (amountMinor > summary.netPaidMinor) {
      return {
        valid: false,
        error: 'Refund amount cannot exceed total net paid amount for this expense.',
      };
    }
    return { valid: true };
  }

  if (amountMinor > summary.remainingPayableMinor) {
    return {
      valid: false,
      error: 'Payment exceeds remaining outstanding balance. Increase agreed expense amount first if needed.',
    };
  }
  return { valid: true };
}

export function computeVendorSummary(
  vendor: EventVendorRecord,
  expenses: EventExpenseRecord[],
  payments: EventPaymentRecord[]
): VendorFinancialSummary {
  const quotedMinor = Math.max(0, Math.trunc(vendor.quotedMinor));
  const rawAgreed = Math.max(0, Math.trunc(vendor.agreedMinor));
  const effectiveAgreedMinor = rawAgreed > 0 ? rawAgreed : quotedMinor;
  const quotationSavingsMinor = Math.max(0, quotedMinor - effectiveAgreedMinor);

  const vendorExpenses = expenses.filter(
    e => !e.deletedAt && e.vendorId === vendor.id && e.status !== 'CANCELLED'
  );
  let advancePaidMinor = 0;
  let totalPaidMinor = 0;

  for (const exp of vendorExpenses) {
    const es = computeExpenseSummary(exp, payments);
    advancePaidMinor += es.advancePaidMinor;
    totalPaidMinor += es.netPaidMinor;
  }

  const remainingOutstandingMinor = Math.max(0, effectiveAgreedMinor - totalPaidMinor);

  return {
    vendorId: vendor.id,
    quotedMinor,
    effectiveAgreedMinor,
    quotationSavingsMinor,
    advancePaidMinor,
    totalPaidMinor,
    remainingOutstandingMinor,
  };
}

export function deduplicateEventCategoryTemplates<T extends { groupCode: string; name: string }>(
  existing: T[],
  incoming: T[]
): T[] {
  const seen = new Set(existing.map(c => `${c.groupCode}::${c.name.trim().toLowerCase()}`));
  const result = [...existing];
  for (const item of incoming) {
    const key = `${item.groupCode}::${item.name.trim().toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      result.push(item);
    }
  }
  return result;
}

export function buildCategoryBudgetReport(
  categoryBudgets: EventCategoryBudgetRecord[],
  expenses: EventExpenseRecord[],
  payments: EventPaymentRecord[]
): CategoryBudgetReportRow[] {
  const budgetMap = new Map<string, number>();
  for (const cb of categoryBudgets) {
    budgetMap.set(cb.categoryId, Math.max(0, Math.trunc(cb.allocatedMinor)));
  }

  const allCategoryIds = new Set<string>(budgetMap.keys());
  const activeExpenses = expenses.filter(e => !e.deletedAt && e.status !== 'CANCELLED');
  for (const e of activeExpenses) {
    if (e.categoryId) allCategoryIds.add(e.categoryId);
  }

  const rows: CategoryBudgetReportRow[] = [];
  for (const categoryId of allCategoryIds) {
    const budgetedMinor = budgetMap.get(categoryId) ?? 0;
    const catExpenses = activeExpenses.filter(e => e.categoryId === categoryId);

    let plannedOnlyMinor = 0;
    let committedMinor = 0;
    let paidMinor = 0;
    let outstandingMinor = 0;

    for (const exp of catExpenses) {
      const es = computeExpenseSummary(exp, payments);
      paidMinor += es.netPaidMinor;
      if (es.derivedStatus === 'PLANNED') {
        plannedOnlyMinor += es.effectiveCommitmentMinor;
      } else if (es.derivedStatus !== 'REFUNDED') {
        committedMinor += es.effectiveCommitmentMinor;
        outstandingMinor += es.remainingPayableMinor;
      }
    }

    const projectedTotalMinor = committedMinor + plannedOnlyMinor;
    const varianceMinor = budgetedMinor - projectedTotalMinor;
    const remainingBudgetMinor = Math.max(0, varianceMinor);
    const utilizationPct = calculatePercentage(projectedTotalMinor, budgetedMinor);

    rows.push({
      categoryId,
      budgetedMinor,
      plannedOnlyMinor,
      committedMinor,
      paidMinor,
      outstandingMinor,
      projectedTotalMinor,
      varianceMinor,
      remainingBudgetMinor,
      utilizationPct,
      isOverspent: budgetedMinor > 0 && projectedTotalMinor > budgetedMinor,
      isUnbudgetedSpend: budgetedMinor === 0 && projectedTotalMinor > 0,
    });
  }

  return rows;
}

export function computeMarriageDashboard(params: {
  estimatedBudgetMinor: number;
  personalSavingsMinor: number;
  otherConfirmedFundingMinor?: number;
  targetDateYmd: string | null | undefined;
  todayYmd: string;
  categoryBudgets: EventCategoryBudgetRecord[];
  expenses: EventExpenseRecord[];
  payments: EventPaymentRecord[];
  contributions: EventContributionRecord[];
  savingsAllocations: EventSavingsAllocationRecord[];
}): MarriageDashboardSummary {
  const estimatedBudgetMinor = Math.max(0, Math.trunc(params.estimatedBudgetMinor));
  const personalSavingsMinor = Math.max(0, Math.trunc(params.personalSavingsMinor));
  const otherConfirmedFundingMinor = Math.max(0, Math.trunc(params.otherConfirmedFundingMinor ?? 0));

  const sumCategoryBudgetsMinor = params.categoryBudgets.reduce(
    (s, b) => s + Math.max(0, Math.trunc(b.allocatedMinor)),
    0
  );
  const budgetReconciliationDeltaMinor = estimatedBudgetMinor - sumCategoryBudgetsMinor;

  let totalPaidMinor = 0;
  let totalCommittedMinor = 0;
  let plannedOnlyMinor = 0;
  let outstandingVendorPayablesMinor = 0;

  for (const exp of params.expenses) {
    if (exp.deletedAt) continue;
    const es = computeExpenseSummary(exp, params.payments);
    totalPaidMinor += es.netPaidMinor;
    if (es.derivedStatus === 'CANCELLED' || es.derivedStatus === 'REFUNDED') {
      continue;
    }
    if (es.derivedStatus === 'PLANNED') {
      plannedOnlyMinor += es.effectiveCommitmentMinor;
    } else {
      totalCommittedMinor += es.effectiveCommitmentMinor;
      outstandingVendorPayablesMinor += es.remainingPayableMinor;
    }
  }

  const projectedFinalExpenditureMinor = totalCommittedMinor + plannedOnlyMinor;

  let receivedContributionsMinor = 0;
  let expectedPendingContributionsMinor = 0;
  for (const c of params.contributions) {
    if (c.deletedAt) continue;
    const received = Math.max(0, Math.trunc(c.receivedMinor));
    const expected = Math.max(0, Math.trunc(c.expectedMinor));
    receivedContributionsMinor += received;
    if (c.status !== 'WAIVED') {
      expectedPendingContributionsMinor += Math.max(0, expected - received);
    }
  }

  let actualSavingsTransferredMinor = 0;
  for (const sa of params.savingsAllocations) {
    if (sa.deletedAt) continue;
    actualSavingsTransferredMinor += Math.max(0, Math.trunc(sa.actualSavedMinor));
  }

  const availableSavingsMinor = personalSavingsMinor + actualSavingsTransferredMinor;
  const confirmedFundingTotalMinor =
    availableSavingsMinor + receivedContributionsMinor + otherConfirmedFundingMinor;

  const remainingFundingGapMinor = Math.max(0, estimatedBudgetMinor - confirmedFundingTotalMinor);
  const fundingSurplusMinor = Math.max(0, confirmedFundingTotalMinor - estimatedBudgetMinor);

  const countdown = calculateEventCountdown(params.targetDateYmd, params.todayYmd);

  let requiredMonthlySavingsMinor = 0;
  if (remainingFundingGapMinor > 0) {
    if (countdown.remainingSavingMonths <= 0) {
      requiredMonthlySavingsMinor = remainingFundingGapMinor;
    } else {
      const gap = BigInt(remainingFundingGapMinor);
      const months = BigInt(countdown.remainingSavingMonths);
      requiredMonthlySavingsMinor = Number((gap + months - 1n) / months);
    }
  }

  const budgetUtilizationPct = calculatePercentage(totalPaidMinor, estimatedBudgetMinor);
  const committedUtilizationPct = calculatePercentage(totalCommittedMinor, estimatedBudgetMinor);

  return {
    estimatedBudgetMinor,
    sumCategoryBudgetsMinor,
    budgetReconciliationDeltaMinor,
    totalPaidMinor,
    totalCommittedMinor,
    plannedOnlyMinor,
    outstandingVendorPayablesMinor,
    projectedFinalExpenditureMinor,
    availableSavingsMinor,
    actualSavingsTransferredMinor,
    receivedContributionsMinor,
    expectedPendingContributionsMinor,
    otherConfirmedFundingMinor,
    confirmedFundingTotalMinor,
    remainingFundingGapMinor,
    fundingSurplusMinor,
    requiredMonthlySavingsMinor,
    budgetUtilizationPct,
    committedUtilizationPct,
    countdown,
  };
}

export function simulateFundingMix(input: FundingMixInput): FundingMixResult {
  const budget = Math.max(0, Math.trunc(input.totalEstimatedBudgetMinor));
  const personal = Math.max(0, Math.trunc(input.personalSavingsMinor));
  const monthly = Math.max(0, Math.trunc(input.monthlySavingsMinor));
  const months = Math.max(0, Math.trunc(input.savingMonths));
  const contrib = Math.max(0, Math.trunc(input.confirmedContributionsMinor));
  const cash = Math.max(0, Math.trunc(input.eligibleCashMinor));
  const loan = Math.max(0, Math.trunc(input.loanPrincipalMinor));
  const other = Math.max(0, Math.trunc(input.otherFundingMinor));

  const totalProjectedMonthlySavingsMinor = monthly * months;
  const nonLoanFundingMinor = personal + totalProjectedMonthlySavingsMinor + contrib + cash + other;
  const totalFundingWithLoanMinor = nonLoanFundingMinor + loan;

  return {
    totalEstimatedBudgetMinor: budget,
    totalProjectedMonthlySavingsMinor,
    nonLoanFundingMinor,
    totalFundingWithLoanMinor,
    uncoveredGapWithoutLoanMinor: Math.max(0, budget - nonLoanFundingMinor),
    uncoveredGapWithLoanMinor: Math.max(0, budget - totalFundingWithLoanMinor),
    surplusMinor: Math.max(0, totalFundingWithLoanMinor - budget),
  };
}
