// Strict validators for requests and model output. Rejects unexpected payloads instead of silently repairing.
import { HttpError } from "./guard.ts";
import { sanitizeUntrusted } from "./gemini.ts";

type Obj = Record<string, unknown>;

export function isObj(v: unknown): v is Obj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function finiteBoundedNumber(v: unknown, min = -1e12, max = 1e12): number {
  const n = Number(v ?? 0);
  if (!Number.isFinite(n)) throw new HttpError(400, "invalid_request");
  return Math.min(max, Math.max(min, n));
}

function nonEmptyBoundedString(v: unknown, maxLen: number): string {
  if (typeof v !== "string") throw new HttpError(502, "ai_bad_response");
  const trimmed = v.trim();
  if (!trimmed) throw new HttpError(502, "ai_bad_response");
  return trimmed.slice(0, maxLen);
}

export interface ValidatedAnalyzeRequest {
  mode: "coach" | "market_pulse";
  salaryRupees: number;
  fixedBaselineRupees: number;
  currentLiquidBalanceRupees: number;
  dailySafeUpiRupees: number;
  sevenDayBurnPercent: number;
  regretLeakTotalRupees: number;
  topLeakMerchants: { name: string; totalRupees: number }[];
  sevenSevenSevenStatus: string;
  emergencyRunwayMonths: number;
  equityToDebtRatio: string;
  userCity: string;
}

export function validateAnalyzeRequest(raw: unknown): ValidatedAnalyzeRequest {
  if (!isObj(raw)) throw new HttpError(400, "invalid_request");
  const mode = raw.mode === "market_pulse" ? "market_pulse" : raw.mode === undefined || raw.mode === "coach" ? "coach" : null;
  if (!mode) throw new HttpError(400, "invalid_request");

  const rawMerchants = raw.topLeakMerchants === undefined ? [] : raw.topLeakMerchants;
  if (!Array.isArray(rawMerchants)) throw new HttpError(400, "invalid_request");

  const topLeakMerchants = rawMerchants.slice(0, 5).map((m) => {
    if (!isObj(m)) throw new HttpError(400, "invalid_request");
    const name = sanitizeUntrusted(String(m.name ?? "Merchant"), 60) || "Merchant";
    const totalRupees = finiteBoundedNumber(m.totalRupees, 0, 1e10);
    return { name, totalRupees };
  });

  return {
    mode,
    salaryRupees: finiteBoundedNumber(raw.salaryRupees, 0, 1e10),
    fixedBaselineRupees: finiteBoundedNumber(raw.fixedBaselineRupees, 0, 1e10),
    currentLiquidBalanceRupees: finiteBoundedNumber(raw.currentLiquidBalanceRupees, -1e10, 1e10),
    dailySafeUpiRupees: finiteBoundedNumber(raw.dailySafeUpiRupees, 0, 1e9),
    sevenDayBurnPercent: finiteBoundedNumber(raw.sevenDayBurnPercent, 0, 10000),
    regretLeakTotalRupees: finiteBoundedNumber(raw.regretLeakTotalRupees, 0, 1e10),
    topLeakMerchants,
    sevenSevenSevenStatus: sanitizeUntrusted(String(raw.sevenSevenSevenStatus ?? "AMBER"), 24) || "AMBER",
    emergencyRunwayMonths: finiteBoundedNumber(raw.emergencyRunwayMonths, 0, 1200),
    equityToDebtRatio: sanitizeUntrusted(String(raw.equityToDebtRatio ?? "60:40"), 20) || "60:40",
    userCity: sanitizeUntrusted(String(raw.userCity ?? "Chennai"), 40) || "Chennai",
  };
}

export function validateAnalyzeOutput(raw: unknown, mode: "coach" | "market_pulse"): Record<string, unknown> {
  if (!isObj(raw)) throw new HttpError(502, "ai_bad_response");
  const c = typeof raw.confidence === "number" && Number.isFinite(raw.confidence)
    ? Math.min(1, Math.max(0, raw.confidence))
    : 0.75;

  if (mode === "market_pulse") {
    return {
      niftyLevelAndTrend: nonEmptyBoundedString(raw.niftyLevelAndTrend, 600),
      goldRateContext: nonEmptyBoundedString(raw.goldRateContext, 600),
      rbiRepoRateAndInflation: nonEmptyBoundedString(raw.rbiRepoRateAndInflation, 600),
      generalFrameworkGuidance: nonEmptyBoundedString(raw.generalFrameworkGuidance, 800),
      asOfTimestamp: typeof raw.asOfTimestamp === "string" ? raw.asOfTimestamp.trim().slice(0, 80) : new Date().toISOString(),
      confidence: c,
    };
  }

  return {
    cashflowLeakDiagnosis: nonEmptyBoundedString(raw.cashflowLeakDiagnosis, 900),
    paydayTransferPlan: nonEmptyBoundedString(raw.paydayTransferPlan, 900),
    allocationFrameworkContext: nonEmptyBoundedString(raw.allocationFrameworkContext, 900),
    emergencyAndSevenSevenSeven: nonEmptyBoundedString(raw.emergencyAndSevenSevenSeven, 900),
    ...(typeof raw.tamilSummary === "string" && raw.tamilSummary.trim()
      ? { tamilSummary: raw.tamilSummary.trim().slice(0, 600) }
      : {}),
    confidence: c,
  };
}

const VALID_ITEM_ID = /^[A-Za-z0-9._-]{1,64}$/;
const VALID_BUCKET = new Set(["MICRO", "SMALL", "MEDIUM", "LARGE", "HIGH"]);
const VALID_RAIL = new Set(["UPI_P2M", "UPI_P2P", "CARD", "NETBANKING", "CASH", "ATM", "AUTO_DEBIT", "NON_UPI"]);

export interface ValidatedCategorizeItem {
  id: string;
  merchantString: string;
  amountBucket: string;
  rail: string;
}

export function validateCategorizeRequest(raw: unknown): ValidatedCategorizeItem[] {
  if (!isObj(raw) || !Array.isArray(raw.items)) throw new HttpError(400, "invalid_request");
  const seen = new Set<string>();
  return raw.items.slice(0, 30).map((item, idx) => {
    if (!isObj(item)) throw new HttpError(400, "invalid_request");
    const rawId = item.id !== undefined && item.id !== null ? String(item.id).trim() : `item_${idx}`;
    if (!VALID_ITEM_ID.test(rawId) || seen.has(rawId)) {
      throw new HttpError(400, "invalid_request");
    }
    seen.add(rawId);

    const merchantString = sanitizeUntrusted(String(item.merchantString ?? item.merchant ?? ""), 120);
    const bucket = String(item.amountBucket ?? "SMALL").trim().toUpperCase();
    const rail = String(item.rail ?? "UPI_P2M").trim().toUpperCase();
    return {
      id: rawId,
      merchantString,
      amountBucket: VALID_BUCKET.has(bucket) ? bucket : "SMALL",
      rail: VALID_RAIL.has(rail) ? rail : "NON_UPI",
    };
  });
}

const VALID_JARS = new Set(["NEEDS", "FREEDOM_SIP", "EDUCATION", "PLAY", "LONG_TERM", "GIVING"]);
const VALID_TAGS = new Set(["NEED", "PLANNED_WANT", "REGRET_LEAK", "UNPLANNED_TRANSFER"]);

export function validateCategorizeOutput(raw: unknown, expectedIds: Set<string>) {
  if (!isObj(raw) || !Array.isArray(raw.suggestions)) throw new HttpError(502, "ai_bad_response");
  const seen = new Set<string>();
  const out = [];

  for (const s of raw.suggestions) {
    if (!isObj(s) || typeof s.id !== "string" || !expectedIds.has(s.id) || seen.has(s.id)) continue;
    const jarBucket = typeof s.jarBucket === "string" ? s.jarBucket.trim().toUpperCase() : "";
    const rawTag = typeof s.suggestedTag === "string" ? s.suggestedTag.trim().toUpperCase() : "";
    if (!VALID_JARS.has(jarBucket) || !VALID_TAGS.has(rawTag)) continue;
    if (typeof s.confidence !== "number" || !Number.isFinite(s.confidence)) continue;

    seen.add(s.id);
    const isRegretCandidate = rawTag === "REGRET_LEAK";
    out.push({
      id: s.id,
      category: sanitizeUntrusted(String(s.category ?? "General Spend"), 50) || "General Spend",
      jarBucket,
      suggestedTag: isRegretCandidate ? "PLANNED_WANT" : rawTag,
      isRegretCandidate,
      isSubscriptionMandate: Boolean(s.isSubscriptionMandate),
      cleanMerchantName: sanitizeUntrusted(String(s.cleanMerchantName ?? s.category ?? "Merchant"), 60) || "Merchant",
      confidence: Math.min(1, Math.max(0, s.confidence)),
    });
  }
  return out;
}
