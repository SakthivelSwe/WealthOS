package app.privatemoney.cloud

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

/**
 * AI Service for Money Lens insights, categorized spending, and bank statement extraction.
 *
 * In accordance with docs/AI.md:
 * - Client-side GEMINI_API_KEY embedding is strictly prohibited.
 * - Server-side Gemini processing operates via authenticated Supabase Edge Functions.
 * - When offline or unauthenticated, deterministic financial rule engines provide advice.
 */
class GeminiAIService {

    /**
     * Extracts a list of transactions from raw bank statement text.
     * Supports Indian number formatting (lakhs/crores), international formats,
     * debit/credit keywords (DR/CR, salary, refund, deposit), reference numbers,
     * and flags ambiguous direction rows for manual review rather than guessing.
     */
    suspend fun extractTransactions(statementText: String): String = withContext(Dispatchers.IO) {
        val lines = statementText.lines()
        val array = JSONArray()

        // Supports YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY
        val dateRegex = Regex("""\b(\d{4}[-/.]\d{2}[-/.]\d{2}|\d{2}[-/.]\d{2}[-/.]\d{4}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})\b""")

        // Supports Indian numbering (e.g. 1,50,000.00), Western (e.g. 150,000.00), and unformatted
        val amountRegex = Regex(
            """(?i)(?:rs\.?|inr|\$|€|£|₹)?\s*([+-]?\(?\s*(?:\d{1,2}(?:,\d{2})+,\d{3}|\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?\s*\)?)"""
        )

        val creditKeywords = Regex("""(?i)\b(cr\.?|credit|credited|salary|refund|cashback|interest|deposit|reversal|received)\b""")
        val debitKeywords = Regex("""(?i)\b(dr\.?|debit|debited|withdrawal|withdrawn|paid|sent|purchase|pos|atm)\b""")
        val refRegex = Regex("""(?i)\b(?:upi[/:]?|neft[/:]?|imps[/:]?|utr[/:]?|ref(?:erence)?[/:]?)\s*([a-z0-9]{6,25})\b""")

        for (line in lines) {
            val trimmed = line.trim()
            if (trimmed.isBlank()) continue

            val dateMatch = dateRegex.find(trimmed) ?: continue

            // Strip the date first so the year (e.g. 2026) is never misidentified as an amount
            var nonDateText = trimmed.removeRange(dateMatch.range)

            // Extract reference first if present so long UPI/NEFT/IMPS/UTR numbers are not misidentified as amounts
            val refMatch = refRegex.find(nonDateText)
            val referenceNumber = refMatch?.groupValues?.getOrNull(1)
            if (refMatch != null) {
                nonDateText = nonDateText.removeRange(refMatch.range)
            }

            // Find candidate amounts in non-date, non-reference text
            val allAmountMatches = amountRegex.findAll(nonDateText).toList()
            if (allAmountMatches.isEmpty()) continue

            // Prioritize matches with currency symbols or decimals/commas
            val amountMatch = allAmountMatches.firstOrNull { m ->
                val v = m.value.lowercase()
                v.contains("rs") || v.contains("inr") || v.contains("$") || v.contains("€") || v.contains("£") || v.contains("₹")
            } ?: allAmountMatches.firstOrNull { m ->
                m.groupValues[1].contains(".") || m.groupValues[1].contains(",")
            } ?: allAmountMatches.last()

            val rawAmtStr = amountMatch.groupValues[1].trim()
            val isParenthesized = rawAmtStr.startsWith("(") && rawAmtStr.endsWith(")")
            val hasMinus = rawAmtStr.startsWith("-") || isParenthesized
            val hasPlus = rawAmtStr.startsWith("+")

            val cleanDigits = rawAmtStr.replace(Regex("""[^0-9.]"""), "")
            val numericVal = cleanDigits.toDoubleOrNull() ?: 0.0
            if (numericVal <= 0.0) continue

            val parts = cleanDigits.split(".")
            val integerPart = parts[0].toLongOrNull() ?: 0L
            val decimalPart = if (parts.size > 1) parts[1].padEnd(2, '0').take(2).toIntOrNull() ?: 0 else 0
            val absMinor = integerPart * 100 + decimalPart

                // Check direction context in text outside matched amount
                val contextText = trimmed.replace(amountMatch.value, " ")
                val hasCreditKeyword = creditKeywords.containsMatchIn(contextText) || hasPlus
                val hasDebitKeyword = debitKeywords.containsMatchIn(contextText) || hasMinus

                val isCredit: Boolean
                val isDebit: Boolean
                val isAmbiguous: Boolean
                val finalType: String
                val signedMinor: Long
                val signedMajor: Double

                if (hasCreditKeyword && !hasDebitKeyword) {
                    isCredit = true
                    isDebit = false
                    isAmbiguous = false
                    finalType = "INCOME"
                    signedMinor = absMinor
                    signedMajor = numericVal
                } else if (hasDebitKeyword && !hasCreditKeyword) {
                    isCredit = false
                    isDebit = true
                    isAmbiguous = false
                    finalType = "EXPENSE"
                    signedMinor = -absMinor
                    signedMajor = -numericVal
                } else {
                    // Ambiguous direction: both or neither indicator matched.
                    // Flag for manual review rather than silently guessing negative.
                    isCredit = false
                    isDebit = false
                    isAmbiguous = true
                    finalType = "AMBIGUOUS"
                    signedMinor = -absMinor
                    signedMajor = -numericVal
                }

                // Clean description
                var desc = trimmed
                    .replace(dateMatch.value, "")
                    .replace(amountMatch.value, "")
                if (refMatch != null) {
                    desc = desc.replace(refMatch.value, "")
                }
                desc = desc.replace(Regex("""\s+"""), " ").trim()

                val merchantGuess = desc
                    .replace(Regex("""(?i)\b(cr\.?|dr\.?|upi|neft|imps|pos|inr|rs\.?)\b"""), "")
                    .replace(Regex("""[^a-zA-Z0-9\s&]"""), "")
                    .trim()
                    .take(40)
                    .ifBlank { "Statement Item" }

                array.put(JSONObject().apply {
                    put("date", dateMatch.value.replace('/', '-').replace('.', '-'))
                    put("amount", signedMajor)
                    put("amountMinor", signedMinor)
                    put("type", finalType)
                    put("isCredit", isCredit)
                    put("isDebit", isDebit)
                    put("isAmbiguous", isAmbiguous)
                    put("needsReview", isAmbiguous)
                    put("merchant", merchantGuess)
                    put("reference", referenceNumber ?: JSONObject.NULL)
                    put("description", desc.ifBlank { "Statement Item" })
                })
        }
        array.toString()
    }

    /**
     * Guesses the category ID based on the transaction description and merchant.
     */
    suspend fun categorizeTransaction(
        merchant: String?,
        description: String?,
        defaultCategories: List<Pair<String, String>>,
    ): String? = withContext(Dispatchers.IO) {
        val query = "${merchant.orEmpty()} ${description.orEmpty()}".lowercase()
        if (query.isBlank()) return@withContext null

        val keywordCategoryMap = mapOf(
            "grocer" to listOf("supermarket", "mart", "grocery", "groceries", "blinkit", "zepto", "instamart", "bigbasket", "dmart"),
            "food" to listOf("swiggy", "zomato", "restaurant", "cafe", "coffee", "starbucks", "mcdonalds", "pizza", "dining", "bakery", "chai", "tea"),
            "bill" to listOf("electric", "water", "gas", "broadband", "wifi", "bill", "recharge", "airtel", "jio", "utilities", "rent"),
            "transport" to listOf("uber", "ola", "metro", "fuel", "petrol", "diesel", "parking", "toll"),
            "shop" to listOf("amazon", "flipkart", "myntra", "zara", "clothing", "retail", "shopping"),
            "invest" to listOf("zerodha", "groww", "sip", "mutual fund", "etf", "sebi", "demat"),
        )

        for ((catKeyword, terms) in keywordCategoryMap) {
            if (terms.any { query.contains(it) }) {
                val match = defaultCategories.find {
                    it.second.contains(catKeyword, ignoreCase = true) ||
                        it.first.contains(catKeyword, ignoreCase = true)
                }
                if (match != null) return@withContext match.first
            }
        }
        null
    }

    /**
     * Synthesizes actionable financial advice and over-expense diagnostics
     * grounded in timeless principles from global financial literature.
     */
    suspend fun generateFinancialAdvice(
        currencySymbol: String,
        weeklySpend: Long,
        lastWeekSpend: Long,
        topCategory: String,
        topCategorySpend: Long,
        totalMonthlyExpense: Long,
        basisIncome: Long,
        minorUnit: Int = 2,
    ): String = withContext(Dispatchers.IO) {
        var div = 1.0
        repeat(minorUnit) { div *= 10.0 }
        val weeklySpendMajor = weeklySpend / div
        val topCategorySpendMajor = topCategorySpend / div

        val paceDiagnosis = when {
            lastWeekSpend > 0 && weeklySpend > lastWeekSpend -> {
                val percentIncrease = app.privatemoney.domain.model.Money.calculatePercentage(weeklySpend - lastWeekSpend, lastWeekSpend)
                val dailyCeiling = maxOf(50L, app.privatemoney.domain.model.Money.roundHalfUp(weeklySpend * 85L, 700L))
                val dailyMajor = dailyCeiling / div
                "• **Pacing Alert (Local Rule Heuristic)**: Outflows increased by **$percentIncrease%** over last week, driven primarily by **$topCategory** ($currencySymbol${String.format(java.util.Locale.US, "%.2f", topCategorySpendMajor)}). Recommended discretionary ceiling: **$currencySymbol${String.format(java.util.Locale.US, "%.2f", dailyMajor)}/day**."
            }
            lastWeekSpend > 0 && weeklySpend < lastWeekSpend -> {
                val percentDecrease = app.privatemoney.domain.model.Money.calculatePercentage(lastWeekSpend - weeklySpend, lastWeekSpend)
                "• **Pacing Health (Local Rule Heuristic)**: Weekly spending dropped **$percentDecrease%** versus last week. Primary category: **$topCategory** ($currencySymbol${String.format(java.util.Locale.US, "%.2f", topCategorySpendMajor)})."
            }
            else -> {
                "• **Pacing Diagnostic (Local Rule Heuristic)**: Weekly outflow is currently **$currencySymbol${String.format(java.util.Locale.US, "%.2f", weeklySpendMajor)}**, led by **$topCategory**. Keep discretionary purchases bounded."
            }
        }

        val expensePctOfIncome = if (basisIncome > 0L) app.privatemoney.domain.model.Money.calculatePercentage(totalMonthlyExpense, basisIncome) else 0
        val wisdomRule = when {
            basisIncome > 0 && expensePctOfIncome > 70 -> {
                "• **The Richest Man in Babylon**: *\"A part of all you earn is yours to keep.\"* Monthly outflow is $expensePctOfIncome% of income basis. Prioritize savings first before other obligations."
            }
            topCategory.contains("Food", ignoreCase = true) || topCategory.contains("Shop", ignoreCase = true) -> {
                "• **The Psychology of Money**: *\"Spending money to show people how much money you have is the fastest way to have less money.\"* Pause 24 hours on discretionary wants."
            }
            else -> {
                "• **Conscious Spending Principle**: Direct spending intentionally toward essentials and compounding savings."
            }
        }

        "$paceDiagnosis\n$wisdomRule"
    }

    fun getFallbackAdvice(currencySymbol: String, weeklySpend: Long, topCategory: String, minorUnit: Int = 2): String {
        val majorStr = if (weeklySpend > 0L) {
            val formatted = java.math.BigDecimal.valueOf(weeklySpend, minorUnit).setScale(minorUnit, java.math.RoundingMode.HALF_UP).toPlainString()
            "$currencySymbol$formatted"
        } else {
            val zero = java.math.BigDecimal.ZERO.setScale(minorUnit).toPlainString()
            "$currencySymbol$zero"
        }
        return "• **Offline Diagnostic**: Current 7-day outflow is $majorStr, led by **$topCategory**. Keep daily discretionary spending bounded.\n• **Educational Notice**: Not personalized financial advice."
    }
}

