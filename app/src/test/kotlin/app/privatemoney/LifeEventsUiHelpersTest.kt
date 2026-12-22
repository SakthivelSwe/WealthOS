package app.privatemoney.ui.lifeevents

import app.privatemoney.data.local.*
import app.privatemoney.domain.model.Currency
import app.privatemoney.domain.planning.*
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LifeEventsUiHelpersTest {

    @Test
    fun minorToInputString_respectsCurrencyExponentWithoutFloatErrors() {
        assertEquals("", minorToInputString(0L, Currency.INR))
        assertEquals("1000000", minorToInputString(100000000L, Currency.INR))
        assertEquals("1234.5", minorToInputString(123450L, Currency.INR))
        assertEquals("1234.05", minorToInputString(123405L, Currency.INR))
        assertEquals("50000", minorToInputString(50000L, Currency.JPY))
        assertEquals("12.345", minorToInputString(12345L, Currency("KWD", 3)))
        assertEquals("-250.5", minorToInputString(-25050L, Currency.INR))
        assertEquals("999999999999", minorToInputString(99999999999900L, Currency.INR))
    }

    @Test
    fun vendorSummary_matchesQuotationSavingsAndAdvanceExample() {
        val vendor = EventVendorRecord(
            id = "v1",
            name = "Studio Lens",
            categoryId = "lec_photo",
            quotedMinor = 8000000L,
            agreedMinor = 7000000L,
        )
        val expense = EventExpenseRecord(
            id = "e1",
            categoryId = "lec_photo",
            vendorId = "v1",
            title = "Photography",
            estimatedMinor = 8000000L,
            agreedMinor = 7000000L,
            status = EventExpenseStatus.ADVANCE_PAID,
        )
        val payment = EventPaymentRecord(
            id = "p1",
            expenseId = "e1",
            paymentKind = EventPaymentKind.ADVANCE,
            amountMinor = 2000000L,
            paymentDate = "2026-12-22",
        )

        val summary = LifeEventsEngine.computeVendorSummary(vendor, listOf(expense), listOf(payment))
        assertEquals(8000000L, summary.quotedMinor)
        assertEquals(7000000L, summary.effectiveAgreedMinor)
        assertEquals(1000000L, summary.quotationSavingsMinor)
        assertEquals(2000000L, summary.totalPaidMinor)
        assertEquals(5000000L, summary.remainingOutstandingMinor)
    }

    @Test
    fun expensePaymentValidation_blocksOverpaymentAndOverRefund() {
        val exp = EventExpenseRecord(
            id = "e1",
            categoryId = "lec_venue_hall",
            vendorId = null,
            title = "Hall Booking",
            estimatedMinor = 10000000L,
            agreedMinor = 10000000L,
            status = EventExpenseStatus.ADVANCE_PAID,
        )
        val existing = listOf(
            EventPaymentRecord("p1", "e1", EventPaymentKind.ADVANCE, 3000000L, "2026-12-22"),
        )

        val validPay = LifeEventsEngine.validateExpensePayment(exp, existing, EventPaymentKind.INSTALLMENT, 7000000L)
        assertTrue(validPay.valid)

        val overPay = LifeEventsEngine.validateExpensePayment(exp, existing, EventPaymentKind.INSTALLMENT, 7000001L)
        assertFalse(overPay.valid)

        val validRefund = LifeEventsEngine.validateExpensePayment(exp, existing, EventPaymentKind.REFUND, 1000000L)
        assertTrue(validRefund.valid)

        val overRefund = LifeEventsEngine.validateExpensePayment(exp, existing, EventPaymentKind.REFUND, 3000001L)
        assertFalse(overRefund.valid)
    }

    @Test
    fun loanComparison_identifiesCheapestAndLowestEmiWithDisclaimer() {
        val offerA = LoanOfferInput(
            id = "a",
            lenderLabel = "Offer A",
            principalMinor = 20000000L,
            annualRateBps = 1100,
            tenureMonths = 24,
            processingFeeMinor = 200000L,
            gstOnFeeBps = 1800,
            additionalChargesMinor = 0L,
            repaymentMethod = LoanRepaymentMethod.REDUCING_BALANCE,
            firstPaymentDate = "2027-01-01",
        )
        val offerB = LoanOfferInput(
            id = "b",
            lenderLabel = "Offer B",
            principalMinor = 20000000L,
            annualRateBps = 1300,
            tenureMonths = 36,
            processingFeeMinor = 200000L,
            gstOnFeeBps = 1800,
            additionalChargesMinor = 0L,
            repaymentMethod = LoanRepaymentMethod.REDUCING_BALANCE,
            firstPaymentDate = "2027-01-01",
        )
        val cmp = EmiSimulatorEngine.compareLoanOffers(
            listOf(offerA, offerB),
            LoanBudgetContext(10000000L, 0L, 4000000L, 1500000L),
        )
        assertEquals("Illustrative calculation only. Actual lender terms may differ.", cmp.disclaimer)
        assertEquals("a", cmp.cheapestOfferId)
        assertEquals("b", cmp.lowestEmiOfferId)
        assertEquals(24, cmp.items.first { it.offer.id == "a" }.offer.schedule.size)
        assertEquals(0L, cmp.items.first { it.offer.id == "a" }.offer.schedule.last().closingBalanceMinor)
    }

    @Test
    fun savingsGap_handlesZeroBudgetPastDateAndSurplus() {
        val zeroBudget = LifeEventsEngine.computeMarriageDashboard(
            estimatedBudgetMinor = 0L,
            personalSavingsMinor = 0L,
            targetDateYmd = "2027-06-01",
            todayYmd = "2026-12-22",
            categoryBudgets = emptyList(),
            expenses = emptyList(),
            payments = emptyList(),
            contributions = emptyList(),
            savingsAllocations = emptyList(),
        )
        assertEquals(0L, zeroBudget.remainingFundingGapMinor)
        assertEquals(0L, zeroBudget.requiredMonthlySavingsMinor)

        val pastDate = LifeEventsEngine.computeMarriageDashboard(
            estimatedBudgetMinor = 50000000L,
            personalSavingsMinor = 20000000L,
            targetDateYmd = "2026-10-01",
            todayYmd = "2026-12-22",
            categoryBudgets = emptyList(),
            expenses = emptyList(),
            payments = emptyList(),
            contributions = emptyList(),
            savingsAllocations = emptyList(),
        )
        assertTrue(pastDate.countdown.isPastDue)
        assertEquals(0, pastDate.countdown.remainingSavingMonths)
        assertEquals(30000000L, pastDate.remainingFundingGapMinor)
        assertEquals(30000000L, pastDate.requiredMonthlySavingsMinor)

        val surplus = LifeEventsEngine.computeMarriageDashboard(
            estimatedBudgetMinor = 50000000L,
            personalSavingsMinor = 60000000L,
            targetDateYmd = "2027-12-01",
            todayYmd = "2026-12-22",
            categoryBudgets = emptyList(),
            expenses = emptyList(),
            payments = emptyList(),
            contributions = emptyList(),
            savingsAllocations = emptyList(),
        )
        assertEquals(0L, surplus.remainingFundingGapMinor)
        assertEquals(10000000L, surplus.fundingSurplusMinor)
    }
}
