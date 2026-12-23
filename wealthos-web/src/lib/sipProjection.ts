/**
 * WealthOS SIP Milestone & Trajectory Engine
 * Conforms to WEALTHOS_FINAL_SPEC.md v3 §5.8 and Appendix B.
 * Zero float. Integer paise. HALF_UP rounding.
 */

import { roundHalfUp } from './money';

export interface SipPoint {
  month: number;
  investedPaise: number;
  expectedValuePaise: number;
  marginOfSafetyValuePaise: number;
}

/**
 * Determines the month in which the SIP portfolio reaches the target amount.
 * Convention:
 * contribution at start of month
 * balance = roundHalfUp((balance + sip) * (1200 + annualPct) / 1200)
 * milestone check after growth
 * step-up applied after every 12th month: sip = roundHalfUp(sip * (100 + stepUpPct) / 100)
 */
export function sipMonthsToTarget(
  startSipPaise: number,
  annualStepUpPct: number,
  annualReturnPct: number,
  targetPaise: number,
  capMonths: number = 600
): number | null {
  if (startSipPaise <= 0) throw new Error('Start SIP must be positive');
  if (annualReturnPct < 0) throw new Error('Annual return must be non-negative');
  if (annualStepUpPct < 0) throw new Error('Step-up percent must be non-negative');

  let currentSip = startSipPaise;
  let balance = 0;

  for (let m = 1; m <= capMonths; m++) {
    balance = roundHalfUp(BigInt(Math.trunc(balance + currentSip)) * BigInt(1200 + Math.trunc(annualReturnPct)), 1200n);
    if (balance >= targetPaise) return m;
    if (m % 12 === 0) {
      currentSip = roundHalfUp(BigInt(Math.trunc(currentSip)) * BigInt(100 + Math.trunc(annualStepUpPct)), 100n);
    }
  }

  return null;
}

/**
 * Projects the dual-curve SIP trajectory (expected vs margin of safety).
 */
export function projectSipTrajectory(
  startSipPaise: number,
  annualStepUpPct: number,
  months: number = 360,
  expectedReturnPct: number = 12,
  marginOfSafetyReturnPct: number = 8
): SipPoint[] {
  const points: SipPoint[] = [];
  let sipExpected = startSipPaise;
  let sipSafety = startSipPaise;
  let balExpected = 0;
  let balSafety = 0;
  let cumulativeInvested = 0;

  for (let m = 1; m <= months; m++) {
    cumulativeInvested += sipExpected;
    balExpected = roundHalfUp(BigInt(Math.trunc(balExpected + sipExpected)) * BigInt(1200 + Math.trunc(expectedReturnPct)), 1200n);
    balSafety = roundHalfUp(BigInt(Math.trunc(balSafety + sipSafety)) * BigInt(1200 + Math.trunc(marginOfSafetyReturnPct)), 1200n);

    points.push({
      month: m,
      investedPaise: cumulativeInvested,
      expectedValuePaise: balExpected,
      marginOfSafetyValuePaise: balSafety,
    });

    if (m % 12 === 0) {
      sipExpected = roundHalfUp(BigInt(Math.trunc(sipExpected)) * BigInt(100 + Math.trunc(annualStepUpPct)), 100n);
      sipSafety = roundHalfUp(BigInt(Math.trunc(sipSafety)) * BigInt(100 + Math.trunc(annualStepUpPct)), 100n);
    }
  }

  return points;
}
