package app.privatemoney.domain.planning

import app.privatemoney.domain.model.Money
import java.math.BigDecimal
import java.math.BigInteger
import java.math.MathContext
import java.math.RoundingMode
import java.time.LocalDate

enum class LoanRepaymentMethod {
    REDUCING_BALANCE,
    ZERO_INTEREST,
}

data class EmiSimulationResult(
    val principalPaise: Long,
    val annualPercent: BigDecimal,
    val tenureMonths: Int,
    val emiPaise: Long,
    val totalInterestPaise: Long,
    val totalRepaymentPaise: Long,
    val finalPaymentPaise: Long,
)

data class EmiAffordabilityCheck(
    val emiPaise: Long,
    val salaryPaise: Long,
    val baselinePaise: Long,
    val liquidEmergencyPaise: Long,
    val passesOneSeventhRule: Boolean, // emi * 7 <= salary
    val passesThirtyPercentCap: Boolean, // emi * 100 <= salary * 30
    val emiToIncomePctOneDecimal: String,
    val jobLossRunwayMonths: Int,
)

data class LoanOfferInput(
    val id: String,
    val lenderLabel: String,
    val principalMinor: Long,
    val annualRateBps: Int,
    val tenureMonths: Int,
    val processingFeeMinor: Long = 0L,
    val gstOnFeeBps: Int = 0,
    val additionalChargesMinor: Long = 0L,
    val repaymentMethod: LoanRepaymentMethod = LoanRepaymentMethod.REDUCING_BALANCE,
    val firstPaymentDate: String = "2026-01-01",
)

data class LoanInstallmentRow(
    val installmentNumber: Int,
    val dueDate: String,
    val openingBalanceMinor: Long,
    val emiMinor: Long,
    val principalMinor: Long,
    val interestMinor: Long,
    val closingBalanceMinor: Long,
)

data class LoanOfferSimulation(
    val id: String,
    val lenderLabel: String,
    val principalMinor: Long,
    val annualRateBps: Int,
    val tenureMonths: Int,
    val repaymentMethod: LoanRepaymentMethod,
    val monthlyEmiMinor: Long,
    val finalPaymentMinor: Long,
    val totalPrincipalRepaidMinor: Long,
    val totalInterestMinor: Long,
    val totalRepaymentMinor: Long,
    val processingFeeMinor: Long,
    val gstOnProcessingFeeMinor: Long,
    val additionalChargesMinor: Long,
    val upfrontFeesMinor: Long,
    val totalBorrowingCostMinor: Long,
    val effectiveTotalOutflowMinor: Long,
    val firstPaymentDate: String,
    val schedule: List<LoanInstallmentRow>,
)

data class LoanBudgetContext(
    val monthlyIncomeMinor: Long,
    val existingEmisMinor: Long,
    val regularMonthlyExpensesMinor: Long,
    val declaredRepaymentBudgetMinor: Long,
)

data class LoanOfferComparisonItem(
    val offer: LoanOfferSimulation,
    val fitsDeclaredBudget: Boolean,
    val fitsDisposableIncome: Boolean,
    val postEmiDisposableMinor: Long,
    val totalObligationRatioPctOneDecimal: String,
    val extraCostVsCheapestMinor: Long,
)

data class LoanComparisonResult(
    val disclaimer: String,
    val cheapestOfferId: String?,
    val lowestEmiOfferId: String?,
    val items: List<LoanOfferComparisonItem>,
)

object EmiSimulatorEngine {

    const val DISCLAIMER = "Illustrative calculation only. Actual lender terms may differ."
    private val MC = MathContext.DECIMAL128
    private val SCALE = BigInteger("100000000000000") // 10^14 exact scaled parity with Web

    /**
     * Calculates reducing-balance EMI and amortisation conforming to WEALTHOS_FINAL_SPEC.md §5.10.
     * The last payment absorbs rounding.
     */
    fun calculate(
        principalPaise: Long,
        annualPercent: BigDecimal,
        tenureMonths: Int
    ): EmiSimulationResult {
        require(principalPaise > 0L) { "Principal must be positive" }
        require(tenureMonths > 0) { "Tenure must be positive" }
        require(annualPercent.signum() >= 0) { "Annual interest rate must be non-negative" }

        val p = BigDecimal(principalPaise)

        if (annualPercent.signum() == 0) {
            val emi = Money.roundHalfUp(principalPaise, tenureMonths.toLong())
            val finalPayment = maxOf(0L, principalPaise - (emi * (tenureMonths - 1)))
            val totalRepayment = (emi * (tenureMonths - 1)) + finalPayment
            return EmiSimulationResult(
                principalPaise = principalPaise,
                annualPercent = annualPercent,
                tenureMonths = tenureMonths,
                emiPaise = emi,
                totalInterestPaise = 0L,
                totalRepaymentPaise = totalRepayment,
                finalPaymentPaise = finalPayment
            )
        }

        // r = annualPercent / 1200
        val r = annualPercent.divide(BigDecimal(1200), MC)
        val growth = BigDecimal.ONE.add(r).pow(tenureMonths, MC)
        val emiExact = p.multiply(r, MC).multiply(growth, MC).divide(growth.subtract(BigDecimal.ONE), MC)
        val emi = emiExact.setScale(0, RoundingMode.HALF_UP).longValueExact()

        // Amortisation schedule to determine exact interest and final payment
        var balance = principalPaise
        var totalInterest = 0L
        var finalPayment = emi

        for (m in 1..tenureMonths) {
            val interestExact = BigDecimal(balance).multiply(r, MC)
            val interest = interestExact.setScale(0, RoundingMode.HALF_UP).longValueExact()
            totalInterest += interest

            if (m == tenureMonths) {
                finalPayment = balance + interest
                balance = 0L
            } else {
                val principalPaid = emi - interest
                balance -= principalPaid
            }
        }

        val totalRepayment = principalPaise + totalInterest

        return EmiSimulationResult(
            principalPaise = principalPaise,
            annualPercent = annualPercent,
            tenureMonths = tenureMonths,
            emiPaise = emi,
            totalInterestPaise = totalInterest,
            totalRepaymentPaise = totalRepayment,
            finalPaymentPaise = finalPayment
        )
    }

    private fun addMonthsClamped(ymd: String, monthsToAdd: Int): String {
        val parsed = runCatching { LocalDate.parse(ymd.trim()) }.getOrNull() ?: return ymd
        return parsed.plusMonths(monthsToAdd.toLong()).toString()
    }

    /**
     * Exact parity loan simulation with processing fees, GST, additional charges, and full schedule.
     * Uses identical 10^14 scaled integer arithmetic as TypeScript calculateLoanOffer.
     */
    fun calculateLoanOffer(input: LoanOfferInput): LoanOfferSimulation {
        require(input.principalMinor > 0L) { "Principal must be positive" }
        require(input.tenureMonths > 0) { "Tenure must be positive" }
        require(input.annualRateBps >= 0) { "Annual interest rate bps must be non-negative" }

        val processingFeeMinor = maxOf(0L, input.processingFeeMinor)
        val gstOnFeeBps = maxOf(0, input.gstOnFeeBps)
        val additionalChargesMinor = maxOf(0L, input.additionalChargesMinor)
        val gstOnProcessingFeeMinor = if (processingFeeMinor > 0L && gstOnFeeBps > 0) {
            BigInteger.valueOf(processingFeeMinor)
                .multiply(BigInteger.valueOf(gstOnFeeBps.toLong()))
                .shiftLeft(1)
                .add(BigInteger.valueOf(10000L))
                .divide(BigInteger.valueOf(20000L))
                .longValueExact()
        } else 0L

        val upfrontFeesMinor = Math.addExact(
            Math.addExact(processingFeeMinor, gstOnProcessingFeeMinor),
            additionalChargesMinor,
        )

        val effectiveBps = if (input.repaymentMethod == LoanRepaymentMethod.ZERO_INTEREST) 0 else input.annualRateBps
        val schedule = mutableListOf<LoanInstallmentRow>()

        if (effectiveBps == 0) {
            val emi = Money.roundHalfUp(input.principalMinor, input.tenureMonths.toLong())
            var balance = input.principalMinor
            var totalRepaid = 0L

            for (m in 1..input.tenureMonths) {
                val dueDate = addMonthsClamped(input.firstPaymentDate, m - 1)
                val isLast = m == input.tenureMonths
                val principalPaid = if (isLast) balance else minOf(balance, emi)
                val closing = maxOf(0L, balance - principalPaid)
                schedule.add(
                    LoanInstallmentRow(
                        installmentNumber = m,
                        dueDate = dueDate,
                        openingBalanceMinor = balance,
                        emiMinor = principalPaid,
                        principalMinor = principalPaid,
                        interestMinor = 0L,
                        closingBalanceMinor = closing,
                    )
                )
                totalRepaid += principalPaid
                balance = closing
            }
            val finalPayment = schedule.lastOrNull()?.emiMinor ?: 0L
            return LoanOfferSimulation(
                id = input.id,
                lenderLabel = input.lenderLabel.trim().ifBlank { "Loan Offer" },
                principalMinor = input.principalMinor,
                annualRateBps = 0,
                tenureMonths = input.tenureMonths,
                repaymentMethod = input.repaymentMethod,
                monthlyEmiMinor = emi,
                finalPaymentMinor = finalPayment,
                totalPrincipalRepaidMinor = input.principalMinor,
                totalInterestMinor = 0L,
                totalRepaymentMinor = totalRepaid,
                processingFeeMinor = processingFeeMinor,
                gstOnProcessingFeeMinor = gstOnProcessingFeeMinor,
                additionalChargesMinor = additionalChargesMinor,
                upfrontFeesMinor = upfrontFeesMinor,
                totalBorrowingCostMinor = upfrontFeesMinor,
                effectiveTotalOutflowMinor = Math.addExact(totalRepaid, upfrontFeesMinor),
                firstPaymentDate = input.firstPaymentDate,
                schedule = schedule,
            )
        }

        val rateBps = BigInteger.valueOf(effectiveBps.toLong())
        val rScale = rateBps.multiply(SCALE).divide(BigInteger.valueOf(120000L))
        var growth = SCALE
        val onePlusR = SCALE.add(rScale)
        for (i in 0 until input.tenureMonths) {
            growth = growth.multiply(onePlusR).divide(SCALE)
        }

        val pBig = BigInteger.valueOf(input.principalMinor)
        val num = pBig.multiply(rScale).multiply(growth)
        val den = growth.subtract(SCALE).multiply(SCALE)
        val emi = num.shiftLeft(1).add(den).divide(den.shiftLeft(1)).longValueExact()

        var balance = input.principalMinor
        var totalInterest = 0L
        var finalPayment = emi

        for (m in 1..input.tenureMonths) {
            val dueDate = addMonthsClamped(input.firstPaymentDate, m - 1)
            val interest = BigInteger.valueOf(balance)
                .multiply(rScale)
                .shiftLeft(1)
                .add(SCALE)
                .divide(SCALE.shiftLeft(1))
                .longValueExact()
            totalInterest += interest

            if (m == input.tenureMonths) {
                val principalPaid = balance
                finalPayment = maxOf(0L, balance + interest)
                schedule.add(
                    LoanInstallmentRow(
                        installmentNumber = m,
                        dueDate = dueDate,
                        openingBalanceMinor = balance,
                        emiMinor = finalPayment,
                        principalMinor = principalPaid,
                        interestMinor = interest,
                        closingBalanceMinor = 0L,
                    )
                )
                balance = 0L
            } else {
                val principalPaid = emi - interest
                val closing = balance - principalPaid
                schedule.add(
                    LoanInstallmentRow(
                        installmentNumber = m,
                        dueDate = dueDate,
                        openingBalanceMinor = balance,
                        emiMinor = emi,
                        principalMinor = principalPaid,
                        interestMinor = interest,
                        closingBalanceMinor = closing,
                    )
                )
                balance = closing
            }
        }

        val totalRepayment = Math.addExact(input.principalMinor, totalInterest)
        return LoanOfferSimulation(
            id = input.id,
            lenderLabel = input.lenderLabel.trim().ifBlank { "Loan Offer" },
            principalMinor = input.principalMinor,
            annualRateBps = effectiveBps,
            tenureMonths = input.tenureMonths,
            repaymentMethod = input.repaymentMethod,
            monthlyEmiMinor = emi,
            finalPaymentMinor = finalPayment,
            totalPrincipalRepaidMinor = input.principalMinor,
            totalInterestMinor = totalInterest,
            totalRepaymentMinor = totalRepayment,
            processingFeeMinor = processingFeeMinor,
            gstOnProcessingFeeMinor = gstOnProcessingFeeMinor,
            additionalChargesMinor = additionalChargesMinor,
            upfrontFeesMinor = upfrontFeesMinor,
            totalBorrowingCostMinor = Math.addExact(totalInterest, upfrontFeesMinor),
            effectiveTotalOutflowMinor = Math.addExact(totalRepayment, upfrontFeesMinor),
            firstPaymentDate = input.firstPaymentDate,
            schedule = schedule,
        )
    }

    fun compareLoanOffers(
        offers: List<LoanOfferInput>,
        budgetContext: LoanBudgetContext,
    ): LoanComparisonResult {
        if (offers.isEmpty()) {
            return LoanComparisonResult(
                disclaimer = DISCLAIMER,
                cheapestOfferId = null,
                lowestEmiOfferId = null,
                items = emptyList(),
            )
        }
        val sims = offers.map { calculateLoanOffer(it) }
        val cheapest = sims.minBy { it.effectiveTotalOutflowMinor }
        val lowestEmi = sims.minBy { it.monthlyEmiMinor }

        val income = maxOf(0L, budgetContext.monthlyIncomeMinor)
        val existingEmis = maxOf(0L, budgetContext.existingEmisMinor)
        val regularExpenses = maxOf(0L, budgetContext.regularMonthlyExpensesMinor)
        val declaredBudget = maxOf(0L, budgetContext.declaredRepaymentBudgetMinor)
        val availableBeforeNewLoan = income - existingEmis - regularExpenses

        val items = sims.map { sim ->
            val postEmiDisposable = availableBeforeNewLoan - sim.monthlyEmiMinor
            val fitsDeclared = declaredBudget > 0L && sim.monthlyEmiMinor <= declaredBudget
            val fitsDisposable = income > 0L && postEmiDisposable >= 0L
            val totalDebtEmi = existingEmis + sim.monthlyEmiMinor
            val ratioBps = if (income > 0L) {
                BigInteger.valueOf(totalDebtEmi).multiply(BigInteger.valueOf(1000L))
                    .divide(BigInteger.valueOf(income)).longValueExact()
            } else 0L
            val whole = ratioBps / 10L
            val dec = ratioBps % 10L

            LoanOfferComparisonItem(
                offer = sim,
                fitsDeclaredBudget = fitsDeclared,
                fitsDisposableIncome = fitsDisposable,
                postEmiDisposableMinor = postEmiDisposable,
                totalObligationRatioPctOneDecimal = "$whole.$dec%",
                extraCostVsCheapestMinor = maxOf(0L, sim.effectiveTotalOutflowMinor - cheapest.effectiveTotalOutflowMinor),
            )
        }

        return LoanComparisonResult(
            disclaimer = DISCLAIMER,
            cheapestOfferId = cheapest.id,
            lowestEmiOfferId = lowestEmi.id,
            items = items,
        )
    }

    /**
     * Evaluates EMI affordability and job loss runway.
     */
    fun evaluateAffordability(
        emiPaise: Long,
        salaryPaise: Long,
        baselinePaise: Long,
        liquidEmergencyPaise: Long
    ): EmiAffordabilityCheck {
        val emiBig = BigInteger.valueOf(emiPaise)
        val salBig = BigInteger.valueOf(salaryPaise)
        val passesOneSeventh = emiBig.multiply(BigInteger.valueOf(7L)) <= salBig
        val passesThirtyPercent = emiBig.multiply(BigInteger.valueOf(100L)) <= salBig.multiply(BigInteger.valueOf(30L))

        val ratioBps = if (salaryPaise > 0L) {
            emiBig.multiply(BigInteger.valueOf(1000L)).divide(salBig).toLong()
        } else 0L
        val whole = ratioBps / 10L
        val dec = ratioBps % 10L
        val emiToIncomeStr = "$whole.$dec%"

        val monthlyBurn = baselinePaise + emiPaise
        val runwayMonths = if (monthlyBurn > 0L) (liquidEmergencyPaise / monthlyBurn).toInt() else 0

        return EmiAffordabilityCheck(
            emiPaise = emiPaise,
            salaryPaise = salaryPaise,
            baselinePaise = baselinePaise,
            liquidEmergencyPaise = liquidEmergencyPaise,
            passesOneSeventhRule = passesOneSeventh,
            passesThirtyPercentCap = passesThirtyPercent,
            emiToIncomePctOneDecimal = emiToIncomeStr,
            jobLossRunwayMonths = runwayMonths
        )
    }
}
