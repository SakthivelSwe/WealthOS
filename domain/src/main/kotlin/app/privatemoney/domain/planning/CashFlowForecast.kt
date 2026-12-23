package app.privatemoney.domain.planning

import app.privatemoney.domain.model.Money
import java.time.LocalDate

enum class ForecastScenario {
    CONSERVATIVE,
    EXPECTED,
    OPTIMISTIC,
}

enum class ForecastObligationKind {
    SALARY,
    RECURRING_BILL,
    RECURRING_INCOME,
    EMI,
    SAVINGS_CONTRIBUTION,
    LIFE_EVENT_PAYMENT,
    PLANNED_EVENT_EXPENSE,
}

data class ForecastRecurringRule(
    val id: String,
    val title: String,
    val type: String, // "EXPENSE" | "INCOME" | "TRANSFER"
    val amountMinor: Long,
    val currency: String,
    val accountId: String,
    val frequency: String,
    val nextRunDate: String,
    val active: Boolean = true,
    val archived: Boolean = false,
    val isUncertain: Boolean = false,
    val affectsLiquidPool: Boolean = true,
)

data class ForecastDebtRule(
    val id: String,
    val name: String,
    val monthlyEmiMinor: Long,
    val currency: String,
    val dueDayOfMonth: Int = 5,
    val archived: Boolean = false,
)

data class ForecastSavingsRule(
    val id: String,
    val name: String,
    val monthlyContributionMinor: Long,
    val currency: String,
    val dayOfMonth: Int = 10,
    val archived: Boolean = false,
    val affectsSelectedPool: Boolean = false, // true only when inspecting source account in single-account mode
)

data class ForecastEventObligation(
    val id: String,
    val title: String,
    val remainingPayableMinor: Long,
    val currency: String,
    val dueDate: String,
    val isPlannedOnly: Boolean = false,
)

data class CashFlowForecastInput(
    val todayYmd: String,
    val horizonDays: Int, // 30, 90, 180, 365
    val currency: String,
    val openingLiquidBalanceMinor: Long,
    val expectedSalaryMonthlyMinor: Long = 0L,
    val salaryDayOfMonth: Int = 1,
    val salaryIsUncertain: Boolean = false,
    val recurringRules: List<ForecastRecurringRule> = emptyList(),
    val debts: List<ForecastDebtRule> = emptyList(),
    val savingsRules: List<ForecastSavingsRule> = emptyList(),
    val eventObligations: List<ForecastEventObligation> = emptyList(),
    val scenario: ForecastScenario = ForecastScenario.EXPECTED,
    val excludeUncertainForecasts: Boolean = false,
    val excludePlannedOnlyEvents: Boolean = false,
    val accountScopeId: String? = null,
)

data class CashFlowObligationItem(
    val dateYmd: String,
    val title: String,
    val kind: ForecastObligationKind,
    val amountMinor: Long,
    val isCredit: Boolean,
    val isUncertain: Boolean,
    val sourceId: String,
)

data class CashFlowTimelinePoint(
    val dateYmd: String,
    val projectedBalanceMinor: Long,
    val inflowCumulativeMinor: Long,
    val outflowCumulativeMinor: Long,
)

data class CashFlowForecastResult(
    val scenario: ForecastScenario,
    val horizonDays: Int,
    val currency: String,
    val openingBalanceMinor: Long,
    val totalExpectedIncomeMinor: Long,
    val totalExpectedExpenseMinor: Long,
    val netCashFlowMinor: Long,
    val closingBalanceMinor: Long,
    val lowestBalanceMinor: Long,
    val lowestBalanceDateYmd: String,
    val hasNegativeRisk: Boolean,
    val firstNegativeDateYmd: String?,
    val timeline: List<CashFlowTimelinePoint>,
    val items: List<CashFlowObligationItem>,
    val assumptions: List<String>,
    val disclaimer: String,
)

/**
 * Deterministic Cash-Flow Forecasting Engine.
 * Expected future income never alters current cash-in-hand openingBalanceMinor.
 * Uses pure integer/Long minor-unit arithmetic (zero floats).
 */
object CashFlowForecastEngine {

    const val DISCLAIMER =
        "Forecasts are deterministic projections from your persisted schedules and assumptions. Expected future income is NOT cash currently available."

    fun forecast(input: CashFlowForecastInput): CashFlowForecastResult {
        val horizon = input.horizonDays.coerceIn(1, 366)
        val today = LocalDate.parse(input.todayYmd)
        val endDate = today.plusDays(horizon.toLong())

        val (incomeScalePct, discretionaryOutflowPct, contractedOutflowPct) = when (input.scenario) {
            ForecastScenario.CONSERVATIVE -> Triple(90L, 110L, 100L)
            ForecastScenario.EXPECTED -> Triple(100L, 100L, 100L)
            ForecastScenario.OPTIMISTIC -> Triple(105L, 90L, 100L)
        }

        val rawItems = mutableListOf<CashFlowObligationItem>()

        // 1. Expected Salary Credits (future salary dates inside (today, endDate])
        if (input.expectedSalaryMonthlyMinor > 0L && !(input.excludeUncertainForecasts && input.salaryIsUncertain)) {
            val safeDay = input.salaryDayOfMonth.coerceIn(1, 28)
            var cursor = LocalDate.of(today.year, today.month, safeDay)
            if (!cursor.isAfter(today)) {
                cursor = cursor.plusMonths(1)
            }
            while (!cursor.isAfter(endDate)) {
                val scaled = Money.roundHalfUp(input.expectedSalaryMonthlyMinor * incomeScalePct, 100L)
                rawItems.add(
                    CashFlowObligationItem(
                        dateYmd = cursor.toString(),
                        title = "Expected Salary Credit",
                        kind = ForecastObligationKind.SALARY,
                        amountMinor = scaled,
                        isCredit = true,
                        isUncertain = input.salaryIsUncertain,
                        sourceId = "salary_$cursor",
                    )
                )
                cursor = cursor.plusMonths(1)
            }
        }

        // 2. Recurring Rules & Subscriptions
        for (r in input.recurringRules) {
            if (!r.active || r.archived || r.amountMinor <= 0L) continue
            if (!r.currency.equals(input.currency, ignoreCase = true)) continue
            if (input.excludeUncertainForecasts && r.isUncertain) continue
            if (input.accountScopeId != null && r.accountId != input.accountScopeId) continue
            if (r.type.equals("TRANSFER", ignoreCase = true) && !r.affectsLiquidPool) continue

            val startDate = runCatching { LocalDate.parse(r.nextRunDate) }.getOrNull() ?: continue
            val freq = RecurrenceFrequency.fromString(r.frequency)
            var cursor = startDate
            var steps = 0
            while (!cursor.isAfter(endDate) && steps < 400) {
                if (cursor.isAfter(today)) {
                    val isCredit = r.type.equals("INCOME", ignoreCase = true)
                    val pct = if (isCredit) incomeScalePct else discretionaryOutflowPct
                    val scaled = Money.roundHalfUp(r.amountMinor * pct, 100L)
                    rawItems.add(
                        CashFlowObligationItem(
                            dateYmd = cursor.toString(),
                            title = r.title,
                            kind = if (isCredit) ForecastObligationKind.RECURRING_INCOME else ForecastObligationKind.RECURRING_BILL,
                            amountMinor = scaled,
                            isCredit = isCredit,
                            isUncertain = r.isUncertain,
                            sourceId = r.id,
                        )
                    )
                }
                cursor = RecurrenceEngine.nextOccurrenceDate(cursor, freq, startDate.dayOfMonth)
                steps++
            }
        }

        // 3. Loan / Debt EMIs (contractual outflows stay at 100% under Conservative/Expected/Optimistic? Wait: conservative = 100% contractual, or bills higher)
        if (input.accountScopeId == null) {
            for (d in input.debts) {
                if (d.archived || d.monthlyEmiMinor <= 0L) continue
                if (!d.currency.equals(input.currency, ignoreCase = true)) continue
                val safeDay = d.dueDayOfMonth.coerceIn(1, 28)
                var cursor = LocalDate.of(today.year, today.month, safeDay)
                if (!cursor.isAfter(today)) cursor = cursor.plusMonths(1)
                while (!cursor.isAfter(endDate)) {
                    val scaled = Money.roundHalfUp(d.monthlyEmiMinor * contractedOutflowPct, 100L)
                    rawItems.add(
                        CashFlowObligationItem(
                            dateYmd = cursor.toString(),
                            title = "EMI: ${d.name}",
                            kind = ForecastObligationKind.EMI,
                            amountMinor = scaled,
                            isCredit = false,
                            isUncertain = false,
                            sourceId = d.id,
                        )
                    )
                    cursor = cursor.plusMonths(1)
                }
            }
        }

        // 4. Savings Contributions (only deducted when affecting selected pool)
        for (s in input.savingsRules) {
            if (s.archived || s.monthlyContributionMinor <= 0L || !s.affectsSelectedPool) continue
            if (!s.currency.equals(input.currency, ignoreCase = true)) continue
            val safeDay = s.dayOfMonth.coerceIn(1, 28)
            var cursor = LocalDate.of(today.year, today.month, safeDay)
            if (!cursor.isAfter(today)) cursor = cursor.plusMonths(1)
            while (!cursor.isAfter(endDate)) {
                val scaled = Money.roundHalfUp(s.monthlyContributionMinor * discretionaryOutflowPct, 100L)
                rawItems.add(
                    CashFlowObligationItem(
                        dateYmd = cursor.toString(),
                        title = "Savings: ${s.name}",
                        kind = ForecastObligationKind.SAVINGS_CONTRIBUTION,
                        amountMinor = scaled,
                        isCredit = false,
                        isUncertain = false,
                        sourceId = s.id,
                    )
                )
                cursor = cursor.plusMonths(1)
            }
        }

        // 5. Upcoming Life Event Obligations (only remaining unpaid balance!)
        if (input.accountScopeId == null) {
            for (ev in input.eventObligations) {
                if (ev.remainingPayableMinor <= 0L) continue
                if (!ev.currency.equals(input.currency, ignoreCase = true)) continue
                if (input.excludePlannedOnlyEvents && ev.isPlannedOnly) continue
                val due = runCatching { LocalDate.parse(ev.dueDate) }.getOrNull() ?: continue
                if (due.isAfter(today) && !due.isAfter(endDate)) {
                    val pct = if (ev.isPlannedOnly) discretionaryOutflowPct else contractedOutflowPct
                    val scaled = Money.roundHalfUp(ev.remainingPayableMinor * pct, 100L)
                    rawItems.add(
                        CashFlowObligationItem(
                            dateYmd = due.toString(),
                            title = ev.title,
                            kind = if (ev.isPlannedOnly) ForecastObligationKind.PLANNED_EVENT_EXPENSE else ForecastObligationKind.LIFE_EVENT_PAYMENT,
                            amountMinor = scaled,
                            isCredit = false,
                            isUncertain = ev.isPlannedOnly,
                            sourceId = ev.id,
                        )
                    )
                }
            }
        }

        val sortedItems = rawItems.sortedWith(compareBy<CashFlowObligationItem> { it.dateYmd }.thenBy { !it.isCredit }.thenBy { it.title })

        var runningBalance = input.openingLiquidBalanceMinor
        var totalIn = 0L
        var totalOut = 0L
        var lowestBal = runningBalance
        var lowestDate = input.todayYmd
        var firstNegativeDate: String? = if (runningBalance < 0L) input.todayYmd else null

        val timeline = mutableListOf(
            CashFlowTimelinePoint(
                dateYmd = input.todayYmd,
                projectedBalanceMinor = runningBalance,
                inflowCumulativeMinor = 0L,
                outflowCumulativeMinor = 0L,
            )
        )

        val byDate = sortedItems.groupBy { it.dateYmd }
        for ((dateYmd, dayItems) in byDate.toSortedMap()) {
            for (item in dayItems) {
                if (item.isCredit) {
                    runningBalance += item.amountMinor
                    totalIn += item.amountMinor
                } else {
                    runningBalance -= item.amountMinor
                    totalOut += item.amountMinor
                }
            }
            if (runningBalance < lowestBal) {
                lowestBal = runningBalance
                lowestDate = dateYmd
            }
            if (runningBalance < 0L && firstNegativeDate == null) {
                firstNegativeDate = dateYmd
            }
            timeline.add(
                CashFlowTimelinePoint(
                    dateYmd = dateYmd,
                    projectedBalanceMinor = runningBalance,
                    inflowCumulativeMinor = totalIn,
                    outflowCumulativeMinor = totalOut,
                )
            )
        }

        if (timeline.last().dateYmd != endDate.toString()) {
            timeline.add(
                CashFlowTimelinePoint(
                    dateYmd = endDate.toString(),
                    projectedBalanceMinor = runningBalance,
                    inflowCumulativeMinor = totalIn,
                    outflowCumulativeMinor = totalOut,
                )
            )
        }

        val assumptions = when (input.scenario) {
            ForecastScenario.CONSERVATIVE -> listOf(
                "Conservative: projected income scaled to 90%, discretionary/recurring outflows scaled to 110%, contractual EMIs kept at 100%.",
                "Opening balance uses reconciled liquid accounts only; expected future salary is excluded from cash on hand.",
            )
            ForecastScenario.EXPECTED -> listOf(
                "Expected: 100% of scheduled inflows and 100% of persisted bills, EMIs, and event commitments.",
                "Opening balance uses reconciled liquid accounts only; expected future salary is excluded from cash on hand.",
            )
            ForecastScenario.OPTIMISTIC -> listOf(
                "Optimistic: projected income scaled to 105%, flexible/planned expenses scaled to 90%, contractual EMIs kept at 100%.",
                "Opening balance uses reconciled liquid accounts only; expected future salary is excluded from cash on hand.",
            )
        }

        return CashFlowForecastResult(
            scenario = input.scenario,
            horizonDays = horizon,
            currency = input.currency,
            openingBalanceMinor = input.openingLiquidBalanceMinor,
            totalExpectedIncomeMinor = totalIn,
            totalExpectedExpenseMinor = totalOut,
            netCashFlowMinor = totalIn - totalOut,
            closingBalanceMinor = runningBalance,
            lowestBalanceMinor = lowestBal,
            lowestBalanceDateYmd = lowestDate,
            hasNegativeRisk = lowestBal < 0L,
            firstNegativeDateYmd = firstNegativeDate,
            timeline = timeline,
            items = sortedItems,
            assumptions = assumptions,
            disclaimer = DISCLAIMER,
        )
    }
}
