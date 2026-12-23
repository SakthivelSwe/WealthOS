import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { computeCashFlowForecast } from '../src/lib/cashFlowForecast.ts';
import { reconcileBankStatement } from '../src/lib/bankReconciliation.ts';
import { parseBankStatement, parseStatementAmount } from '../src/lib/statementParser.ts';
import { computeNormalizedBillCost, summarizeSubscriptions, recurrenceOccurrenceKey } from '../src/lib/subscriptions.ts';
import { computeNetWorthByCurrency, convertWithExplicitRate } from '../src/lib/netWorth.ts';
import { analyzeCycleForensics } from '../src/lib/forensics.ts';
import { determineBaseline } from '../src/lib/baseline.ts';
import { formatMoney, parseMoney, minorToInputString } from '../src/types/index.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const vectors = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../shared-test-vectors/v21_engines.json'), 'utf8')
);

test('V2.1 Cash-Flow Forecast matches shared vectors across scenarios & excludes uncertain items cleanly', () => {
  const v = vectors.cashFlowScenario;
  const base = {
    todayYmd: v.todayYmd,
    horizonDays: v.horizonDays,
    currency: v.currency,
    openingLiquidBalanceMinor: v.openingLiquidBalanceMinor,
    expectedSalaryMonthlyMinor: v.expectedSalaryMonthlyMinor,
    salaryDayOfMonth: v.salaryDayOfMonth,
    recurringRules: v.recurringRules,
    debts: v.debts,
    eventObligations: v.eventObligations,
  };

  const expected = computeCashFlowForecast({ ...base, scenario: 'EXPECTED' });
  assert.equal(expected.openingBalanceMinor, v.openingLiquidBalanceMinor);
  assert.equal(expected.totalExpectedIncomeMinor, v.expectedExpectedIncomeMinor);
  assert.equal(expected.totalExpectedExpenseMinor, v.expectedExpectedExpenseMinor);
  assert.equal(expected.closingBalanceMinor, v.expectedExpectedClosingMinor);

  const conservative = computeCashFlowForecast({ ...base, scenario: 'CONSERVATIVE' });
  assert.equal(conservative.totalExpectedIncomeMinor, v.expectedConservativeIncomeMinor);
  assert.equal(conservative.totalExpectedExpenseMinor, v.expectedConservativeExpenseMinor);
  assert.equal(conservative.closingBalanceMinor, v.expectedConservativeClosingMinor);

  const optimistic = computeCashFlowForecast({ ...base, scenario: 'OPTIMISTIC' });
  assert.equal(optimistic.totalExpectedIncomeMinor, v.expectedOptimisticIncomeMinor);
  assert.equal(optimistic.totalExpectedExpenseMinor, v.expectedOptimisticExpenseMinor);

  const filtered = computeCashFlowForecast({
    todayYmd: v.todayYmd,
    horizonDays: 60,
    currency: 'INR',
    openingLiquidBalanceMinor: 5000000,
    expectedSalaryMonthlyMinor: 8000000,
    salaryIsUncertain: true,
    eventObligations: [{ id: 'p', title: 'Planned Decor', remainingPayableMinor: 1000000, currency: 'INR', dueDate: '2027-01-20', isPlannedOnly: true }],
    excludeUncertainForecasts: true,
    excludePlannedOnlyEvents: true,
  });
  assert.equal(filtered.totalExpectedIncomeMinor, 0);
  assert.equal(filtered.totalExpectedExpenseMinor, 0);
  assert.equal(filtered.openingBalanceMinor, 5000000);
});

test('V2.1 Bank Reconciliation detects RRN match, in-file duplicate, near-date suggestion, and deleted-txn unmatched', () => {
  const csv = [
    'Date,Description,Debit,Credit,Balance,Reference',
    '2026-12-01,UPI/Zomato/123456789012,450.00,,9550.00,123456789012',
    '2026-12-01,UPI/Zomato/123456789012,450.00,,9100.00,123456789012',
    '2026-12-04,IMPS Swiggy Order,1200.00,,7900.00,',
    '2026-12-06,Rent Transfer,25000.00,,-17100.00,',
  ].join('\n');

  const parsed = parseBankStatement(csv, [], 'a1');
  const recon = reconcileBankStatement({
    accountId: 'a1',
    ledgerOpeningBalanceMinor: 1000000,
    existingTxns: [
      { id: 't1', user_id: 'u1', type: 'EXPENSE', amount_minor: 45000, currency: 'INR', local_date: '2026-12-01', local_time: '09:00', account_id: 'a1', to_account_id: null, category_id: 'c1', merchant: 'Zomato', description: 'Zomato', notes: null, payment_method: null, need_want: 'WANT', imported: false, source: 'MANUAL', rrn: '123456789012', created_at: 1, updated_at: 1, deleted_at: null },
      { id: 't2', user_id: 'u1', type: 'EXPENSE', amount_minor: 120000, currency: 'INR', local_date: '2026-12-02', local_time: '09:00', account_id: 'a1', to_account_id: null, category_id: 'c1', merchant: 'Swiggy Dinner', description: 'Swiggy', notes: null, payment_method: null, need_want: 'WANT', imported: false, source: 'MANUAL', created_at: 1, updated_at: 1, deleted_at: null },
      { id: 't_del', user_id: 'u1', type: 'EXPENSE', amount_minor: 2500000, currency: 'INR', local_date: '2026-12-06', local_time: '09:00', account_id: 'a1', to_account_id: null, category_id: 'c1', merchant: 'Landlord', description: 'Rent', notes: null, payment_method: null, need_want: 'NEED', imported: false, source: 'MANUAL', created_at: 1, updated_at: 1, deleted_at: 999 },
    ],
    parseResult: parsed,
  });

  assert.equal(recon.matchedCount, 1);
  assert.equal(recon.duplicateCount, 1);
  assert.equal(recon.suggestedCount, 1);
  assert.equal(recon.unmatchedCount, 1);
  assert.equal(recon.status, 'PARTIALLY_RECONCILED');
});

test('V2.1 Subscriptions Engine matches normalized costs & separates paid vs planned bills', () => {
  for (const s of vectors.subscriptionNormalizedCosts) {
    const res = computeNormalizedBillCost(s.amountMinor, s.frequency);
    assert.equal(res.monthlyEquivalentMinor, s.expectedMonthlyMinor);
    assert.equal(res.annualCostMinor, s.expectedAnnualMinor);
  }

  const paidKey = recurrenceOccurrenceKey('rec1', '2026-12-23');
  const overview = summarizeSubscriptions(
    [
      { id: 'rec1', title: 'Internet Fiber', type: 'EXPENSE', amountMinor: 99900, currency: 'INR', frequency: 'MONTHLY', nextRunDate: '2026-12-23' },
      { id: 'rec2', title: 'Cloud Backup', type: 'EXPENSE', amountMinor: 120000, currency: 'INR', frequency: 'YEARLY', nextRunDate: '2026-12-28' },
      { id: 'rec3', title: 'Old Gym', type: 'EXPENSE', amountMinor: 200000, currency: 'INR', frequency: 'MONTHLY', nextRunDate: '2026-12-30', archived: true },
    ],
    new Set([paidKey]),
    '2026-12-23',
    'INR'
  );
  assert.equal(overview.paidThisMonthMinor, 99900);
  assert.equal(overview.upcomingThisMonthMinor, 120000);
  assert.equal(overview.totalMonthlyNormalizedExpenseMinor, 109900);
});

test('V2.1 Net Worth Engine matches shared vectors, segregates currencies, and avoids double-counting', () => {
  const nw = vectors.netWorthScenario;
  const rows = computeNetWorthByCurrency(nw.accounts, nw.debts, nw.valuations);
  const inr = rows.find(r => r.currency === 'INR');
  const jpy = rows.find(r => r.currency === 'JPY');
  const kwd = rows.find(r => r.currency === 'KWD');

  assert.equal(inr.totalAssetsMinor, nw.expectedInrAssetsMinor);
  assert.equal(inr.totalLiabilitiesMinor, nw.expectedInrLiabilitiesMinor);
  assert.equal(inr.netWorthMinor, nw.expectedInrNetWorthMinor);
  assert.equal(jpy.netWorthMinor, nw.expectedJpyNetWorthMinor);
  assert.equal(kwd.netWorthMinor, nw.expectedKwdNetWorthMinor);

  assert.equal(convertWithExplicitRate(100000, 2, 2, 850000), 8500000);
  assert.equal(convertWithExplicitRate(1000, 3, 2, 2750000), 27500);
});

test('V2.1 Phase 1 Fixes: self-transfer skipped in forensics, zero-float INR/JPY/KWD money & statement minorUnit', () => {
  // Self-transfers between user's own accounts are skipped in forensics
  const f = analyzeCycleForensics({
    cycleStartDate: '2026-12-01',
    todayDate: '2026-12-10',
    openingBalancePaise: 5000000,
    transactions: [
      { id: 't1', type: 'EXPENSE', amountMinor: 100000, local_date: '2026-12-02', merchant: 'Coffee' },
      { id: 't2', type: 'TRANSFER', amountMinor: 2000000, local_date: '2026-12-03', merchant: 'Own Vault', to_account_id: 'a2' },
    ],
  });
  assert.equal(f.totalDebitsPaise, 100000);

  // INR (2), JPY (0), KWD (3)
  assert.equal(formatMoney(1234567, 'INR'), '₹12,345.67');
  assert.equal(formatMoney(50000, 'JPY'), '¥50,000');
  assert.equal(formatMoney(12345, 'KWD'), 'KD 12.345');
  assert.equal(parseMoney('KD 12.345', 'KWD'), 12345);
  assert.equal(parseMoney('50000', 'JPY'), 50000);
  assert.equal(minorToInputString(50000, 'JPY'), '50000');
  assert.equal(minorToInputString(12345, 'KWD'), '12.345');
  assert.equal(parseStatementAmount('12.345', 3), 12345);

  const jpyBase = determineBaseline(undefined, [], 300000, 'JPY');
  assert.ok(jpyBase.label.includes('¥300000'));
});
