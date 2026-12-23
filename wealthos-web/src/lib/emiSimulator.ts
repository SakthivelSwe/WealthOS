/**
 * WealthOS EMI & Loan Affordability Simulator
 * Conforms to WEALTHOS_FINAL_SPEC.md v3 §5.10, Appendix B, and Life Events Loan Simulator.
 * Pure integer / BigInt scaled arithmetic. Zero float.
 */

import { parsePercentBps, roundHalfUp } from './money';

export interface EmiSimulationResult {
  principalPaise: number;
  annualPercent: number;
  tenureMonths: number;
  emiPaise: number;
  totalInterestPaise: number;
  totalRepaymentPaise: number;
  finalPaymentPaise: number;
}

export interface EmiAffordabilityCheck {
  emiPaise: number;
  salaryPaise: number;
  baselinePaise: number;
  liquidEmergencyPaise: number;
  passesOneSeventhRule: boolean; // emi * 7 <= salary
  passesThirtyPercentCap: boolean; // emi * 100 <= salary * 30
  emiToIncomePctOneDecimal: string;
  jobLossRunwayMonths: number;
}

export type LoanRepaymentMethod = 'REDUCING_BALANCE' | 'ZERO_INTEREST';

export interface LoanOfferInput {
  id: string;
  lenderLabel: string;
  principalMinor: number;
  annualRateBps: number;
  tenureMonths: number;
  processingFeeMinor?: number;
  gstOnFeeBps?: number; // e.g. 1800 for 18% GST on processing fee
  additionalChargesMinor?: number;
  repaymentMethod?: LoanRepaymentMethod;
  firstPaymentDate?: string; // YYYY-MM-DD
}

export interface LoanInstallmentRow {
  installmentNumber: number;
  dueDate: string;
  openingBalanceMinor: number;
  emiMinor: number;
  principalMinor: number;
  interestMinor: number;
  closingBalanceMinor: number;
}

export interface LoanOfferSimulation {
  id: string;
  lenderLabel: string;
  principalMinor: number;
  annualRateBps: number;
  tenureMonths: number;
  repaymentMethod: LoanRepaymentMethod;
  monthlyEmiMinor: number;
  finalPaymentMinor: number;
  totalPrincipalRepaidMinor: number;
  totalInterestMinor: number;
  totalRepaymentMinor: number;
  processingFeeMinor: number;
  gstOnProcessingFeeMinor: number;
  additionalChargesMinor: number;
  upfrontFeesMinor: number;
  totalBorrowingCostMinor: number;
  effectiveTotalOutflowMinor: number;
  firstPaymentDate: string;
  schedule: LoanInstallmentRow[];
}

export interface LoanBudgetContext {
  monthlyIncomeMinor: number;
  existingEmisMinor: number;
  regularMonthlyExpensesMinor: number;
  declaredRepaymentBudgetMinor: number;
}

export interface LoanOfferComparisonItem {
  offer: LoanOfferSimulation;
  fitsDeclaredBudget: boolean;
  fitsDisposableIncome: boolean;
  postEmiDisposableMinor: number;
  totalObligationRatioPctOneDecimal: string;
  extraCostVsCheapestMinor: number;
}

export interface LoanComparisonResult {
  disclaimer: string;
  cheapestOfferId: string | null;
  lowestEmiOfferId: string | null;
  items: LoanOfferComparisonItem[];
}

export const LOAN_SIMULATOR_DISCLAIMER =
  'Illustrative calculation only. Actual lender terms may differ.';

const SCALE = 100000000000000n; // 10^14 precision for rate calculation

function addMonthsClampedYmd(ymd: string, monthsToAdd: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!m) return ymd;
  const startY = parseInt(m[1], 10);
  const startM = parseInt(m[2], 10);
  const startD = parseInt(m[3], 10);

  const zeroBasedMonth = (startM - 1) + monthsToAdd;
  const targetYear = startY + Math.floor(zeroBasedMonth / 12);
  const targetMonth = (zeroBasedMonth % 12) + 1;
  const daysInTargetMonth = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  const clampedDay = Math.min(startD, daysInTargetMonth);
  return `${targetYear}-${String(targetMonth).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

function calculateEmiFromRateBps(
  principalMinor: number,
  annualRateBps: number,
  tenureMonths: number,
  repaymentMethod: LoanRepaymentMethod = 'REDUCING_BALANCE',
  firstPaymentDate: string = '2026-01-01'
): {
  monthlyEmiMinor: number;
  finalPaymentMinor: number;
  totalInterestMinor: number;
  totalRepaymentMinor: number;
  schedule: LoanInstallmentRow[];
} {
  if (!Number.isSafeInteger(principalMinor) || principalMinor <= 0) {
    throw new Error('Principal must be a positive integer in minor units');
  }
  if (!Number.isSafeInteger(tenureMonths) || tenureMonths <= 0) {
    throw new Error('Tenure must be a positive integer in months');
  }
  if (!Number.isSafeInteger(annualRateBps) || annualRateBps < 0) {
    throw new Error('Annual interest rate basis points must be non-negative');
  }

  const effectiveBps = repaymentMethod === 'ZERO_INTEREST' ? 0 : annualRateBps;
  const schedule: LoanInstallmentRow[] = [];

  if (effectiveBps === 0) {
    const emi = roundHalfUp(principalMinor, tenureMonths);
    let balance = principalMinor;
    let totalRepaid = 0;

    for (let m = 1; m <= tenureMonths; m++) {
      const dueDate = addMonthsClampedYmd(firstPaymentDate, m - 1);
      const isLast = m === tenureMonths;
      const principalPaid = isLast ? balance : Math.min(balance, emi);
      const installmentPayment = principalPaid;
      const closing = Math.max(0, balance - principalPaid);
      schedule.push({
        installmentNumber: m,
        dueDate,
        openingBalanceMinor: balance,
        emiMinor: installmentPayment,
        principalMinor: principalPaid,
        interestMinor: 0,
        closingBalanceMinor: closing,
      });
      totalRepaid += installmentPayment;
      balance = closing;
    }

    const finalPayment = schedule[schedule.length - 1]?.emiMinor ?? 0;
    return {
      monthlyEmiMinor: emi,
      finalPaymentMinor: finalPayment,
      totalInterestMinor: 0,
      totalRepaymentMinor: totalRepaid,
      schedule,
    };
  }

  // r = annualRateBps / 120000
  const rateBps = BigInt(effectiveBps);
  const rScale = (rateBps * SCALE) / 120000n;

  let growth = SCALE;
  for (let i = 0; i < tenureMonths; i++) {
    growth = (growth * (SCALE + rScale)) / SCALE;
  }

  const P = BigInt(principalMinor);
  const num = P * rScale * growth;
  const den = (growth - SCALE) * SCALE;
  const emi = Number((2n * num + den) / (2n * den));

  let balance = principalMinor;
  let totalInterest = 0;
  let finalPayment = emi;

  for (let m = 1; m <= tenureMonths; m++) {
    const dueDate = addMonthsClampedYmd(firstPaymentDate, m - 1);
    const interest = Number((2n * BigInt(balance) * rScale + SCALE) / (2n * SCALE));
    totalInterest += interest;

    if (m === tenureMonths) {
      const principalPaid = balance;
      finalPayment = Math.max(0, balance + interest);
      schedule.push({
        installmentNumber: m,
        dueDate,
        openingBalanceMinor: balance,
        emiMinor: finalPayment,
        principalMinor: principalPaid,
        interestMinor: interest,
        closingBalanceMinor: 0,
      });
      balance = 0;
    } else {
      const principalPaid = emi - interest;
      const closing = balance - principalPaid;
      schedule.push({
        installmentNumber: m,
        dueDate,
        openingBalanceMinor: balance,
        emiMinor: emi,
        principalMinor: principalPaid,
        interestMinor: interest,
        closingBalanceMinor: closing,
      });
      balance = closing;
    }
  }

  return {
    monthlyEmiMinor: emi,
    finalPaymentMinor: finalPayment,
    totalInterestMinor: totalInterest,
    totalRepaymentMinor: principalMinor + totalInterest,
    schedule,
  };
}

/**
 * Calculates reducing-balance EMI and amortisation using exact BigInt scaled arithmetic.
 * The last payment absorbs rounding.
 */
export function calculateEmi(
  principalPaise: number,
  annualPercent: number | string,
  tenureMonths: number
): EmiSimulationResult {
  const rateBps = typeof annualPercent === 'number'
    ? parsePercentBps(String(annualPercent))
    : parsePercentBps(annualPercent);
  const res = calculateEmiFromRateBps(principalPaise, rateBps, tenureMonths, 'REDUCING_BALANCE');
  const numericRate = typeof annualPercent === 'number' ? annualPercent : Number(rateBps) / 100;
  return {
    principalPaise,
    annualPercent: numericRate,
    tenureMonths,
    emiPaise: res.monthlyEmiMinor,
    totalInterestPaise: res.totalInterestMinor,
    totalRepaymentPaise: res.totalRepaymentMinor,
    finalPaymentPaise: res.finalPaymentMinor,
  };
}

/**
 * Calculates a complete loan offer simulation including processing fee, optional GST,
 * additional charges, effective total outflow, and full repayment schedule.
 */
export function calculateLoanOffer(input: LoanOfferInput): LoanOfferSimulation {
  const method: LoanRepaymentMethod = input.repaymentMethod || 'REDUCING_BALANCE';
  const firstPaymentDate = input.firstPaymentDate || '2026-01-01';
  const processingFeeMinor = Math.max(0, Math.trunc(input.processingFeeMinor ?? 0));
  const gstOnFeeBps = Math.max(0, Math.trunc(input.gstOnFeeBps ?? 0));
  const additionalChargesMinor = Math.max(0, Math.trunc(input.additionalChargesMinor ?? 0));

  const gstOnProcessingFeeMinor =
    processingFeeMinor > 0 && gstOnFeeBps > 0
      ? roundHalfUp(BigInt(processingFeeMinor) * BigInt(gstOnFeeBps), 10000n)
      : 0;

  const upfrontFeesMinor = processingFeeMinor + gstOnProcessingFeeMinor + additionalChargesMinor;
  const effectiveBps = method === 'ZERO_INTEREST' ? 0 : Math.max(0, Math.trunc(input.annualRateBps));

  const core = calculateEmiFromRateBps(
    Math.trunc(input.principalMinor),
    effectiveBps,
    Math.trunc(input.tenureMonths),
    method,
    firstPaymentDate
  );

  const totalBorrowingCostMinor = core.totalInterestMinor + upfrontFeesMinor;
  const effectiveTotalOutflowMinor = core.totalRepaymentMinor + upfrontFeesMinor;

  return {
    id: input.id,
    lenderLabel: input.lenderLabel.trim() || 'Loan Offer',
    principalMinor: Math.trunc(input.principalMinor),
    annualRateBps: effectiveBps,
    tenureMonths: Math.trunc(input.tenureMonths),
    repaymentMethod: method,
    monthlyEmiMinor: core.monthlyEmiMinor,
    finalPaymentMinor: core.finalPaymentMinor,
    totalPrincipalRepaidMinor: Math.trunc(input.principalMinor),
    totalInterestMinor: core.totalInterestMinor,
    totalRepaymentMinor: core.totalRepaymentMinor,
    processingFeeMinor,
    gstOnProcessingFeeMinor,
    additionalChargesMinor,
    upfrontFeesMinor,
    totalBorrowingCostMinor,
    effectiveTotalOutflowMinor,
    firstPaymentDate,
    schedule: core.schedule,
  };
}

/**
 * Compares multiple manually entered loan offers against the user's declared repayment budget,
 * existing EMIs, and regular monthly expenses. Never recommends or initiates loans automatically.
 */
export function compareLoanOffers(
  offers: LoanOfferInput[],
  budgetContext: LoanBudgetContext
): LoanComparisonResult {
  const sims = offers.map(calculateLoanOffer);
  if (sims.length === 0) {
    return {
      disclaimer: LOAN_SIMULATOR_DISCLAIMER,
      cheapestOfferId: null,
      lowestEmiOfferId: null,
      items: [],
    };
  }

  let cheapest = sims[0];
  let lowestEmi = sims[0];
  for (const s of sims) {
    if (s.effectiveTotalOutflowMinor < cheapest.effectiveTotalOutflowMinor) cheapest = s;
    if (s.monthlyEmiMinor < lowestEmi.monthlyEmiMinor) lowestEmi = s;
  }

  const income = Math.max(0, Math.trunc(budgetContext.monthlyIncomeMinor));
  const existingEmis = Math.max(0, Math.trunc(budgetContext.existingEmisMinor));
  const regularExpenses = Math.max(0, Math.trunc(budgetContext.regularMonthlyExpensesMinor));
  const declaredBudget = Math.max(0, Math.trunc(budgetContext.declaredRepaymentBudgetMinor));
  const availableBeforeNewLoan = income - existingEmis - regularExpenses;

  const items: LoanOfferComparisonItem[] = sims.map(sim => {
    const postEmiDisposableMinor = availableBeforeNewLoan - sim.monthlyEmiMinor;
    const fitsDeclaredBudget = declaredBudget > 0 ? sim.monthlyEmiMinor <= declaredBudget : false;
    const fitsDisposableIncome = income > 0 ? postEmiDisposableMinor >= 0 : false;
    const totalDebtEmi = existingEmis + sim.monthlyEmiMinor;
    const ratioBps = income > 0 ? Number((BigInt(totalDebtEmi) * 1000n) / BigInt(income)) : 0;
    const whole = Math.floor(ratioBps / 10);
    const dec = ratioBps % 10;

    return {
      offer: sim,
      fitsDeclaredBudget,
      fitsDisposableIncome,
      postEmiDisposableMinor,
      totalObligationRatioPctOneDecimal: `${whole}.${dec}%`,
      extraCostVsCheapestMinor: Math.max(0, sim.effectiveTotalOutflowMinor - cheapest.effectiveTotalOutflowMinor),
    };
  });

  return {
    disclaimer: LOAN_SIMULATOR_DISCLAIMER,
    cheapestOfferId: cheapest.id,
    lowestEmiOfferId: lowestEmi.id,
    items,
  };
}

/**
 * Evaluates EMI affordability and job-loss survival check.
 */
export function evaluateEmiAffordability(
  emiPaise: number,
  salaryPaise: number,
  baselinePaise: number,
  liquidEmergencyPaise: number
): EmiAffordabilityCheck {
  const eBig = BigInt(Math.trunc(emiPaise));
  const sBig = BigInt(Math.trunc(salaryPaise));
  const passesOneSeventh = eBig * 7n <= sBig;
  const passesThirtyPercent = eBig * 100n <= sBig * 30n;

  const ratioBps = sBig > 0n ? Number((eBig * 1000n) / sBig) : 0;
  const whole = Math.floor(ratioBps / 10);
  const dec = ratioBps % 10;
  const emiToIncomeStr = `${whole}.${dec}%`;

  const monthlyBurn = baselinePaise + emiPaise;
  const runwayMonths = monthlyBurn > 0 ? Math.floor(liquidEmergencyPaise / monthlyBurn) : 0;

  return {
    emiPaise,
    salaryPaise,
    baselinePaise,
    liquidEmergencyPaise,
    passesOneSeventhRule: passesOneSeventh,
    passesThirtyPercentCap: passesThirtyPercent,
    emiToIncomePctOneDecimal: emiToIncomeStr,
    jobLossRunwayMonths: runwayMonths,
  };
}
