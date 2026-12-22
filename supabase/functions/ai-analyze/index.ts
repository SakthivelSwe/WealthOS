import {
  checkMinuteLimit,
  consumeDailyQuota,
  corsPreflight,
  errorResponse,
  HttpError,
  json,
  readLimitedJson,
  requireUser,
} from "../_shared/guard.ts";
import { callGemini, modelName, SYSTEM_RULES } from "../_shared/gemini.ts";
import { validateAnalyzeOutput, validateAnalyzeRequest } from "../_shared/validate.ts";

const COACH_SCHEMA_HINT = `
Respond with JSON matching:
{
  "cashflowLeakDiagnosis": "string: diagnosis of cash flow, 7-day velocity, and leak patterns",
  "paydayTransferPlan": "string: step-by-step instructions for moving money in first 48h using provided amounts",
  "allocationFrameworkContext": "string: reference frameworks (e.g. 6-Jar, index SIP, 60:40) as general principles",
  "emergencyAndSevenSevenSeven": "string: assessment of 7-7-7 health rules and emergency runway status",
  "tamilSummary": "string (optional): 2-sentence summary in simple Tamil",
  "confidence": 0.95
}
`;

const MARKET_PULSE_SCHEMA_HINT = `
Respond with JSON matching:
{
  "niftyLevelAndTrend": "string: current Nifty 50 and Sensex levels and recent trend",
  "goldRateContext": "string: current 22K and 24K gold rate per gram in India/user city with historical context",
  "rbiRepoRateAndInflation": "string: current RBI policy repo rate and CPI inflation overview",
  "generalFrameworkGuidance": "string: non-personalized asset allocation commentary citing reference video rules",
  "asOfTimestamp": "string: timestamp of retrieved market data",
  "confidence": 0.9
}
`;

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return corsPreflight(req);
  const requestId = crypto.randomUUID();
  if (req.method !== "POST") return errorResponse(405, "method_not_allowed", requestId, req);

  try {
    const userId = await requireUser(req);
    checkMinuteLimit(userId);

    // Validate request structure BEFORE consuming daily AI quota
    const rawBody = await readLimitedJson(req);
    const input = validateAnalyzeRequest(rawBody);

    await consumeDailyQuota(userId);

    const isMarketPulse = input.mode === "market_pulse";
    const promptData = [
      "USER FINANCIAL DATA (AGGREGATES ONLY)",
      "------------------------------------",
      `Mode: ${input.mode}`,
      `Salary: ₹${input.salaryRupees}`,
      `Fixed Baseline (Essentials): ₹${input.fixedBaselineRupees}`,
      `Current Liquid Balance: ₹${input.currentLiquidBalanceRupees}`,
      `Daily Safe Spend Allowance: ₹${input.dailySafeUpiRupees}`,
      `7-Day Discretionary Velocity: ${input.sevenDayBurnPercent}%`,
      `User-Tagged Joyless Leaks: ₹${input.regretLeakTotalRupees}`,
      `Emergency Runway: ${input.emergencyRunwayMonths} months`,
      `7-7-7 Health Status: ${input.sevenSevenSevenStatus}`,
      `Target Asset Split: ${input.equityToDebtRatio}`,
      `User City: ${input.userCity}`,
      `Top Merchants: ${input.topLeakMerchants.map((m) => `${m.name}: ₹${m.totalRupees}`).join(", ")}`,
      "------------------------------------",
    ].join("\n");

    const schemaHint = isMarketPulse ? MARKET_PULSE_SCHEMA_HINT : COACH_SCHEMA_HINT;
    const systemPrompt = `${SYSTEM_RULES}\n${schemaHint}`;

    const geminiRes = await callGemini(systemPrompt, promptData, {
      enableGrounding: isMarketPulse,
    });

    const validatedData = validateAnalyzeOutput(geminiRes.data, input.mode);

    return json(200, {
      requestId,
      model: modelName(),
      mode: input.mode,
      data: validatedData,
      sources: geminiRes.sources || [],
      timestamp: new Date().toISOString(),
      disclaimer: "Educational, not financial advice. No numbers were recomputed by AI.",
    }, req);
  } catch (e) {
    if (e instanceof HttpError) return errorResponse(e.status, e.code, requestId, req);
    return errorResponse(500, "internal_error", requestId, req);
  }
});
