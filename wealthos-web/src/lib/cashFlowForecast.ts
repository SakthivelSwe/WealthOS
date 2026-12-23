/**
 * WealthOS Deterministic Cash-Flow Forecasting Engine (V2.1)
 * Mirrors Kotlin CashFlowForecastEngine identically using integer minor units & BigInt math.
 * Expected future income never alters current cash-in-hand openingBalanceMinor.
 */

import { roundHalfUp } from './money';
import type { Frequency } from '../types';

export type ForecastScenario = 'CONSERVATIVE' | 'EXPECTED' | 'OPTIMISTIC';

export type ForecastObligationKind =
  | 'SALARY'
  | 'RECURRING_BILL'
  | 'RECURRING_INCOME'
  | 'EMI'
  | 'SAVINGS_CONTRIBUTION'
  | 'LIFE_EVENT_PAYMENT'
  | 'PLANNED_EVENT_EXPENSE';

export interface ForecastRecurringRule {
  id: string;
  title: string;
  type: string; // 'EXPENSE' | 'INCOME' | 'TRANSFER'
  amountMinor: number;
  currency: string;
  accountId: string;
  frequency: string;
  nextRunDate: string;
  active?: boolean;
  archived?: boolean;
  isUncertain?: boolean;
  affectsLiquidPool?: boolean;
}

export interface ForecastDebtRule {
  id: string;
  name: string;
  monthlyEmiMinor: number;
  currency: string;
  dueDayOfMonth?: number;
  archived?: boolean;
}

export interface ForecastSavingsRule {
  id: string;
  name: string;
  monthlyContributionMinor: number;
  currency: string;
  dayOfMonth?: number;
  archived?: boolean;
  affectsSelectedPool?: boolean;
}

export interface ForecastEventObligation {
  id: string;
  title: string;
  remainingPayableMinor: number;
  currency: string;
  dueDate: string;
  isPlannedOnly?: boolean;
}

export interface CashFlowForecastInput {
  todayYmd: string;
  horizonDays: number; // 30, 90, 180, 365
  currency: string;
  openingLiquidBalanceMinor: number;
  expectedSalaryMonthlyMinor?: number;
  salaryDayOfMonth?: number;
  salaryIsUncertain?: boolean;
  recurringRules?: ForecastRecurringRule[];
  debts?: ForecastDebtRule[];
  savingsRules?: ForecastSavingsRule[];
  eventObligations?: ForecastEventObligation[];
  scenario?: ForecastScenario;
  excludeUncertainForecasts?: boolean;
  excludePlannedOnlyEvents?: boolean;
  accountScopeId?: string | null;
}

export interface CashFlowObligationItem {
  dateYmd: string;
  title: string;
  kind: ForecastObligationKind;
  amountMinor: number;
  isCredit: boolean;
  isUncertain: boolean;
  sourceId: string;
}

export interface CashFlowTimelinePoint {
  dateYmd: string;
  projectedBalanceMinor: number;
  inflowCumulativeMinor: number;
  outflowCumulativeMinor: number;
}

export interface CashFlowForecastResult {
  scenario: ForecastScenario;
  horizonDays: number;
  currency: string;
  openingBalanceMinor: number;
  totalExpectedIncomeMinor: number;
  totalExpectedExpenseMinor: number;
  netCashFlowMinor: number;
  closingBalanceMinor: number;
  lowestBalanceMinor: number;
  lowestBalanceDateYmd: string;
  hasNegativeRisk: boolean;
  firstNegativeDateYmd: string | null;
  timeline: CashFlowTimelinePoint[];
  items: CashFlowObligationItem[];
  assumptions: string[];
  disclaimer: string;
}

export const CASH_FLOW_DISCLAIMER =
  'Forecasts are deterministic projections from your persisted schedules and assumptions. Expected future income is NOT cash currently available.';

function parseYmd(ymd: string): { y: number; m: number; d: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!m) return null;
  const year = parseInt(m[1], 10);
  const month = parseInt(m[2], 10);
  const day = parseInt(m[3], 10);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { y: year, m: month, d: day };
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function formatYmd(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function addDaysYmd(ymd: string, deltaDays: number): string {
  const p = parseYmd(ymd);
  if (!p) return ymd;
  const dt = new Date(Date.UTC(p.y, p.m - 1, p.d + deltaDays));
  return formatYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function addMonthsAnchoredYmd(ymd: string, deltaMonths: number, anchorDay?: number): string {
  const p = parseYmd(ymd);
  if (!p) return ymd;
  const totalMonths = p.y * 12 + (p.m - 1) + deltaMonths;
  const ny = Math.floor(totalMonths / 12);
  const nm = (totalMonths % 12) + 1;
  const maxD = daysInMonth(ny, nm);
  const desired = anchorDay && anchorDay >= 1 && anchorDay <= 31 ? anchorDay : p.d;
  return formatYmd(ny, nm, Math.min(desired, maxD));
}

export function nextOccurrenceYmd(ymd: string, frequency: Frequency | string, anchorDay?: number): string {
  const freq = String(frequency || 'MONTHLY').toUpperCase();
  if (freq === 'DAILY') return addDaysYmd(ymd, 1);
  if (freq === 'WEEKLY') return addDaysYmd(ymd, 7);
  if (freq === 'BIWEEKLY') return addDaysYmd(ymd, 14);
  if (freq === 'QUARTERLY') return addMonthsAnchoredYmd(ymd, 3, anchorDay);
  if (freq === 'YEARLY') return addMonthsAnchoredYmd(ymd, 12, anchorDay);
  return addMonthsAnchoredYmd(ymd, 1, anchorDay);
}

export function computeCashFlowForecast(input: CashFlowForecastInput): CashFlowForecastResult {
  const horizon = Math.min(366, Math.max(1, Math.trunc(input.horizonDays)));
  const scenario: ForecastScenario = input.scenario || 'EXPECTED';
  const endDate = addDaysYmd(input.todayYmd, horizon);

  const incomeScalePct = scenario === 'CONSERVATIVE' ? 90n : scenario === 'OPTIMISTIC' ? 105n : 100n;
  const discretionaryOutflowPct = scenario === 'CONSERVATIVE' ? 110n : scenario === 'OPTIMISTIC' ? 90n : 100n;
  const contractedOutflowPct = 100n;

  const rawItems: CashFlowObligationItem[] = [];
  const todayParsed = parseYmd(input.todayYmd);

  // 1. Expected Salary Credits
  const salaryMinor = Math.max(0, Math.trunc(input.expectedSalaryMonthlyMinor ?? 0));
  if (salaryMinor > 0 && !(input.excludeUncertainForecasts && input.salaryIsUncertain) && todayParsed) {
    const safeDay = Math.min(28, Math.max(1, Math.trunc(input.salaryDayOfMonth ?? 1)));
    let cursor = formatYmd(todayParsed.y, todayParsed.m, safeDay);
    if (cursor <= input.todayYmd) {
      cursor = addMonthsAnchoredYmd(cursor, 1, safeDay);
    }
    while (cursor <= endDate) {
      const scaled = roundHalfUp(BigInt(salaryMinor) * incomeScalePct, 100n);
      rawItems.push({
        dateYmd: cursor,
        title: 'Expected Salary Credit',
        kind: 'SALARY',
        amountMinor: scaled,
        isCredit: true,
        isUncertain: Boolean(input.salaryIsUncertain),
        sourceId: `salary_${cursor}`,
      });
      cursor = addMonthsAnchoredYmd(cursor, 1, safeDay);
    }
  }

  // 2. Recurring Rules & Subscriptions
  for (const r of input.recurringRules || []) {
    if (r.active === false || r.archived || r.amountMinor <= 0) continue;
    if (r.currency.toUpperCase() !== input.currency.toUpperCase()) continue;
    if (input.excludeUncertainForecasts && r.isUncertain) continue;
    if (input.accountScopeId && r.accountId !== input.accountScopeId) continue;
    if (r.type.toUpperCase() === 'TRANSFER' && r.affectsLiquidPool === false) continue;

    const startParsed = parseYmd(r.nextRunDate);
    if (!startParsed) continue;
    let cursor = r.nextRunDate;
    let steps = 0;
    while (cursor <= endDate && steps < 400) {
      if (cursor > input.todayYmd) {
        const isCredit = r.type.toUpperCase() === 'INCOME';
        const pct = isCredit ? incomeScalePct : discretionaryOutflowPct;
        const scaled = roundHalfUp(BigInt(Math.trunc(r.amountMinor)) * pct, 100n);
        rawItems.push({
          dateYmd: cursor,
          title: r.title,
          kind: isCredit ? 'RECURRING_INCOME' : 'RECURRING_BILL',
          amountMinor: scaled,
          isCredit,
          isUncertain: Boolean(r.isUncertain),
          sourceId: r.id,
        });
      }
      cursor = nextOccurrenceYmd(cursor, r.frequency, startParsed.d);
      steps++;
    }
  }

  // 3. Loan / Debt EMIs (contractual outflows stay 100%)
  if (!input.accountScopeId && todayParsed) {
    for (const d of input.debts || []) {
      if (d.archived || d.monthlyEmiMinor <= 0) continue;
      if (d.currency.toUpperCase() !== input.currency.toUpperCase()) continue;
      const safeDay = Math.min(28, Math.max(1, Math.trunc(d.dueDayOfMonth ?? 5)));
      let cursor = formatYmd(todayParsed.y, todayParsed.m, safeDay);
      if (cursor <= input.todayYmd) {
        cursor = addMonthsAnchoredYmd(cursor, 1, safeDay);
      }
      while (cursor <= endDate) {
        const scaled = roundHalfUp(BigInt(Math.trunc(d.monthlyEmiMinor)) * contractedOutflowPct, 100n);
        rawItems.push({
          dateYmd: cursor,
          title: `EMI: ${d.name}`,
          kind: 'EMI',
          amountMinor: scaled,
          isCredit: false,
          isUncertain: false,
          sourceId: d.id,
        });
        cursor = addMonthsAnchoredYmd(cursor, 1, safeDay);
      }
    }
  }

  // 4. Savings Contributions affecting selected pool
  if (todayParsed) {
    for (const s of input.savingsRules || []) {
      if (s.archived || s.monthlyContributionMinor <= 0 || !s.affectsSelectedPool) continue;
      if (s.currency.toUpperCase() !== input.currency.toUpperCase()) continue;
      const safeDay = Math.min(28, Math.max(1, Math.trunc(s.dayOfMonth ?? 10)));
      let cursor = formatYmd(todayParsed.y, todayParsed.m, safeDay);
      if (cursor <= input.todayYmd) {
        cursor = addMonthsAnchoredYmd(cursor, 1, safeDay);
      }
      while (cursor <= endDate) {
        const scaled = roundHalfUp(BigInt(Math.trunc(s.monthlyContributionMinor)) * discretionaryOutflowPct, 100n);
        rawItems.push({
          dateYmd: cursor,
          title: `Savings: ${s.name}`,
          kind: 'SAVINGS_CONTRIBUTION',
          amountMinor: scaled,
          isCredit: false,
          isUncertain: false,
          sourceId: s.id,
        });
        cursor = addMonthsAnchoredYmd(cursor, 1, safeDay);
      }
    }
  }

  // 5. Upcoming Life Event Obligations (only remaining unpaid balance)
  if (!input.accountScopeId) {
    for (const ev of input.eventObligations || []) {
      if (ev.remainingPayableMinor <= 0) continue;
      if (ev.currency.toUpperCase() !== input.currency.toUpperCase()) continue;
      if (input.excludePlannedOnlyEvents && ev.isPlannedOnly) continue;
      if (!parseYmd(ev.dueDate)) continue;
      if (ev.dueDate > input.todayYmd && ev.dueDate <= endDate) {
        const pct = ev.isPlannedOnly ? discretionaryOutflowPct : contractedOutflowPct;
        const scaled = roundHalfUp(BigInt(Math.trunc(ev.remainingPayableMinor)) * pct, 100n);
        rawItems.push({
          dateYmd: ev.dueDate,
          title: ev.title,
          kind: ev.isPlannedOnly ? 'PLANNED_EVENT_EXPENSE' : 'LIFE_EVENT_PAYMENT',
          amountMinor: scaled,
          isCredit: false,
          isUncertain: Boolean(ev.isPlannedOnly),
          sourceId: ev.id,
        });
      }
    }
  }

  rawItems.sort((a, b) => {
    if (a.dateYmd !== b.dateYmd) return a.dateYmd.localeCompare(b.dateYmd);
    if (a.isCredit !== b.isCredit) return a.isCredit ? -1 : 1;
    return a.title.localeCompare(b.title);
  });

  let runningBalance = Math.trunc(input.openingLiquidBalanceMinor);
  let totalIn = 0;
  let totalOut = 0;
  let lowestBal = runningBalance;
  let lowestDate = input.todayYmd;
  let firstNegativeDate: string | null = runningBalance < 0 ? input.todayYmd : null;

  const timeline: CashFlowTimelinePoint[] = [
    {
      dateYmd: input.todayYmd,
      projectedBalanceMinor: runningBalance,
      inflowCumulativeMinor: 0,
      outflowCumulativeMinor: 0,
    },
  ];

  const grouped = new Map<string, CashFlowObligationItem[]>();
  for (const item of rawItems) {
    const arr = grouped.get(item.dateYmd) || [];
    arr.push(item);
    grouped.set(item.dateYmd, arr);
  }

  for (const dateYmd of Array.from(grouped.keys()).sort()) {
    for (const item of grouped.get(dateYmd)!) {
      if (item.isCredit) {
        runningBalance += item.amountMinor;
        totalIn += item.amountMinor;
      } else {
        runningBalance -= item.amountMinor;
        totalOut += item.amountMinor;
      }
    }
    if (runningBalance < lowestBal) {
      lowestBal = runningBalance;
      lowestDate = dateYmd;
    }
    if (runningBalance < 0 && firstNegativeDate === null) {
      firstNegativeDate = dateYmd;
    }
    timeline.push({
      dateYmd,
      projectedBalanceMinor: runningBalance,
      inflowCumulativeMinor: totalIn,
      outflowCumulativeMinor: totalOut,
    });
  }

  if (timeline[timeline.length - 1].dateYmd !== endDate) {
    timeline.push({
      dateYmd: endDate,
      projectedBalanceMinor: runningBalance,
      inflowCumulativeMinor: totalIn,
      outflowCumulativeMinor: totalOut,
    });
  }

  const assumptions =
    scenario === 'CONSERVATIVE'
      ? [
          'Conservative: projected income scaled to 90%, discretionary/recurring outflows scaled to 110%, contractual EMIs kept at 100%.',
          'Opening balance uses reconciled liquid accounts only; expected future salary is excluded from cash on hand.',
        ]
      : scenario === 'OPTIMISTIC'
      ? [
          'Optimistic: projected income scaled to 105%, flexible/planned expenses scaled to 90%, contractual EMIs kept at 100%.',
          'Opening balance uses reconciled liquid accounts only; expected future salary is excluded from cash on hand.',
        ]
      : [
          'Expected: 100% of scheduled inflows and 100% of persisted bills, EMIs, and event commitments.',
          'Opening balance uses reconciled liquid accounts only; expected future salary is excluded from cash on hand.',
        ];

  return {
    scenario,
    horizonDays: horizon,
    currency: input.currency,
    openingBalanceMinor: Math.trunc(input.openingLiquidBalanceMinor),
    totalExpectedIncomeMinor: totalIn,
    totalExpectedExpenseMinor: totalOut,
    netCashFlowMinor: totalIn - totalOut,
    closingBalanceMinor: runningBalance,
    lowestBalanceMinor: lowestBal,
    lowestBalanceDateYmd: lowestDate,
    hasNegativeRisk: lowestBal < 0,
    firstNegativeDateYmd: firstNegativeDate,
    timeline,
    items: rawItems,
    assumptions,
    disclaimer: CASH_FLOW_DISCLAIMER,
  };
}
