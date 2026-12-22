package app.privatemoney.domain

import app.privatemoney.domain.planning.EmiSimulatorEngine
import app.privatemoney.domain.planning.LoanBudgetContext
import app.privatemoney.domain.planning.LoanOfferInput
import app.privatemoney.domain.planning.LoanRepaymentMethod
import java.math.BigDecimal
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class EmiSimulatorTest {

    @Test
    fun testAppendixA5EmiSimulatorGoldenValues() {
        // ₹5,00,000 at 12% for 36 months
        val principal = 50000000L
        val annualRate = BigDecimal("12.0")
        val months = 36

        val res = EmiSimulatorEngine.calculate(principal, annualRate, months)
        assertEquals(1660715L, res.emiPaise)
        assertEquals(9785763L, res.totalInterestPaise)
        assertEquals(59785763L, res.totalRepaymentPaise)
    }

    @Test
    fun testAppendixA6EmiAffordabilityBoundary() {
        // EMI test: ₹4,600 on ₹32,200 passes the 1/7 rule (4600*7 = 32200 <= 32200); ₹4,601 does not.
        val salary = 3220000L
        val baseline = 1771000L
        val emg = 12397000L

        val passCheck = EmiSimulatorEngine.evaluateAffordability(460000L, salary, baseline, emg)
        assertTrue(passCheck.passesOneSeventhRule)

        val failCheck = EmiSimulatorEngine.evaluateAffordability(460100L, salary, baseline, emg)
        assertFalse(failCheck.passesOneSeventhRule)
    }

    @Test
    fun testZeroPercentAprHasNoNegativeFinalPayment() {
        val principal = 100000L
        val res = EmiSimulatorEngine.calculate(principal, BigDecimal.ZERO, 3)
        assertEquals(0L, res.totalInterestPaise)
        assertEquals(principal, res.totalRepaymentPaise)
        assertEquals(33333L, res.emiPaise)
        assertTrue(res.finalPaymentPaise > 0L, "Final payment on 0% APR must stay positive")
    }

    @Test
    fun testLoanOfferFeesGstScheduleAndComparison() {
        val offerA = LoanOfferInput(
            id = "offer_a",
            lenderLabel = "Offer A (11% / 24m)",
            principalMinor = 20000000L,
            annualRateBps = 1100,
            tenureMonths = 24,
            processingFeeMinor = 200000L,
            gstOnFeeBps = 1800,
            additionalChargesMinor = 50000L,
            firstPaymentDate = "2027-01-05",
        )
        val offerB = LoanOfferInput(
            id = "offer_b",
            lenderLabel = "Offer B (13% / 36m)",
            principalMinor = 20000000L,
            annualRateBps = 1300,
            tenureMonths = 36,
            processingFeeMinor = 300000L,
            gstOnFeeBps = 1800,
            additionalChargesMinor = 0L,
            firstPaymentDate = "2027-01-05",
        )
        val zeroOffer = LoanOfferInput(
            id = "offer_zero",
            lenderLabel = "Zero Interest",
            principalMinor = 10000000L,
            annualRateBps = 0,
            tenureMonths = 12,
            repaymentMethod = LoanRepaymentMethod.ZERO_INTEREST,
            firstPaymentDate = "2027-01-05",
        )

        val simA = EmiSimulatorEngine.calculateLoanOffer(offerA)
        assertEquals(36000L, simA.gstOnProcessingFeeMinor)
        assertEquals(286000L, simA.upfrontFeesMinor)
        assertEquals(24, simA.schedule.size)
        assertEquals(0L, simA.schedule.last().closingBalanceMinor)
        assertEquals(offerA.principalMinor, simA.schedule.sumOf { it.principalMinor })

        val simZero = EmiSimulatorEngine.calculateLoanOffer(zeroOffer)
        assertEquals(0L, simZero.totalInterestMinor)
        assertEquals(10000000L, simZero.totalRepaymentMinor)
        assertEquals(0L, simZero.schedule.last().closingBalanceMinor)

        val cmp = EmiSimulatorEngine.compareLoanOffers(
            listOf(offerA, offerB),
            LoanBudgetContext(
                monthlyIncomeMinor = 10000000L,
                existingEmisMinor = 1000000L,
                regularMonthlyExpensesMinor = 4500000L,
                declaredRepaymentBudgetMinor = 1000000L,
            ),
        )
        assertEquals("offer_a", cmp.cheapestOfferId)
        assertEquals("offer_b", cmp.lowestEmiOfferId)
        assertEquals(EmiSimulatorEngine.DISCLAIMER, cmp.disclaimer)
        assertFalse(cmp.items.first { it.offer.id == "offer_b" }.fitsDeclaredBudget == false) // 673879 <= 1000000
    }
}
