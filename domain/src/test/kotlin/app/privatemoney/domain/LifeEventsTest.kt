package app.privatemoney.domain

import app.privatemoney.domain.model.Money
import app.privatemoney.domain.planning.*
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class LifeEventsTest {

    @Test
    fun testPhotographyVendorExample() {
        val vendor = EventVendorRecord(
            id = "v_photo",
            name = "Studio Lens",
            categoryId = "lec_photo_photography",
            quotedMinor = 8000000L, // ₹80,000
            agreedMinor = 7000000L, // ₹70,000
        )
        val expense = EventExpenseRecord(
            id = "exp_photo",
            categoryId = "lec_photo_photography",
            vendorId = "v_photo",
            title = "Wedding Photography Package",
            estimatedMinor = 8000000L,
            agreedMinor = 7000000L,
            status = EventExpenseStatus.ADVANCE_PAID,
        )
        val payments = listOf(
            EventPaymentRecord("p1", "exp_photo", EventPaymentKind.ADVANCE, 2000000L, "2026-12-22"),
        )
        val vs = LifeEventsEngine.computeVendorSummary(vendor, listOf(expense), payments)
        assertEquals(8000000L, vs.quotedMinor)
        assertEquals(7000000L, vs.effectiveAgreedMinor)
        assertEquals(1000000L, vs.quotationSavingsMinor)
        assertEquals(2000000L, vs.advancePaidMinor)
        assertEquals(2000000L, vs.totalPaidMinor)
        assertEquals(5000000L, vs.remainingOutstandingMinor)
    }

    @Test
    fun testPartialFullOverpaymentRefundAndCancelledExpense() {
        val expense = EventExpenseRecord(
            id = "exp_hall",
            categoryId = "lec_venue_hall",
            title = "Marriage Hall",
            estimatedMinor = 15000000L,
            agreedMinor = 15000000L,
            status = EventExpenseStatus.QUOTED,
        )
        val p1 = EventPaymentRecord("p1", "exp_hall", EventPaymentKind.ADVANCE, 2500000L, "2026-12-22")
        val afterAdv = LifeEventsEngine.computeExpenseSummary(expense, listOf(p1))
        assertEquals(EventExpenseStatus.ADVANCE_PAID, afterAdv.derivedStatus)
        assertEquals(2500000L, afterAdv.netPaidMinor)
        assertEquals(12500000L, afterAdv.remainingPayableMinor)

        // Overpayment attempt must fail
        val overpay = LifeEventsEngine.validateExpensePayment(expense, listOf(p1), EventPaymentKind.FINAL, 12500001L)
        assertFalse(overpay.valid)

        // Over-refund attempt must fail
        val overRefund = LifeEventsEngine.validateExpensePayment(expense, listOf(p1), EventPaymentKind.REFUND, 2500001L)
        assertFalse(overRefund.valid)

        // Partial installment
        val p2 = EventPaymentRecord("p2", "exp_hall", EventPaymentKind.INSTALLMENT, 5000000L, "2027-01-15")
        val afterPartial = LifeEventsEngine.computeExpenseSummary(expense, listOf(p1, p2))
        assertEquals(EventExpenseStatus.PARTIALLY_PAID, afterPartial.derivedStatus)
        assertEquals(7500000L, afterPartial.netPaidMinor)
        assertEquals(7500000L, afterPartial.remainingPayableMinor)

        // Full payment
        val p3 = EventPaymentRecord("p3", "exp_hall", EventPaymentKind.FINAL, 7500000L, "2027-02-01")
        val afterFull = LifeEventsEngine.computeExpenseSummary(expense, listOf(p1, p2, p3))
        assertEquals(EventExpenseStatus.FULLY_PAID, afterFull.derivedStatus)
        assertEquals(0L, afterFull.remainingPayableMinor)

        // Full refund flips to REFUNDED
        val r1 = EventPaymentRecord("r1", "exp_hall", EventPaymentKind.REFUND, 15000000L, "2027-02-05")
        val afterRefund = LifeEventsEngine.computeExpenseSummary(expense, listOf(p1, p2, p3, r1))
        assertEquals(EventExpenseStatus.REFUNDED, afterRefund.derivedStatus)
        assertEquals(0L, afterRefund.netPaidMinor)
        assertEquals(0L, afterRefund.remainingPayableMinor)

        // Cancelled expense blocks new payments and zeroes commitment
        val cancelled = expense.copy(status = EventExpenseStatus.CANCELLED)
        val cancelledSummary = LifeEventsEngine.computeExpenseSummary(cancelled, emptyList())
        assertEquals(0L, cancelledSummary.effectiveCommitmentMinor)
        assertEquals(0L, cancelledSummary.remainingPayableMinor)
        assertFalse(LifeEventsEngine.validateExpensePayment(cancelled, emptyList(), EventPaymentKind.ADVANCE, 1000L).valid)
    }

    @Test
    fun testDashboardGapContributionsAndDateEdgeCases() {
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
            estimatedBudgetMinor = 100000000L,
            personalSavingsMinor = 20000000L,
            targetDateYmd = "2027-06-22",
            todayYmd = "2026-12-22",
            categoryBudgets = listOf(EventCategoryBudgetRecord("lec_venue_hall", 20000000L)),
            expenses = expenses,
            payments = payments,
            contributions = contributions,
            savingsAllocations = savings,
        )

        assertEquals(182L, dash.countdown.daysRemaining)
        assertEquals(6, dash.countdown.remainingSavingMonths)
        assertEquals(2500000L, dash.totalPaidMinor)
        assertEquals(15000000L, dash.totalCommittedMinor)
        assertEquals(10000000L, dash.plannedOnlyMinor)
        assertEquals(12500000L, dash.outstandingVendorPayablesMinor)
        assertEquals(10000000L, dash.receivedContributionsMinor)
        assertEquals(15000000L, dash.expectedPendingContributionsMinor)
        assertEquals(25000000L, dash.availableSavingsMinor)
        assertEquals(35000000L, dash.confirmedFundingTotalMinor)
        assertEquals(65000000L, dash.remainingFundingGapMinor)
        assertEquals(10833334L, dash.requiredMonthlySavingsMinor)

        // Zero budget
        val zeroDash = LifeEventsEngine.computeMarriageDashboard(
            estimatedBudgetMinor = 0L,
            personalSavingsMinor = 0L,
            targetDateYmd = "2027-06-22",
            todayYmd = "2026-12-22",
            categoryBudgets = emptyList(),
            expenses = emptyList(),
            payments = emptyList(),
            contributions = emptyList(),
            savingsAllocations = emptyList(),
        )
        assertEquals(0L, zeroDash.remainingFundingGapMinor)
        assertEquals(0L, zeroDash.requiredMonthlySavingsMinor)

        // Past wedding date -> 0 remaining months, full gap required immediately
        val pastDash = LifeEventsEngine.computeMarriageDashboard(
            estimatedBudgetMinor = 50000000L,
            personalSavingsMinor = 10000000L,
            targetDateYmd = "2026-12-01",
            todayYmd = "2026-12-22",
            categoryBudgets = emptyList(),
            expenses = emptyList(),
            payments = emptyList(),
            contributions = emptyList(),
            savingsAllocations = emptyList(),
        )
        assertTrue(pastDash.countdown.isPastDue)
        assertEquals(0, pastDash.countdown.remainingSavingMonths)
        assertEquals(40000000L, pastDash.remainingFundingGapMinor)
        assertEquals(40000000L, pastDash.requiredMonthlySavingsMinor)

        // Negative gap (surplus) + large multi-crore budget
        val largeDash = LifeEventsEngine.computeMarriageDashboard(
            estimatedBudgetMinor = 5000000000L, // ₹5 crore
            personalSavingsMinor = 6000000000L, // ₹6 crore
            targetDateYmd = "2027-12-22",
            todayYmd = "2026-12-22",
            categoryBudgets = emptyList(),
            expenses = emptyList(),
            payments = emptyList(),
            contributions = emptyList(),
            savingsAllocations = emptyList(),
        )
        assertEquals(0L, largeDash.remainingFundingGapMinor)
        assertEquals(1000000000L, largeDash.fundingSurplusMinor)
    }

    @Test
    fun testPercentBpsParsingZeroFloat() {
        assertEquals(1150, Money.parsePercentBps("11.5"))
        assertEquals(1800, Money.parsePercentBps("18%"))
        assertEquals(5, Money.parsePercentBps("0.05"))
    }
}
