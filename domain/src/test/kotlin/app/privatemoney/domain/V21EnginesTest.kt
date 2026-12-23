package app.privatemoney.domain

import app.privatemoney.domain.imports.*
import app.privatemoney.domain.ledger.TransactionType
import app.privatemoney.domain.model.Currency
import app.privatemoney.domain.model.Money
import app.privatemoney.domain.planning.*
import java.time.LocalDate
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class V21EnginesTest {

    @Test
    fun cashFlowForecast_matchesExpectedConservativeOptimisticAndFiltersUncertain() {
        val recur = listOf(
            ForecastRecurringRule("r1", "Apartment Rent", "EXPENSE", 2500000L, "INR", "a1", "MONTHLY", "2027-01-05")
        )
        val debts = listOf(
            ForecastDebtRule("d1", "Car Loan", 1200000L, "INR", dueDayOfMonth = 10)
        )
        val events = listOf(
            ForecastEventObligation("ev1", "Mandapam Second Installment", 5000000L, "INR", "2027-02-15", isPlannedOnly = false)
        )

        val expected = CashFlowForecastEngine.forecast(
            CashFlowForecastInput(
                todayYmd = "2026-12-23",
                horizonDays = 90,
                currency = "INR",
                openingLiquidBalanceMinor = 5000000L,
                expectedSalaryMonthlyMinor = 8000000L,
                salaryDayOfMonth = 1,
                recurringRules = recur,
                debts = debts,
                eventObligations = events,
                scenario = ForecastScenario.EXPECTED,
            )
        )
        assertEquals(5000000L, expected.openingBalanceMinor)
        assertEquals(24000000L, expected.totalExpectedIncomeMinor)
        assertEquals(16100000L, expected.totalExpectedExpenseMinor)
        assertEquals(12900000L, expected.closingBalanceMinor)

        val conservative = CashFlowForecastEngine.forecast(
            CashFlowForecastInput(
                todayYmd = "2026-12-23",
                horizonDays = 90,
                currency = "INR",
                openingLiquidBalanceMinor = 5000000L,
                expectedSalaryMonthlyMinor = 8000000L,
                salaryDayOfMonth = 1,
                recurringRules = recur,
                debts = debts,
                eventObligations = events,
                scenario = ForecastScenario.CONSERVATIVE,
            )
        )
        assertEquals(21600000L, conservative.totalExpectedIncomeMinor)
        assertEquals(16850000L, conservative.totalExpectedExpenseMinor)
        assertEquals(9750000L, conservative.closingBalanceMinor)

        val optimistic = CashFlowForecastEngine.forecast(
            CashFlowForecastInput(
                todayYmd = "2026-12-23",
                horizonDays = 90,
                currency = "INR",
                openingLiquidBalanceMinor = 5000000L,
                expectedSalaryMonthlyMinor = 8000000L,
                salaryDayOfMonth = 1,
                recurringRules = recur,
                debts = debts,
                eventObligations = events,
                scenario = ForecastScenario.OPTIMISTIC,
            )
        )
        assertEquals(25200000L, optimistic.totalExpectedIncomeMinor)
        assertEquals(15350000L, optimistic.totalExpectedExpenseMinor)

        val certainOnly = CashFlowForecastEngine.forecast(
            CashFlowForecastInput(
                todayYmd = "2026-12-23",
                horizonDays = 60,
                currency = "INR",
                openingLiquidBalanceMinor = 5000000L,
                expectedSalaryMonthlyMinor = 8000000L,
                salaryIsUncertain = true,
                eventObligations = listOf(
                    ForecastEventObligation("ev_plan", "Tentative Decor", 1000000L, "INR", "2027-01-20", isPlannedOnly = true)
                ),
                excludeUncertainForecasts = true,
                excludePlannedOnlyEvents = true,
            )
        )
        assertEquals(0L, certainOnly.totalExpectedIncomeMinor)
        assertEquals(0L, certainOnly.totalExpectedExpenseMinor)
        assertEquals(5000000L, certainOnly.openingBalanceMinor)
    }

    @Test
    fun bankReconciliation_detectsRrnMatchExactDateSuggestedDuplicateAndUnmatched() {
        val rows = listOf(
            ParsedStatementRow("r1", LocalDate.of(2026, 12, 1), "UPI/Zomato/123456789012", "Zomato", 45000L, TransactionType.EXPENSE, "123456789012", "", balanceMinor = 955000L),
            ParsedStatementRow("r2", LocalDate.of(2026, 12, 1), "UPI/Zomato/123456789012", "Zomato", 45000L, TransactionType.EXPENSE, "123456789012", "", balanceMinor = 910000L),
            ParsedStatementRow("r3", LocalDate.of(2026, 12, 4), "IMPS Swiggy Order", "Swiggy", 120000L, TransactionType.EXPENSE, null, "", balanceMinor = 790000L),
            ParsedStatementRow("r4", LocalDate.of(2026, 12, 6), "Rent Transfer", "Landlord", 2500000L, TransactionType.EXPENSE, null, "", balanceMinor = -1710000L),
        )
        val parseRes = StatementParseResult(
            rows = rows,
            totalFound = 4,
            invalidRows = 0,
            detectedDelimiter = ',',
            headers = listOf("Date", "Description", "Debit", "Balance"),
            openingBalanceMinor = 1000000L,
            closingBalanceMinor = -1710000L,
        )
        val ledger = listOf(
            ReconLedgerTxn("t1", "a1", "2026-12-01", 45000L, TransactionType.EXPENSE, "Zomato", reference = "123456789012"),
            ReconLedgerTxn("t2", "a1", "2026-12-02", 120000L, TransactionType.EXPENSE, "Swiggy Dinner", reference = null),
            ReconLedgerTxn("t_del", "a1", "2026-12-06", 2500000L, TransactionType.EXPENSE, "Landlord", deletedAt = 999L),
        )

        val recon = BankReconciliationEngine.reconcile("a1", 1000000L, ledger, parseRes)
        assertEquals(1, recon.matchedCount)
        assertEquals(1, recon.duplicateCount)
        assertEquals(1, recon.suggestedCount)
        assertEquals(1, recon.unmatchedCount)
        assertEquals(ReconSessionStatus.PARTIALLY_RECONCILED, recon.status)
    }

    @Test
    fun subscriptionsEngine_matchesNormalizedCostAndPaidSeparation() {
        assertEquals(10000L, SubscriptionsEngine.computeNormalizedCost(120000L, "YEARLY").monthlyEquivalentMinor)
        assertEquals(10000L, SubscriptionsEngine.computeNormalizedCost(30000L, "QUARTERLY").monthlyEquivalentMinor)
        assertEquals(43333L, SubscriptionsEngine.computeNormalizedCost(10000L, "WEEKLY").monthlyEquivalentMinor)

        val overview = SubscriptionsEngine.summarizeBills(
            bills = listOf(
                RecurringBillRecord("rec1", "Internet Fiber", "EXPENSE", 99900L, "INR", "MONTHLY", "2026-12-23"),
                RecurringBillRecord("rec2", "Cloud Backup", "EXPENSE", 120000L, "INR", "YEARLY", "2026-12-28"),
                RecurringBillRecord("rec3", "Old Gym", "EXPENSE", 200000L, "INR", "MONTHLY", "2026-12-30", archived = true),
            ),
            paidOccurrenceKeysOrIds = setOf(RecurrenceEngine.occurrenceKey("rec1", LocalDate.of(2026, 12, 23))),
            todayYmd = "2026-12-23",
            currency = "INR",
        )
        assertEquals(99900L, overview.paidThisMonthMinor)
        assertEquals(120000L, overview.upcomingThisMonthMinor)
        assertEquals(109900L, overview.totalMonthlyNormalizedExpenseMinor)
    }

    @Test
    fun netWorthEngine_segregatesCurrenciesAndAvoidsDoubleCounting() {
        val accounts = listOf(
            NetWorthAccountInput("a_bank", "HDFC Bank", "BANK", "INR", 15000000L),
            NetWorthAccountInput("a_cc", "Axis Card", "CREDIT_CARD", "INR", -2000000L),
            NetWorthAccountInput("a_loan", "Car Loan", "LOAN", "INR", -10000000L),
            NetWorthAccountInput("a_jpy", "Tokyo Wallet", "CASH", "JPY", 50000L),
            NetWorthAccountInput("a_kwd", "Kuwait Bank", "BANK", "KWD", 1250500L),
        )
        val debts = listOf(
            NetWorthDebtInput("d_dup", "Car Loan", "INR", 10000000L, linkedAccountId = "a_loan"),
            NetWorthDebtInput("d_edu", "Education Loan", "INR", 5000000L, linkedAccountId = null),
        )
        val vals = listOf(
            NetWorthValuationInput("v_mf", null, "Index Mutual Fund", "INVESTMENT", 8000000L, "INR", "2026-12-22"),
        )

        val list = NetWorthEngine.computeByCurrency(accounts, debts, vals)
        val inr = list.first { it.currency == "INR" }
        val jpy = list.first { it.currency == "JPY" }
        val kwd = list.first { it.currency == "KWD" }

        assertEquals(23000000L, inr.totalAssetsMinor)
        assertEquals(17000000L, inr.totalLiabilitiesMinor)
        assertEquals(6000000L, inr.netWorthMinor)
        assertEquals(50000L, jpy.netWorthMinor)
        assertEquals(1250500L, kwd.netWorthMinor)

        assertEquals(8500000L, NetWorthEngine.convertWithExplicitRate(100000L, 2, 2, 850000L))
        assertEquals(27500L, NetWorthEngine.convertWithExplicitRate(1000L, 3, 2, 2750000L))
    }

    @Test
    fun phase1CurrencyFixes_supportInrJpyKwdAndBaselineLabelAndStatementSigns() {
        assertEquals(3, Currency.KWD.minorUnit)
        assertEquals(0, Currency.JPY.minorUnit)
        assertEquals(12345L, StatementParser.parseAmountMinor("KD 12.345", minorUnit = 3))
        assertEquals(-50000L, StatementParser.parseAmountMinor("(50,000)", minorUnit = 0))
        assertEquals(150000L, StatementParser.parseAmountMinor("Rs. 1,500.00", minorUnit = 2))

        val jpyBaseline = BaselineEngine.determineBaseline(
            lowestRecentSalaryPaise = 300000L,
            currency = Currency.JPY,
        )
        assertTrue(jpyBaseline.label.contains("¥300000"))

        val kwdBaseline = BaselineEngine.determineBaseline(
            lowestRecentSalaryPaise = 1000000L,
            currency = Currency.KWD,
        )
        assertTrue(kwdBaseline.label.contains("KWD 1000"))

        assertEquals(50000L, Money(50000L, Currency.JPY).amountMinor)
    }
}
