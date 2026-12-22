import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_MARRIAGE_CATEGORIES,
  buildCategoryBudgetReport,
  calculateEventCountdown,
  computeExpenseSummary,
  computeMarriageDashboard,
  computeVendorSummary,
  deduplicateEventCategoryTemplates,
  simulateFundingMix,
  validateExpensePayment,
} from '../src/lib/lifeEvents.js';
import { parsePercentBps, formatBpsPercent } from '../src/lib/money.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const vectors = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../shared-test-vectors/life_events.json'), 'utf8')
);

test('LifeEvents: Photography vendor ₹80k quoted / ₹70k agreed / ₹20k advance -> ₹50k remaining', () => {
  const s = vectors.photographyVendorScenario;
  const vendor = {
    id: 'v_photo',
    name: 'Studio Lens',
    categoryId: 'lec_photo_photography',
    quotedMinor: s.quotedMinor,
    agreedMinor: s.agreedMinor,
  };
  const expense = {
    id: 'exp_photo',
    categoryId: 'lec_photo_photography',
    vendorId: 'v_photo',
    title: 'Wedding Photography',
    estimatedMinor: s.quotedMinor,
    agreedMinor: s.agreedMinor,
    status: 'ADVANCE_PAID',
  };
  const payments = [
    { id: 'p1', expenseId: 'exp_photo', paymentKind: 'ADVANCE', amountMinor: s.advanceMinor, paymentDate: '2026-12-22' },
  ];

  const vs = computeVendorSummary(vendor, [expense], payments);
  assert.equal(vs.quotationSavingsMinor, s.expectedQuotationSavingsMinor);
  assert.equal(vs.totalPaidMinor, s.expectedTotalPaidMinor);
  assert.equal(vs.remainingOutstandingMinor, s.expectedRemainingMinor);
});

test('LifeEvents: Shared dashboard vector parity with Kotlin', () => {
  const d = vectors.dashboardScenario;
  const expenses = [
    { id: 'e1', categoryId: 'lec_venue_hall', title: 'Hall', estimatedMinor: 15000000, agreedMinor: 15000000, status: 'ADVANCE_PAID' },
    { id: 'e2', categoryId: 'lec_food_catering', title: 'Catering', estimatedMinor: 10000000, agreedMinor: 0, status: 'PLANNED' },
  ];
  const payments = [
    { id: 'p1', expenseId: 'e1', paymentKind: 'ADVANCE', amountMinor: 2500000, paymentDate: '2026-12-22' },
  ];
  const contributions = [
    { id: 'c1', contributorName: 'Parents', expectedMinor: 20000000, receivedMinor: 10000000, status: 'PARTIAL' },
    { id: 'c2', contributorName: 'Parents', expectedMinor: 5000000, receivedMinor: 0, status: 'EXPECTED' },
  ];
  const savingsAllocations = [
    { id: 's1', month: '2026-12', plannedMinor: 5000000, actualSavedMinor: 5000000 },
  ];

  const dash = computeMarriageDashboard({
    estimatedBudgetMinor: d.estimatedBudgetMinor,
    personalSavingsMinor: d.personalSavingsMinor,
    targetDateYmd: d.targetDateYmd,
    todayYmd: d.todayYmd,
    categoryBudgets: [{ categoryId: 'lec_venue_hall', allocatedMinor: 20000000 }],
    expenses,
    payments,
    contributions,
    savingsAllocations,
  });

  assert.equal(dash.countdown.daysRemaining, d.expectedDaysRemaining);
  assert.equal(dash.countdown.remainingSavingMonths, d.expectedRemainingMonths);
  assert.equal(dash.totalPaidMinor, d.expectedPaidMinor);
  assert.equal(dash.totalCommittedMinor, d.expectedCommittedMinor);
  assert.equal(dash.plannedOnlyMinor, d.expectedPlannedOnlyMinor);
  assert.equal(dash.outstandingVendorPayablesMinor, d.expectedOutstandingPayablesMinor);
  assert.equal(dash.receivedContributionsMinor, d.expectedReceivedContributionsMinor);
  assert.equal(dash.expectedPendingContributionsMinor, d.expectedPendingContributionsMinor);
  assert.equal(dash.actualSavingsTransferredMinor, d.expectedActualSavingsTransferredMinor);
  assert.equal(dash.availableSavingsMinor, d.expectedAvailableSavingsMinor);
  assert.equal(dash.confirmedFundingTotalMinor, d.expectedConfirmedFundingMinor);
  assert.equal(dash.remainingFundingGapMinor, d.expectedRemainingGapMinor);
  assert.equal(dash.requiredMonthlySavingsMinor, d.expectedRequiredMonthlyMinor);
});

test('LifeEvents: Partial payment, full payment, overpayment, refund, cancelled, and zero/past/changed dates', () => {
  const exp = {
    id: 'e1',
    categoryId: 'lec_venue_hall',
    title: 'Hall',
    estimatedMinor: 10000000,
    agreedMinor: 10000000,
    status: 'QUOTED',
  };
  const p1 = { id: 'p1', expenseId: 'e1', paymentKind: 'ADVANCE', amountMinor: 3000000, paymentDate: '2026-12-22' };
  assert.equal(validateExpensePayment(exp, [p1], 'INSTALLMENT', 7000001).valid, false);
  assert.equal(validateExpensePayment(exp, [p1], 'REFUND', 3000001).valid, false);

  const p2 = { id: 'p2', expenseId: 'e1', paymentKind: 'FINAL', amountMinor: 7000000, paymentDate: '2027-01-10' };
  const paid = computeExpenseSummary(exp, [p1, p2]);
  assert.equal(paid.derivedStatus, 'FULLY_PAID');
  assert.equal(paid.remainingPayableMinor, 0);

  const r1 = { id: 'r1', expenseId: 'e1', paymentKind: 'REFUND', amountMinor: 10000000, paymentDate: '2027-01-15' };
  const refunded = computeExpenseSummary(exp, [p1, p2, r1]);
  assert.equal(refunded.derivedStatus, 'REFUNDED');
  assert.equal(refunded.netPaidMinor, 0);

  const cancelled = { ...exp, status: 'CANCELLED' };
  assert.equal(validateExpensePayment(cancelled, [], 'ADVANCE', 1000).valid, false);
  assert.equal(computeExpenseSummary(cancelled, []).effectiveCommitmentMinor, 0);

  // Zero remaining months (within 1 month) & date changed
  const soon = calculateEventCountdown('2027-01-10', '2026-12-22');
  assert.equal(soon.remainingSavingMonths, 0);
  assert.equal(soon.lessThanOneMonthRemaining, true);

  const movedOut = calculateEventCountdown('2027-10-22', '2026-12-22');
  assert.equal(movedOut.remainingSavingMonths, 10);

  const past = calculateEventCountdown('2026-11-01', '2026-12-22');
  assert.equal(past.isPastDue, true);
  assert.equal(past.remainingSavingMonths, 0);
});

test('LifeEvents: Category deduplication, overspending report, funding mix, and bps parsing', () => {
  const deduped = deduplicateEventCategoryTemplates(DEFAULT_MARRIAGE_CATEGORIES, DEFAULT_MARRIAGE_CATEGORIES);
  assert.equal(deduped.length, DEFAULT_MARRIAGE_CATEGORIES.length);

  const report = buildCategoryBudgetReport(
    [{ categoryId: 'lec_venue_hall', allocatedMinor: 10000000 }],
    [{ id: 'e1', categoryId: 'lec_venue_hall', title: 'Hall', estimatedMinor: 12000000, agreedMinor: 12000000, status: 'QUOTED' }],
    []
  );
  assert.equal(report[0].isOverspent, true);
  assert.equal(report[0].varianceMinor, -2000000);
  assert.equal(report[0].utilizationPct, 120);

  const mix = simulateFundingMix({
    totalEstimatedBudgetMinor: 100000000,
    personalSavingsMinor: 20000000,
    monthlySavingsMinor: 5000000,
    savingMonths: 6,
    confirmedContributionsMinor: 10000000,
    eligibleCashMinor: 10000000,
    loanPrincipalMinor: 20000000,
    otherFundingMinor: 10000000,
  });
  assert.equal(mix.nonLoanFundingMinor, 80000000);
  assert.equal(mix.uncoveredGapWithoutLoanMinor, 20000000);
  assert.equal(mix.uncoveredGapWithLoanMinor, 0);

  assert.equal(parsePercentBps('11.25%'), 1125);
  assert.equal(formatBpsPercent(1125), '11.25%');
  assert.equal(formatBpsPercent(1200), '12%');
});
