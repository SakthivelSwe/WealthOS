/**
 * WealthOS Guided Bank Reconciliation Engine (V2.1)
 * Mirrors Kotlin BankReconciliationEngine identically.
 */

import type { ParsedStatementRow, StatementParseResult } from './statementParser';
import type { Transaction, DbReconciliationStatus } from '../types';

export type ReconRowState = 'MATCHED' | 'SUGGESTED_MATCH' | 'DUPLICATE' | 'UNMATCHED';

export interface ReconciledStatementRow {
  statementRow: ParsedStatementRow;
  state: ReconRowState;
  matchedLedgerTxnId: string | null;
  matchConfidencePct: number;
  matchReason: string;
  createConfirmed: boolean;
}

export interface BankReconciliationResult {
  accountId: string;
  status: DbReconciliationStatus;
  statementOpeningMinor: number | null;
  statementClosingMinor: number | null;
  ledgerExpectedClosingMinor: number;
  closingDifferenceMinor: number | null;
  explanation: string;
  matchedCount: number;
  suggestedCount: number;
  duplicateCount: number;
  unmatchedCount: number;
  rows: ReconciledStatementRow[];
}

function dayNumberUtc(ymd: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!m) return null;
  return Math.floor(Date.UTC(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10)) / 86400000);
}

function hasNarrationTokenOverlap(a?: string | null, b?: string | null): boolean {
  const tok = (s?: string | null) =>
    new Set(
      (s || '')
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter(x => x.length >= 3)
    );
  const ta = tok(a);
  const tb = tok(b);
  if (ta.size === 0 || tb.size === 0) return true;
  for (const w of ta) {
    if (tb.has(w)) return true;
  }
  return false;
}

export function reconcileBankStatement(params: {
  accountId: string;
  ledgerOpeningBalanceMinor: number;
  existingTxns: Transaction[];
  parseResult: StatementParseResult;
}): BankReconciliationResult {
  const { accountId, ledgerOpeningBalanceMinor, existingTxns, parseResult } = params;
  const activeLedger = existingTxns.filter(t => !t.deleted_at && t.account_id === accountId);
  const usedLedgerIds = new Set<string>();
  const seenFileKeys = new Set<string>();
  const seenFileRrns = new Set<string>();

  const rows: ReconciledStatementRow[] = [];

  for (const row of parseResult.rows) {
    const ref = (row.reference || '').trim() || null;
    const fileKey = `${row.date}|${row.amountMinor}|${row.type}|${row.description.trim().toLowerCase()}`;

    if ((ref !== null && seenFileRrns.has(ref)) || seenFileKeys.has(fileKey)) {
      rows.push({
        statementRow: row,
        state: 'DUPLICATE',
        matchedLedgerTxnId: null,
        matchConfidencePct: 100,
        matchReason: 'Duplicate entry inside imported statement',
        createConfirmed: false,
      });
      continue;
    }
    if (ref !== null) seenFileRrns.add(ref);
    seenFileKeys.add(fileKey);

    const rrnMatch = ref
      ? activeLedger.find(
          t =>
            !usedLedgerIds.has(t.id) &&
            (t.rrn || '').trim().toLowerCase() === ref.toLowerCase() &&
            t.amount_minor === row.amountMinor
        )
      : undefined;

    if (rrnMatch) {
      usedLedgerIds.add(rrnMatch.id);
      rows.push({
        statementRow: row,
        state: 'MATCHED',
        matchedLedgerTxnId: rrnMatch.id,
        matchConfidencePct: 100,
        matchReason: `Exact RRN/UTR (${ref}) & amount match`,
        createConfirmed: false,
      });
      continue;
    }

    const exactMatch = activeLedger.find(
      t =>
        !usedLedgerIds.has(t.id) &&
        t.local_date === row.date &&
        t.amount_minor === row.amountMinor &&
        t.type === row.type
    );

    if (exactMatch) {
      usedLedgerIds.add(exactMatch.id);
      rows.push({
        statementRow: row,
        state: 'MATCHED',
        matchedLedgerTxnId: exactMatch.id,
        matchConfidencePct: 95,
        matchReason: 'Exact date, amount & type match',
        createConfirmed: false,
      });
      continue;
    }

    const rowDay = dayNumberUtc(row.date);
    const suggested = activeLedger.find(t => {
      if (usedLedgerIds.has(t.id) || t.amount_minor !== row.amountMinor || t.type !== row.type) return false;
      const txnDay = dayNumberUtc(t.local_date);
      if (rowDay === null || txnDay === null) return false;
      if (Math.abs(txnDay - rowDay) > 3) return false;
      return hasNarrationTokenOverlap(row.merchant || row.description, t.merchant || t.description);
    });

    if (suggested) {
      usedLedgerIds.add(suggested.id);
      rows.push({
        statementRow: row,
        state: 'SUGGESTED_MATCH',
        matchedLedgerTxnId: suggested.id,
        matchConfidencePct: 80,
        matchReason: `Same amount/type within 3 days of ${suggested.local_date}`,
        createConfirmed: false,
      });
      continue;
    }

    rows.push({
      statementRow: row,
      state: 'UNMATCHED',
      matchedLedgerTxnId: null,
      matchConfidencePct: 0,
      matchReason: 'Not found in WealthOS ledger for this account',
      createConfirmed: false,
    });
  }

  const matchedCount = rows.filter(r => r.state === 'MATCHED').length;
  const suggestedCount = rows.filter(r => r.state === 'SUGGESTED_MATCH').length;
  const duplicateCount = rows.filter(r => r.state === 'DUPLICATE').length;
  const unmatchedCount = rows.filter(r => r.state === 'UNMATCHED').length;

  const stmtOpen = parseResult.openingBalanceMinor;
  const stmtClose = parseResult.closingBalanceMinor;

  const ledgerPeriodNet = rows.reduce((sum, r) => {
    if (r.state === 'MATCHED' || r.state === 'SUGGESTED_MATCH') {
      return sum + (r.statementRow.type === 'INCOME' ? r.statementRow.amountMinor : -r.statementRow.amountMinor);
    }
    return sum;
  }, 0);

  const ledgerExpectedClosingMinor =
    stmtOpen !== null ? stmtOpen + ledgerPeriodNet : Math.trunc(ledgerOpeningBalanceMinor);
  const closingDifferenceMinor = stmtClose !== null ? ledgerExpectedClosingMinor - stmtClose : null;

  const status: DbReconciliationStatus =
    rows.length === 0
      ? 'UNRECONCILED'
      : unmatchedCount === 0 &&
        suggestedCount === 0 &&
        (closingDifferenceMinor === null || closingDifferenceMinor === 0)
      ? 'FULLY_RECONCILED'
      : matchedCount > 0
      ? 'PARTIALLY_RECONCILED'
      : 'UNRECONCILED';

  const explanation =
    rows.length === 0
      ? 'No transactions parsed from statement.'
      : status === 'FULLY_RECONCILED'
      ? 'All statement entries matched and balances reconcile with zero discrepancy.'
      : closingDifferenceMinor !== null && closingDifferenceMinor !== 0
      ? `Opening/closing balance differs by ${Math.abs(closingDifferenceMinor)} minor units (${unmatchedCount} missing, ${suggestedCount} suggested matches).`
      : `${matchedCount} matched, ${suggestedCount} suggested, ${unmatchedCount} missing entries awaiting confirmation.`;

  return {
    accountId,
    status,
    statementOpeningMinor: stmtOpen,
    statementClosingMinor: stmtClose,
    ledgerExpectedClosingMinor,
    closingDifferenceMinor,
    explanation,
    matchedCount,
    suggestedCount,
    duplicateCount,
    unmatchedCount,
    rows,
  };
}
