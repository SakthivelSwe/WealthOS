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
import { validateCategorizeOutput, validateCategorizeRequest } from "../_shared/validate.ts";

const CATEGORIZE_SCHEMA = `
Respond with JSON matching:
{
  "suggestions": [
    {
      "id": "string (matching input id)",
      "category": "string (suggested category name, e.g. Groceries, Dining, Fuel, Utilities)",
      "jarBucket": "NEEDS | FREEDOM_SIP | EDUCATION | PLAY | LONG_TERM | GIVING",
      "suggestedTag": "NEED | PLANNED_WANT | REGRET_LEAK | UNPLANNED_TRANSFER",
      "isSubscriptionMandate": boolean,
      "cleanMerchantName": "string (clean brand/merchant name)",
      "confidence": number between 0 and 1
    }
  ]
}
Omit items you are uncertain about. Never invent IDs not present in the input.
`;

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return corsPreflight(req);
  const requestId = crypto.randomUUID();
  if (req.method !== "POST") return errorResponse(405, "method_not_allowed", requestId, req);

  try {
    const userId = await requireUser(req);
    checkMinuteLimit(userId);

    const rawBody = await readLimitedJson(req);
    const items = validateCategorizeRequest(rawBody);
    if (items.length === 0) {
      return json(200, { requestId, suggestions: [] }, req);
    }

    await consumeDailyQuota(userId);

    const userText = [
      "USER FINANCIAL DATA (MERCHANT STRINGS ONLY - NO AMOUNTS OR PERSONAL NAMES)",
      "--------------------------------------------------------------------------",
      ...items.map((i) => `ID: ${i.id} | Merchant: "${i.merchantString}" | Bucket: ${i.amountBucket} | Rail: ${i.rail}`),
      "--------------------------------------------------------------------------",
    ].join("\n");

    const geminiRes = await callGemini(`${SYSTEM_RULES}\n${CATEGORIZE_SCHEMA}`, userText);
    const itemIds = new Set(items.map((i) => i.id));
    const validSuggestions = validateCategorizeOutput(geminiRes.data, itemIds);

    return json(200, {
      requestId,
      model: modelName(),
      suggestions: validSuggestions,
      disclaimer: "Suggestions only. Regret leak is user judgement. Nothing is saved until confirmed.",
    }, req);
  } catch (e) {
    if (e instanceof HttpError) return errorResponse(e.status, e.code, requestId, req);
    return errorResponse(500, "internal_error", requestId, req);
  }
});
