/**
 * WealthOS Recurring Bills & Subscriptions Engine (V2.1)
 * Mirrors Kotlin SubscriptionsEngine identically using integer minor units & BigInt HALF_UP.
 */

import { roundHalfUp } from './money';
import { addDaysYmd } from './cashFlowForecast';

export type BillCycleStatus =
  | 'PAID_THIS_CYCLE'
  | 'DUE_SOON'
  | 'UPCOMING_PLANNED'
  | 'OVERDUE'
  | 'ARCHIVED'
  | 'PAUSED';

export interface RecurringBillRecord {
  id: string;
  title: string;
  type: string;
  amountMinor: number;
  currency: string;
  frequency: string;
  nextRunDate: string;
  renewalDate?: string | null;
  active?: boolean;
  archived?: boolean;
  reminderDaysBefore?: number;
  cancellationNotes?: string | null;
}

export interface BillNormalizedCost {
  monthlyEquivalentMinor: number;
  annualCostMinor: number;
}

export interface SubscriptionStatusSummary {
  record: RecurringBillRecord;
  status: BillCycleStatus;
  normalizedMonthlyMinor: number;
  normalizedAnnualMinor: number;
}

export interface SubscriptionsOverview {
  totalMonthlyNormalizedExpenseMinor: number;
  totalAnnualNormalizedExpenseMinor: number;
  upcomingThisMonthMinor: number;
  paidThisMonthMinor: number;
  items: SubscriptionStatusSummary[];
}

export function recurrenceOccurrenceKey(ruleId: string, ymd: string): string {
  return `txn_recur_${ruleId}_${ymd.replace(/-/g, '')}`;
}

export function computeNormalizedBillCost(amountMinor: number, frequency: string): BillNormalizedCost {
  const safeAmt = Math.max(0, Math.trunc(amountMinor));
  if (safeAmt === 0) return { monthlyEquivalentMinor: 0, annualCostMinor: 0 };
  const bigAmt = BigInt(safeAmt);
  const freq = String(frequency || 'MONTHLY').trim().toUpperCase();
  if (freq === 'DAILY') return { monthlyEquivalentMinor: safeAmt * 30, annualCostMinor: safeAmt * 365 };
  if (freq === 'WEEKLY') return { monthlyEquivalentMinor: roundHalfUp(bigAmt * 52n, 12n), annualCostMinor: safeAmt * 52 };
  if (freq === 'BIWEEKLY') return { monthlyEquivalentMinor: roundHalfUp(bigAmt * 26n, 12n), annualCostMinor: safeAmt * 26 };
  if (freq === 'QUARTERLY') return { monthlyEquivalentMinor: roundHalfUp(bigAmt, 3n), annualCostMinor: safeAmt * 4 };
  if (freq === 'YEARLY') return { monthlyEquivalentMinor: roundHalfUp(bigAmt, 12n), annualCostMinor: safeAmt };
  return { monthlyEquivalentMinor: safeAmt, annualCostMinor: safeAmt * 12 };
}

export function summarizeSubscriptions(
  bills: RecurringBillRecord[],
  paidKeysOrIds: Set<string>,
  todayYmd: string,
  currency: string
): SubscriptionsOverview {
  const curMonthPrefix = todayYmd.slice(0, 7);
  let totalMonthly = 0;
  let totalAnnual = 0;
  let upcomingMonth = 0;
  let paidMonth = 0;

  const items: SubscriptionStatusSummary[] = bills
    .filter(b => b.currency.toUpperCase() === currency.toUpperCase())
    .map(bill => {
      const norm = computeNormalizedBillCost(bill.amountMinor, bill.frequency);
      const occKey = /^\d{4}-\d{2}-\d{2}$/.test(bill.nextRunDate)
        ? recurrenceOccurrenceKey(bill.id, bill.nextRunDate)
        : null;
      const isPaid = (occKey !== null && paidKeysOrIds.has(occKey)) || paidKeysOrIds.has(bill.id);
      const remindCutoff = addDaysYmd(todayYmd, Math.min(30, Math.max(0, Math.trunc(bill.reminderDaysBefore ?? 3))));

      const status: BillCycleStatus = bill.archived
        ? 'ARCHIVED'
        : bill.active === false
        ? 'PAUSED'
        : isPaid
        ? 'PAID_THIS_CYCLE'
        : bill.nextRunDate < todayYmd
        ? 'OVERDUE'
        : bill.nextRunDate <= remindCutoff
        ? 'DUE_SOON'
        : 'UPCOMING_PLANNED';

      if (!bill.archived && bill.active !== false && bill.type.toUpperCase() === 'EXPENSE') {
        totalMonthly += norm.monthlyEquivalentMinor;
        totalAnnual += norm.annualCostMinor;
        if (isPaid) {
          paidMonth += bill.amountMinor;
        } else if (bill.nextRunDate.startsWith(curMonthPrefix)) {
          upcomingMonth += bill.amountMinor;
        }
      }

      return {
        record: bill,
        status,
        normalizedMonthlyMinor: norm.monthlyEquivalentMinor,
        normalizedAnnualMinor: norm.annualCostMinor,
      };
    });

  return {
    totalMonthlyNormalizedExpenseMinor: totalMonthly,
    totalAnnualNormalizedExpenseMinor: totalAnnual,
    upcomingThisMonthMinor: upcomingMonth,
    paidThisMonthMinor: paidMonth,
    items,
  };
}
