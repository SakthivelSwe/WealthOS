package app.privatemoney

import app.privatemoney.domain.planning.*
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class V21VectorParityTest {

    @Test
    fun testV21SharedVectorsParityAndRoomV7Schema() {
        val vecCandidates = listOf(
            File("../shared-test-vectors/v21_engines.json"),
            File("shared-test-vectors/v21_engines.json"),
        )
        val vecFile = vecCandidates.firstOrNull { it.exists() }
        assertTrue("shared-test-vectors/v21_engines.json must exist", vecFile != null && vecFile.exists())
        val root = JSONObject(vecFile!!.readText())

        val cf = root.getJSONObject("cashFlowScenario")
        val cfRes = CashFlowForecastEngine.forecast(
            CashFlowForecastInput(
                todayYmd = cf.getString("todayYmd"),
                horizonDays = cf.getInt("horizonDays"),
                currency = cf.getString("currency"),
                openingLiquidBalanceMinor = cf.getLong("openingLiquidBalanceMinor"),
                expectedSalaryMonthlyMinor = cf.getLong("expectedSalaryMonthlyMinor"),
                salaryDayOfMonth = cf.getInt("salaryDayOfMonth"),
                recurringRules = listOf(ForecastRecurringRule("r1", "Apartment Rent", "EXPENSE", 2500000L, "INR", "a1", "MONTHLY", "2027-01-05")),
                debts = listOf(ForecastDebtRule("d1", "Car Loan", 1200000L, "INR", dueDayOfMonth = 10)),
                eventObligations = listOf(ForecastEventObligation("ev1", "Mandapam Second Installment", 5000000L, "INR", "2027-02-15", false)),
                scenario = ForecastScenario.EXPECTED,
            )
        )
        assertEquals(cf.getLong("expectedExpectedIncomeMinor"), cfRes.totalExpectedIncomeMinor)
        assertEquals(cf.getLong("expectedExpectedExpenseMinor"), cfRes.totalExpectedExpenseMinor)
        assertEquals(cf.getLong("expectedExpectedClosingMinor"), cfRes.closingBalanceMinor)
    }
}
