/**
 * WealthOS Deterministic Net-Worth & Balance Sheet Engine (V2.1)
 * Mirrors Kotlin NetWorthEngine identically:
 * - Zero fabricated investment prices (manual valuations show explicit valuationDate)
 * - Currency-segregated (explicit user bps FX rate conversion helper)
 * - Prevents double-counting linked loans/CC accounts and manual overrides
 */

import { roundHalfUp } from './money';

export interface NetWorthAccountInput {
  id: string;
  name: string;
  type: string;
  currency: string;
  balanceMinor: number;
  includeInNetWorth?: boolean;
  archived?: boolean;
}

export interface NetWorthDebtInput {
  id: string;
  name: string;
  currency: string;
  currentBalanceMinor: number;
  linkedAccountId?: string | null;
  archived?: boolean;
}

export interface NetWorthValuationInput {
  id: string;
  accountId?: string | null;
  assetLabel: string;
  assetKind: string;
  valuationMinor: number;
  currency: string;
  valuationDate: string;
  deletedAt?: number | null;
}

export interface CurrencyNetWorthBreakdown {
  currency: string;
  bankAndCashAssetsMinor: number;
  investmentAssetsMinor: number;
  otherAssetsMinor: number;
  totalAssetsMinor: number;
  creditCardLiabilitiesMinor: number;
  loanAndDebtLiabilitiesMinor: number;
  totalLiabilitiesMinor: number;
  netWorthMinor: number;
  manualValuationsIncludedCount: number;
}

export function computeNetWorthByCurrency(
  accounts: NetWorthAccountInput[],
  debts: NetWorthDebtInput[],
  valuations: NetWorthValuationInput[] = []
): CurrencyNetWorthBreakdown[] {
  const activeAccounts = accounts.filter(a => !a.archived && a.includeInNetWorth !== false);
  const activeDebts = debts.filter(d => !d.archived);
  const activeVals = valuations.filter(v => !v.deletedAt);

  const currencies = Array.from(
    new Set([
      ...activeAccounts.map(a => a.currency),
      ...activeDebts.map(d => d.currency),
      ...activeVals.map(v => v.currency),
    ])
  ).sort();

  return currencies.map(cur => {
    const accts = activeAccounts.filter(a => a.currency.toUpperCase() === cur.toUpperCase());
    const curDebts = activeDebts.filter(d => d.currency.toUpperCase() === cur.toUpperCase());
    const curVals = activeVals.filter(v => v.currency.toUpperCase() === cur.toUpperCase());

    const overrideByAccount = new Map<string, NetWorthValuationInput>();
    for (const v of curVals) {
      if (v.accountId) overrideByAccount.set(v.accountId, v);
    }

    let bankCash = 0;
    let investments = 0;
    let otherAssets = 0;
    let ccLiabilities = 0;
    let loanLiabilities = 0;

    const loanOrCcNames = new Set<string>();
    const coveredAccountIds = new Set<string>();

    for (const a of accts) {
      coveredAccountIds.add(a.id);
      const effectiveBal = overrideByAccount.has(a.id) ? overrideByAccount.get(a.id)!.valuationMinor : a.balanceMinor;

      if (a.type === 'BANK' || a.type === 'CASH' || a.type === 'UPI_WALLET' || a.type === 'SAVINGS') {
        if (effectiveBal >= 0) bankCash += effectiveBal;
        else loanLiabilities += -effectiveBal;
      } else if (a.type === 'INVESTMENT') {
        if (effectiveBal >= 0) investments += effectiveBal;
        else loanLiabilities += -effectiveBal;
      } else if (a.type === 'OTHER_ASSET') {
        if (effectiveBal >= 0) otherAssets += effectiveBal;
        else loanLiabilities += -effectiveBal;
      } else if (a.type === 'CREDIT_CARD') {
        loanOrCcNames.add(a.name.trim().toLowerCase());
        if (effectiveBal < 0) ccLiabilities += -effectiveBal;
        else if (effectiveBal > 0) bankCash += effectiveBal;
      } else if (a.type === 'LOAN' || a.type === 'OTHER_LIABILITY') {
        loanOrCcNames.add(a.name.trim().toLowerCase());
        loanLiabilities += Math.abs(effectiveBal);
      }
    }

    for (const v of curVals) {
      if (v.accountId && coveredAccountIds.has(v.accountId)) continue;
      if (v.assetKind === 'LIABILITY') {
        loanLiabilities += Math.max(0, v.valuationMinor);
      } else if (
        v.assetKind === 'INVESTMENT' ||
        v.assetKind === 'FIXED_DEPOSIT' ||
        v.assetKind === 'GOLD' ||
        v.assetKind === 'RETIREMENT'
      ) {
        if (v.valuationMinor >= 0) investments += v.valuationMinor;
        else loanLiabilities += -v.valuationMinor;
      } else {
        if (v.valuationMinor >= 0) otherAssets += v.valuationMinor;
        else loanLiabilities += -v.valuationMinor;
      }
    }

    for (const d of curDebts) {
      const linkedById = Boolean(d.linkedAccountId && coveredAccountIds.has(d.linkedAccountId));
      const linkedByName = loanOrCcNames.has(d.name.trim().toLowerCase());
      if (!linkedById && !linkedByName && d.currentBalanceMinor > 0) {
        loanLiabilities += d.currentBalanceMinor;
      }
    }

    const totalAssets = bankCash + investments + otherAssets;
    const totalLiabilities = ccLiabilities + loanLiabilities;
    return {
      currency: cur,
      bankAndCashAssetsMinor: bankCash,
      investmentAssetsMinor: investments,
      otherAssetsMinor: otherAssets,
      totalAssetsMinor: totalAssets,
      creditCardLiabilitiesMinor: ccLiabilities,
      loanAndDebtLiabilitiesMinor: loanLiabilities,
      totalLiabilitiesMinor: totalLiabilities,
      netWorthMinor: totalAssets - totalLiabilities,
      manualValuationsIncludedCount: curVals.length,
    };
  });
}

export function convertWithExplicitRate(
  amountMinor: number,
  sourceMinorUnit: number,
  targetMinorUnit: number,
  rateScaled10k: number
): number {
  if (rateScaled10k <= 0 || amountMinor === 0) return 0;
  const neg = amountMinor < 0;
  const absAmt = BigInt(Math.abs(Math.trunc(amountMinor)));
  let srcPow = 1n;
  for (let i = 0; i < Math.min(4, Math.max(0, sourceMinorUnit)); i++) srcPow *= 10n;
  let dstPow = 1n;
  for (let i = 0; i < Math.min(4, Math.max(0, targetMinorUnit)); i++) dstPow *= 10n;
  const converted = roundHalfUp(absAmt * BigInt(Math.trunc(rateScaled10k)) * dstPow, 10000n * srcPow);
  return neg ? -converted : converted;
}
