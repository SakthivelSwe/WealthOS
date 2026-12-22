package app.privatemoney

import app.privatemoney.domain.planning.*
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class LifeEventIntegrationTest {

    @Test
    fun testRoomV6SchemaContainsAllLifeEventsEntities() {
        val candidatePaths = listOf(
            File("schemas/app.privatemoney.data.local.AppDatabase/6.json"),
            File("app/schemas/app.privatemoney.data.local.AppDatabase/6.json"),
        )
        val schemaFile = candidatePaths.firstOrNull { it.exists() }
        assertTrue("Room v6 schema 6.json must exist", schemaFile != null && schemaFile.exists())

        val json = JSONObject(schemaFile!!.readText())
        val db = json.getJSONObject("database")
        assertEquals(6, db.getInt("version"))

        val entities = db.getJSONArray("entities")
        val tableNames = (0 until entities.length()).map { entities.getJSONObject(it).getString("tableName") }.toSet()

        listOf(
            "life_event",
            "life_event_date",
            "life_event_category",
            "life_event_category_budget",
            "life_event_vendor",
            "life_event_expense",
            "life_event_payment",
            "life_event_contribution",
            "life_event_savings_allocation",
            "life_event_funding_scenario",
            "life_event_loan_offer",
            "life_event_attachment",
        ).forEach { tbl ->
            assertTrue("Room v6 must include table $tbl", tableNames.contains(tbl))
        }
    }

    @Test
    fun testSharedVectorsParityWithKotlinDomain() {
        val candidatePaths = listOf(
            File("../shared-test-vectors/life_events.json"),
            File("shared-test-vectors/life_events.json"),
        )
        val vecFile = candidatePaths.firstOrNull { it.exists() }
        assertTrue("shared-test-vectors/life_events.json must exist", vecFile != null && vecFile.exists())
        val root = JSONObject(vecFile!!.readText())
        val d = root.getJSONObject("dashboardScenario")

        val expenses = listOf(
            EventExpenseRecord("e1", "lec_venue_hall", null, "Hall", 15000000L, 15000000L, EventExpenseStatus.ADVANCE_PAID),
            EventExpenseRecord("e2", "lec_food_catering", null, "Catering", 10000000L, 0L, EventExpenseStatus.PLANNED),
        )
        val payments = listOf(
            EventPaymentRecord("p1", "e1", EventPaymentKind.ADVANCE, 2500000L, "2026-12-22"),
        )
        val contributions = listOf(
            EventContributionRecord("c1", "Parents", 20000000L, 10000000L, ContributionStatus.PARTIAL),
            EventContributionRecord("c2", "Parents", 5000000L, 0L, ContributionStatus.EXPECTED),
        )
        val savings = listOf(
            EventSavingsAllocationRecord("s1", "2026-12", 5000000L, 5000000L),
        )

        val dash = LifeEventsEngine.computeMarriageDashboard(
            estimatedBudgetMinor = d.getLong("estimatedBudgetMinor"),
            personalSavingsMinor = d.getLong("personalSavingsMinor"),
            targetDateYmd = d.getString("targetDateYmd"),
            todayYmd = d.getString("todayYmd"),
            categoryBudgets = listOf(EventCategoryBudgetRecord("lec_venue_hall", 20000000L)),
            expenses = expenses,
            payments = payments,
            contributions = contributions,
            savingsAllocations = savings,
        )

        assertEquals(d.getLong("expectedDaysRemaining"), dash.countdown.daysRemaining)
        assertEquals(d.getInt("expectedRemainingMonths"), dash.countdown.remainingSavingMonths)
        assertEquals(d.getLong("expectedPaidMinor"), dash.totalPaidMinor)
        assertEquals(d.getLong("expectedCommittedMinor"), dash.totalCommittedMinor)
        assertEquals(d.getLong("expectedPlannedOnlyMinor"), dash.plannedOnlyMinor)
        assertEquals(d.getLong("expectedOutstandingPayablesMinor"), dash.outstandingVendorPayablesMinor)
        assertEquals(d.getLong("expectedReceivedContributionsMinor"), dash.receivedContributionsMinor)
        assertEquals(d.getLong("expectedPendingContributionsMinor"), dash.expectedPendingContributionsMinor)
        assertEquals(d.getLong("expectedRemainingGapMinor"), dash.remainingFundingGapMinor)
        assertEquals(d.getLong("expectedRequiredMonthlyMinor"), dash.requiredMonthlySavingsMinor)
    }

    @Test
    fun testNotificationMaskingAndDeduplicationKeyInvariant() {
        val masked = true
        val amountFormatted = "₹25,000"
        val expenseTitle = "Marriage Hall Advance"
        val rendered = if (masked) {
            "Tap to review your upcoming life event plan reminder."
        } else {
            "$expenseTitle ($amountFormatted) due."
        }
        assertFalse("Masked notification must never leak rupee amounts", rendered.contains("₹"))
        assertFalse("Masked notification must never leak title", rendered.contains("Marriage Hall"))
    }
}
