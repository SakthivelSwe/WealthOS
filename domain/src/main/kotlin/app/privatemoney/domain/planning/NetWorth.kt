package app.privatemoney.domain.planning

import app.privatemoney.domain.model.Money

data class NetWorthAccountInput(
    val id: String,
    val name: String,
    val type: String, // BANK, CASH, UPI_WALLET, SAVINGS, CREDIT_CARD, INVESTMENT, LOAN, OTHER_ASSET, OTHER_LIABILITY
    val currency: String,
    val balanceMinor: Long,
    val includeInNetWorth: Boolean = true,
    val archived: Boolean = false,
)

data class NetWorthDebtInput(
    val id: String,
    val name: String,
    val currency: String,
    val currentBalanceMinor: Long,
    val linkedAccountId: String? = null,
    val archived: Boolean = false,
)

data class NetWorthValuationInput(
    val id: String,
    val accountId: String? = null,
    val assetLabel: String,
    val assetKind: String, // INVESTMENT, FIXED_DEPOSIT, REAL_ESTATE, GOLD, RETIREMENT, LIABILITY, OTHER_ASSET
    val valuationMinor: Long,
    val currency: String,
    val valuationDate: String,
    val deletedAt: Long? = null,
)

data class CurrencyNetWorthBreakdown(
    val currency: String,
    val bankAndCashAssetsMinor: Long,
    val investmentAssetsMinor: Long,
    val otherAssetsMinor: Long,
    val totalAssetsMinor: Long,
    val creditCardLiabilitiesMinor: Long,
    val loanAndDebtLiabilitiesMinor: Long,
    val totalLiabilitiesMinor: Long,
    val netWorthMinor: Long,
    val manualValuationsIncludedCount: Int,
)

data class NetWorthTrendPoint(
    val monthYmd: String, // YYYY-MM
    val assetsMinor: Long,
    val liabilitiesMinor: Long,
    val netWorthMinor: Long,
)

/**
 * Deterministic Net-Worth & Balance Sheet Engine.
 * - Never fabricates investment prices; manual valuations carry explicit valuationDate.
 * - Segregates strictly by currency (optional user FX conversion uses explicit integer bps rates).
 * - Never double-counts linked accounts/loans or manual overrides linked to an accountId.
 */
object NetWorthEngine {

    fun computeByCurrency(
        accounts: List<NetWorthAccountInput>,
        debts: List<NetWorthDebtInput>,
        valuations: List<NetWorthValuationInput> = emptyList(),
    ): List<CurrencyNetWorthBreakdown> {
        val activeAccounts = accounts.filter { !it.archived && it.includeInNetWorth }
        val activeDebts = debts.filter { !it.archived }
        val activeVals = valuations.filter { it.deletedAt == null }

        val currencies = (activeAccounts.map { it.currency } +
            activeDebts.map { it.currency } +
            activeVals.map { it.currency })
            .distinct()
            .sorted()

        return currencies.map { cur ->
            val accts = activeAccounts.filter { it.currency.equals(cur, ignoreCase = true) }
            val curDebts = activeDebts.filter { it.currency.equals(cur, ignoreCase = true) }
            val curVals = activeVals.filter { it.currency.equals(cur, ignoreCase = true) }

            // Map accountId -> overriding manual valuation so linked assets are NEVER double-counted
            val overrideByAccount = curVals.filter { !it.accountId.isNullOrBlank() }
                .associateBy { it.accountId!! }

            var bankCash = 0L
            var investments = 0L
            var otherAssets = 0L
            var ccLiabilities = 0L
            var loanLiabilities = 0L

            val loanOrCcAccountNames = mutableSetOf<String>()
            val coveredAccountIds = mutableSetOf<String>()

            for (a in accts) {
                coveredAccountIds.add(a.id)
                val effectiveBal = overrideByAccount[a.id]?.valuationMinor ?: a.balanceMinor

                when (a.type) {
                    "BANK", "CASH", "UPI_WALLET", "SAVINGS" -> {
                        if (effectiveBal >= 0L) bankCash += effectiveBal
                        else loanLiabilities += -effectiveBal
                    }
                    "INVESTMENT" -> {
                        if (effectiveBal >= 0L) investments += effectiveBal
                        else loanLiabilities += -effectiveBal
                    }
                    "OTHER_ASSET" -> {
                        if (effectiveBal >= 0L) otherAssets += effectiveBal
                        else loanLiabilities += -effectiveBal
                    }
                    "CREDIT_CARD" -> {
                        loanOrCcAccountNames.add(a.name.trim().lowercase())
                        if (effectiveBal < 0L) ccLiabilities += -effectiveBal
                        else if (effectiveBal > 0L) bankCash += effectiveBal // CC overpayment credit
                    }
                    "LOAN", "OTHER_LIABILITY" -> {
                        loanOrCcAccountNames.add(a.name.trim().lowercase())
                        if (effectiveBal < 0L) loanLiabilities += -effectiveBal
                        else if (effectiveBal > 0L) loanLiabilities += effectiveBal // positive balance recorded on liability account = debt owed
                    }
                }
            }

            // Standalone manual valuations (not linked to an already-counted account)
            for (v in curVals.filter { it.accountId.isNullOrBlank() || it.accountId !in coveredAccountIds }) {
                if (v.assetKind == "LIABILITY") {
                    loanLiabilities += maxOf(0L, v.valuationMinor)
                } else if (v.assetKind == "INVESTMENT" || v.assetKind == "FIXED_DEPOSIT" || v.assetKind == "GOLD" || v.assetKind == "RETIREMENT") {
                    if (v.valuationMinor >= 0L) investments += v.valuationMinor
                    else loanLiabilities += -v.valuationMinor
                } else {
                    if (v.valuationMinor >= 0L) otherAssets += v.valuationMinor
                    else loanLiabilities += -v.valuationMinor
                }
            }

            // Debts not already represented by a linked LOAN/CC account (prevents double-counting!)
            for (d in curDebts) {
                val linkedById = !d.linkedAccountId.isNullOrBlank() && d.linkedAccountId in coveredAccountIds
                val linkedByName = d.name.trim().lowercase() in loanOrCcAccountNames
                if (!linkedById && !linkedByName && d.currentBalanceMinor > 0L) {
                    loanLiabilities += d.currentBalanceMinor
                }
            }

            val totalAssets = bankCash + investments + otherAssets
            val totalLiabilities = ccLiabilities + loanLiabilities
            CurrencyNetWorthBreakdown(
                currency = cur,
                bankAndCashAssetsMinor = bankCash,
                investmentAssetsMinor = investments,
                otherAssetsMinor = otherAssets,
                totalAssetsMinor = totalAssets,
                creditCardLiabilitiesMinor = ccLiabilities,
                loanAndDebtLiabilitiesMinor = loanLiabilities,
                totalLiabilitiesMinor = totalLiabilities,
                netWorthMinor = totalAssets - totalLiabilities,
                manualValuationsIncludedCount = curVals.size,
            )
        }
    }

    /**
     * Converts a foreign-currency minor amount to target-currency minor units using an explicit
     * user-supplied rate scaled by 10_000 (e.g. 1 USD = 85.50 INR -> rateScaled10k = 855000).
     */
    fun convertWithExplicitRate(
        amountMinor: Long,
        sourceMinorUnit: Int,
        targetMinorUnit: Int,
        rateScaled10k: Long,
    ): Long {
        if (rateScaled10k <= 0L || amountMinor == 0L) return 0L
        val neg = amountMinor < 0L
        val absAmt = if (neg) -amountMinor else amountMinor
        var srcPow = 1L
        repeat(sourceMinorUnit.coerceIn(0, 4)) { srcPow *= 10L }
        var dstPow = 1L
        repeat(targetMinorUnit.coerceIn(0, 4)) { dstPow *= 10L }
        val converted = Money.roundHalfUp(absAmt * rateScaled10k * dstPow, 10000L * srcPow)
        return if (neg) -converted else converted
    }
}
