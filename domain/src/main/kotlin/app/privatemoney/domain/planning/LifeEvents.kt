package app.privatemoney.domain.planning

import app.privatemoney.domain.model.Money
import java.math.BigInteger
import java.time.LocalDate
import java.time.temporal.ChronoUnit

enum class LifeEventType {
    MARRIAGE,
    HOME_PURCHASE,
    VEHICLE_PURCHASE,
    EDUCATION,
    EMERGENCY_FUND,
    FAMILY_FUNCTION,
    TRAVEL,
    OTHER,
}

enum class LifeEventStatus {
    ACTIVE,
    ARCHIVED,
    COMPLETED,
}

enum class EventCategoryGroup {
    VENUE,
    FOOD,
    CLOTHING,
    PHOTOGRAPHY,
    DECORATION,
    TRAVEL,
    CEREMONY,
    OTHER,
}

enum class EventExpenseStatus {
    PLANNED,
    QUOTED,
    ADVANCE_PAID,
    PARTIALLY_PAID,
    FULLY_PAID,
    CANCELLED,
    REFUNDED,
}

enum class EventPaymentKind {
    ADVANCE,
    INSTALLMENT,
    FINAL,
    REFUND,
}

enum class ContributionStatus {
    EXPECTED,
    PARTIAL,
    RECEIVED,
    WAIVED,
}

data class DefaultEventCategoryTemplate(
    val id: String,
    val groupCode: EventCategoryGroup,
    val name: String,
    val sortOrder: Int,
)

data class EventExpenseRecord(
    val id: String,
    val categoryId: String,
    val vendorId: String? = null,
    val title: String,
    val estimatedMinor: Long,
    val agreedMinor: Long,
    val status: EventExpenseStatus,
    val dueDate: String? = null,
    val isActual: Boolean = false,
    val deletedAt: Long? = null,
)

data class EventPaymentRecord(
    val id: String,
    val expenseId: String,
    val paymentKind: EventPaymentKind,
    val amountMinor: Long,
    val paymentDate: String,
    val deletedAt: Long? = null,
)

data class EventVendorRecord(
    val id: String,
    val name: String,
    val categoryId: String? = null,
    val quotedMinor: Long,
    val agreedMinor: Long,
    val dueDate: String? = null,
    val deletedAt: Long? = null,
)

data class EventContributionRecord(
    val id: String,
    val contributorName: String,
    val expectedMinor: Long,
    val receivedMinor: Long,
    val status: ContributionStatus,
    val deletedAt: Long? = null,
)

data class EventCategoryBudgetRecord(
    val categoryId: String,
    val allocatedMinor: Long,
)

data class EventSavingsAllocationRecord(
    val id: String,
    val month: String,
    val plannedMinor: Long,
    val actualSavedMinor: Long,
    val deletedAt: Long? = null,
)

data class ExpenseSummary(
    val expenseId: String,
    val effectiveCommitmentMinor: Long,
    val advancePaidMinor: Long,
    val regularPaidMinor: Long,
    val grossPaidMinor: Long,
    val refundedMinor: Long,
    val netPaidMinor: Long,
    val remainingPayableMinor: Long,
    val derivedStatus: EventExpenseStatus,
)

data class PaymentValidationResult(
    val valid: Boolean,
    val error: String? = null,
)

data class VendorFinancialSummary(
    val vendorId: String,
    val quotedMinor: Long,
    val effectiveAgreedMinor: Long,
    val quotationSavingsMinor: Long,
    val advancePaidMinor: Long,
    val totalPaidMinor: Long,
    val remainingOutstandingMinor: Long,
)

data class EventCountdown(
    val targetDate: String?,
    val daysRemaining: Long?,
    val remainingSavingMonths: Int,
    val isPastDue: Boolean,
    val isToday: Boolean,
    val lessThanOneMonthRemaining: Boolean,
)

data class CategoryBudgetReportRow(
    val categoryId: String,
    val budgetedMinor: Long,
    val plannedOnlyMinor: Long,
    val committedMinor: Long,
    val paidMinor: Long,
    val outstandingMinor: Long,
    val projectedTotalMinor: Long,
    val varianceMinor: Long,
    val remainingBudgetMinor: Long,
    val utilizationPct: Int,
    val isOverspent: Boolean,
    val isUnbudgetedSpend: Boolean,
)

data class MarriageDashboardSummary(
    val estimatedBudgetMinor: Long,
    val sumCategoryBudgetsMinor: Long,
    val budgetReconciliationDeltaMinor: Long,
    val totalPaidMinor: Long,
    val totalCommittedMinor: Long,
    val plannedOnlyMinor: Long,
    val outstandingVendorPayablesMinor: Long,
    val projectedFinalExpenditureMinor: Long,
    val availableSavingsMinor: Long,
    val actualSavingsTransferredMinor: Long,
    val receivedContributionsMinor: Long,
    val expectedPendingContributionsMinor: Long,
    val otherConfirmedFundingMinor: Long,
    val confirmedFundingTotalMinor: Long,
    val remainingFundingGapMinor: Long,
    val fundingSurplusMinor: Long,
    val requiredMonthlySavingsMinor: Long,
    val budgetUtilizationPct: Int,
    val committedUtilizationPct: Int,
    val countdown: EventCountdown,
)

data class FundingMixInput(
    val totalEstimatedBudgetMinor: Long,
    val personalSavingsMinor: Long,
    val monthlySavingsMinor: Long,
    val savingMonths: Int,
    val confirmedContributionsMinor: Long,
    val eligibleCashMinor: Long,
    val loanPrincipalMinor: Long,
    val otherFundingMinor: Long,
)

data class FundingMixResult(
    val totalEstimatedBudgetMinor: Long,
    val totalProjectedMonthlySavingsMinor: Long,
    val nonLoanFundingMinor: Long,
    val totalFundingWithLoanMinor: Long,
    val uncoveredGapWithoutLoanMinor: Long,
    val uncoveredGapWithLoanMinor: Long,
    val surplusMinor: Long,
)

object LifeEventsEngine {

    val DEFAULT_MARRIAGE_CATEGORIES: List<DefaultEventCategoryTemplate> = listOf(
        // VENUE
        DefaultEventCategoryTemplate("lec_venue_hall", EventCategoryGroup.VENUE, "Marriage hall", 10),
        DefaultEventCategoryTemplate("lec_venue_advance", EventCategoryGroup.VENUE, "Venue advance", 11),
        DefaultEventCategoryTemplate("lec_venue_accommodation", EventCategoryGroup.VENUE, "Accommodation", 12),
        DefaultEventCategoryTemplate("lec_venue_utilities", EventCategoryGroup.VENUE, "Electricity and facilities", 13),
        // FOOD
        DefaultEventCategoryTemplate("lec_food_catering", EventCategoryGroup.FOOD, "Catering", 20),
        DefaultEventCategoryTemplate("lec_food_breakfast", EventCategoryGroup.FOOD, "Breakfast", 21),
        DefaultEventCategoryTemplate("lec_food_lunch", EventCategoryGroup.FOOD, "Lunch", 22),
        DefaultEventCategoryTemplate("lec_food_dinner", EventCategoryGroup.FOOD, "Dinner", 23),
        DefaultEventCategoryTemplate("lec_food_snacks", EventCategoryGroup.FOOD, "Snacks", 24),
        DefaultEventCategoryTemplate("lec_food_beverages", EventCategoryGroup.FOOD, "Beverages", 25),
        // CLOTHING
        DefaultEventCategoryTemplate("lec_clothing_bride", EventCategoryGroup.CLOTHING, "Bride clothing", 30),
        DefaultEventCategoryTemplate("lec_clothing_groom", EventCategoryGroup.CLOTHING, "Groom clothing", 31),
        DefaultEventCategoryTemplate("lec_clothing_family", EventCategoryGroup.CLOTHING, "Family clothing", 32),
        DefaultEventCategoryTemplate("lec_clothing_jewellery", EventCategoryGroup.CLOTHING, "Jewellery", 33),
        DefaultEventCategoryTemplate("lec_clothing_accessories", EventCategoryGroup.CLOTHING, "Accessories", 34),
        // PHOTOGRAPHY
        DefaultEventCategoryTemplate("lec_photo_photography", EventCategoryGroup.PHOTOGRAPHY, "Photography", 40),
        DefaultEventCategoryTemplate("lec_photo_videography", EventCategoryGroup.PHOTOGRAPHY, "Videography", 41),
        DefaultEventCategoryTemplate("lec_photo_prewedding", EventCategoryGroup.PHOTOGRAPHY, "Pre-wedding shoot", 42),
        DefaultEventCategoryTemplate("lec_photo_albums", EventCategoryGroup.PHOTOGRAPHY, "Albums", 43),
        // DECORATION
        DefaultEventCategoryTemplate("lec_decor_stage", EventCategoryGroup.DECORATION, "Stage decoration", 50),
        DefaultEventCategoryTemplate("lec_decor_flowers", EventCategoryGroup.DECORATION, "Flowers", 51),
        DefaultEventCategoryTemplate("lec_decor_lighting", EventCategoryGroup.DECORATION, "Lighting", 52),
        DefaultEventCategoryTemplate("lec_decor_mandap", EventCategoryGroup.DECORATION, "Mandap", 53),
        DefaultEventCategoryTemplate("lec_decor_entrance", EventCategoryGroup.DECORATION, "Entrance decoration", 54),
        // TRAVEL
        DefaultEventCategoryTemplate("lec_travel_vehicle", EventCategoryGroup.TRAVEL, "Vehicle rental", 60),
        DefaultEventCategoryTemplate("lec_travel_bus_train", EventCategoryGroup.TRAVEL, "Bus or train", 61),
        DefaultEventCategoryTemplate("lec_travel_fuel", EventCategoryGroup.TRAVEL, "Fuel", 62),
        DefaultEventCategoryTemplate("lec_travel_guest", EventCategoryGroup.TRAVEL, "Guest transportation", 63),
        // CEREMONY
        DefaultEventCategoryTemplate("lec_ceremony_priest", EventCategoryGroup.CEREMONY, "Priest", 70),
        DefaultEventCategoryTemplate("lec_ceremony_ritual", EventCategoryGroup.CEREMONY, "Ritual materials", 71),
        DefaultEventCategoryTemplate("lec_ceremony_invitations", EventCategoryGroup.CEREMONY, "Invitations", 72),
        DefaultEventCategoryTemplate("lec_ceremony_gifts", EventCategoryGroup.CEREMONY, "Gifts", 73),
        DefaultEventCategoryTemplate("lec_ceremony_misc", EventCategoryGroup.CEREMONY, "Miscellaneous ceremony costs", 74),
        // OTHER
        DefaultEventCategoryTemplate("lec_other_makeup", EventCategoryGroup.OTHER, "Makeup", 80),
        DefaultEventCategoryTemplate("lec_other_entertainment", EventCategoryGroup.OTHER, "Entertainment", 81),
        DefaultEventCategoryTemplate("lec_other_guest_stay", EventCategoryGroup.OTHER, "Guest accommodation", 82),
        DefaultEventCategoryTemplate("lec_other_printing", EventCategoryGroup.OTHER, "Printing", 83),
        DefaultEventCategoryTemplate("lec_other_emergency", EventCategoryGroup.OTHER, "Emergency expenses", 84),
    )

    fun calculateEventCountdown(targetDateYmd: String?, todayYmd: String): EventCountdown {
        if (targetDateYmd.isNullOrBlank()) {
            return EventCountdown(null, null, 0, isPastDue = false, isToday = false, lessThanOneMonthRemaining = false)
        }
        val target = runCatching { LocalDate.parse(targetDateYmd.trim()) }.getOrNull()
        val today = runCatching { LocalDate.parse(todayYmd.trim()) }.getOrNull()
        if (target == null || today == null) {
            return EventCountdown(targetDateYmd, null, 0, isPastDue = false, isToday = false, lessThanOneMonthRemaining = false)
        }

        val daysRemaining = ChronoUnit.DAYS.between(today, target)
        val isPastDue = daysRemaining < 0L
        val isToday = daysRemaining == 0L

        val remainingSavingMonths = if (daysRemaining > 0L) {
            val rawMonths = (target.year - today.year) * 12 + (target.monthValue - today.monthValue) -
                if (target.dayOfMonth < today.dayOfMonth) 1 else 0
            maxOf(0, rawMonths)
        } else 0

        return EventCountdown(
            targetDate = targetDateYmd,
            daysRemaining = daysRemaining,
            remainingSavingMonths = remainingSavingMonths,
            isPastDue = isPastDue,
            isToday = isToday,
            lessThanOneMonthRemaining = daysRemaining > 0L && remainingSavingMonths == 0,
        )
    }

    fun computeExpenseSummary(
        expense: EventExpenseRecord,
        allPayments: List<EventPaymentRecord>,
    ): ExpenseSummary {
        val activePayments = allPayments.filter { it.expenseId == expense.id && it.deletedAt == null }
        var advancePaid = 0L
        var regularPaid = 0L
        var refunded = 0L

        for (p in activePayments) {
            val amt = maxOf(0L, p.amountMinor)
            when (p.paymentKind) {
                EventPaymentKind.ADVANCE -> advancePaid += amt
                EventPaymentKind.INSTALLMENT, EventPaymentKind.FINAL -> regularPaid += amt
                EventPaymentKind.REFUND -> refunded += amt
            }
        }

        val grossPaid = advancePaid + regularPaid
        val netPaid = maxOf(0L, grossPaid - refunded)

        val isCancelled = expense.status == EventExpenseStatus.CANCELLED
        val rawAgreed = maxOf(0L, expense.agreedMinor)
        val rawEstimated = maxOf(0L, expense.estimatedMinor)
        val effectiveCommitment = if (isCancelled) 0L else if (rawAgreed > 0L) rawAgreed else rawEstimated

        val derivedStatus = when {
            isCancelled -> EventExpenseStatus.CANCELLED
            refunded > 0L && netPaid == 0L -> EventExpenseStatus.REFUNDED
            effectiveCommitment > 0L && netPaid >= effectiveCommitment -> EventExpenseStatus.FULLY_PAID
            netPaid > 0L && advancePaid > 0L && regularPaid == 0L -> EventExpenseStatus.ADVANCE_PAID
            netPaid > 0L -> EventExpenseStatus.PARTIALLY_PAID
            expense.status == EventExpenseStatus.QUOTED -> EventExpenseStatus.QUOTED
            else -> EventExpenseStatus.PLANNED
        }

        val remainingPayable = if (derivedStatus == EventExpenseStatus.CANCELLED || derivedStatus == EventExpenseStatus.REFUNDED) {
            0L
        } else {
            maxOf(0L, effectiveCommitment - netPaid)
        }

        return ExpenseSummary(
            expenseId = expense.id,
            effectiveCommitmentMinor = effectiveCommitment,
            advancePaidMinor = advancePaid,
            regularPaidMinor = regularPaid,
            grossPaidMinor = grossPaid,
            refundedMinor = refunded,
            netPaidMinor = netPaid,
            remainingPayableMinor = remainingPayable,
            derivedStatus = derivedStatus,
        )
    }

    fun validateExpensePayment(
        expense: EventExpenseRecord,
        existingPayments: List<EventPaymentRecord>,
        kind: EventPaymentKind,
        amountMinor: Long,
    ): PaymentValidationResult {
        if (amountMinor <= 0L) {
            return PaymentValidationResult(false, "Payment amount must be positive.")
        }
        val summary = computeExpenseSummary(expense, existingPayments)
        if (summary.derivedStatus == EventExpenseStatus.CANCELLED) {
            return PaymentValidationResult(false, "Cannot record payments or refunds for a cancelled expense.")
        }
        if (kind == EventPaymentKind.REFUND) {
            if (amountMinor > summary.netPaidMinor) {
                return PaymentValidationResult(false, "Refund amount cannot exceed total net paid amount.")
            }
            return PaymentValidationResult(true)
        }
        if (amountMinor > summary.remainingPayableMinor) {
            return PaymentValidationResult(false, "Payment exceeds remaining outstanding balance.")
        }
        return PaymentValidationResult(true)
    }

    fun computeVendorSummary(
        vendor: EventVendorRecord,
        expenses: List<EventExpenseRecord>,
        payments: List<EventPaymentRecord>,
    ): VendorFinancialSummary {
        val quoted = maxOf(0L, vendor.quotedMinor)
        val rawAgreed = maxOf(0L, vendor.agreedMinor)
        val effectiveAgreed = if (rawAgreed > 0L) rawAgreed else quoted
        val quotationSavings = maxOf(0L, quoted - effectiveAgreed)

        val vendorExpenses = expenses.filter {
            it.deletedAt == null && it.vendorId == vendor.id && it.status != EventExpenseStatus.CANCELLED
        }
        var advancePaid = 0L
        var totalPaid = 0L
        for (exp in vendorExpenses) {
            val es = computeExpenseSummary(exp, payments)
            advancePaid += es.advancePaidMinor
            totalPaid += es.netPaidMinor
        }
        val remainingOutstanding = maxOf(0L, effectiveAgreed - totalPaid)

        return VendorFinancialSummary(
            vendorId = vendor.id,
            quotedMinor = quoted,
            effectiveAgreedMinor = effectiveAgreed,
            quotationSavingsMinor = quotationSavings,
            advancePaidMinor = advancePaid,
            totalPaidMinor = totalPaid,
            remainingOutstandingMinor = remainingOutstanding,
        )
    }

    fun buildCategoryBudgetReport(
        categoryBudgets: List<EventCategoryBudgetRecord>,
        expenses: List<EventExpenseRecord>,
        payments: List<EventPaymentRecord>,
    ): List<CategoryBudgetReportRow> {
        val budgetMap = categoryBudgets.associate { it.categoryId to maxOf(0L, it.allocatedMinor) }
        val activeExpenses = expenses.filter { it.deletedAt == null && it.status != EventExpenseStatus.CANCELLED }
        val allCategoryIds = (budgetMap.keys + activeExpenses.map { it.categoryId }).distinct()

        return allCategoryIds.map { categoryId ->
            val budgeted = budgetMap[categoryId] ?: 0L
            val catExpenses = activeExpenses.filter { it.categoryId == categoryId }

            var plannedOnly = 0L
            var committed = 0L
            var paid = 0L
            var outstanding = 0L

            for (exp in catExpenses) {
                val es = computeExpenseSummary(exp, payments)
                paid += es.netPaidMinor
                if (es.derivedStatus == EventExpenseStatus.PLANNED) {
                    plannedOnly += es.effectiveCommitmentMinor
                } else if (es.derivedStatus != EventExpenseStatus.REFUNDED) {
                    committed += es.effectiveCommitmentMinor
                    outstanding += es.remainingPayableMinor
                }
            }

            val projectedTotal = committed + plannedOnly
            val variance = budgeted - projectedTotal
            val remainingBudget = maxOf(0L, variance)
            val utilizationPct = Money.calculatePercentage(projectedTotal, budgeted)

            CategoryBudgetReportRow(
                categoryId = categoryId,
                budgetedMinor = budgeted,
                plannedOnlyMinor = plannedOnly,
                committedMinor = committed,
                paidMinor = paid,
                outstandingMinor = outstanding,
                projectedTotalMinor = projectedTotal,
                varianceMinor = variance,
                remainingBudgetMinor = remainingBudget,
                utilizationPct = utilizationPct,
                isOverspent = budgeted > 0L && projectedTotal > budgeted,
                isUnbudgetedSpend = budgeted == 0L && projectedTotal > 0L,
            )
        }
    }

    fun computeMarriageDashboard(
        estimatedBudgetMinor: Long,
        personalSavingsMinor: Long,
        otherConfirmedFundingMinor: Long = 0L,
        targetDateYmd: String?,
        todayYmd: String,
        categoryBudgets: List<EventCategoryBudgetRecord>,
        expenses: List<EventExpenseRecord>,
        payments: List<EventPaymentRecord>,
        contributions: List<EventContributionRecord>,
        savingsAllocations: List<EventSavingsAllocationRecord>,
    ): MarriageDashboardSummary {
        val estBudget = maxOf(0L, estimatedBudgetMinor)
        val personalSavings = maxOf(0L, personalSavingsMinor)
        val otherConfirmed = maxOf(0L, otherConfirmedFundingMinor)

        val sumCategoryBudgets = categoryBudgets.sumOf { maxOf(0L, it.allocatedMinor) }
        val budgetDelta = estBudget - sumCategoryBudgets

        var totalPaid = 0L
        var totalCommitted = 0L
        var plannedOnly = 0L
        var outstandingPayables = 0L

        for (exp in expenses) {
            if (exp.deletedAt != null) continue
            val es = computeExpenseSummary(exp, payments)
            totalPaid += es.netPaidMinor
            if (es.derivedStatus == EventExpenseStatus.CANCELLED || es.derivedStatus == EventExpenseStatus.REFUNDED) {
                continue
            }
            if (es.derivedStatus == EventExpenseStatus.PLANNED) {
                plannedOnly += es.effectiveCommitmentMinor
            } else {
                totalCommitted += es.effectiveCommitmentMinor
                outstandingPayables += es.remainingPayableMinor
            }
        }

        val projectedFinal = totalCommitted + plannedOnly

        var receivedContributions = 0L
        var expectedPendingContributions = 0L
        for (c in contributions) {
            if (c.deletedAt != null) continue
            val received = maxOf(0L, c.receivedMinor)
            val expected = maxOf(0L, c.expectedMinor)
            receivedContributions += received
            if (c.status != ContributionStatus.WAIVED) {
                expectedPendingContributions += maxOf(0L, expected - received)
            }
        }

        val actualSavingsTransferred = savingsAllocations
            .filter { it.deletedAt == null }
            .sumOf { maxOf(0L, it.actualSavedMinor) }

        val availableSavings = personalSavings + actualSavingsTransferred
        val confirmedFundingTotal = availableSavings + receivedContributions + otherConfirmed

        val remainingGap = maxOf(0L, estBudget - confirmedFundingTotal)
        val fundingSurplus = maxOf(0L, confirmedFundingTotal - estBudget)

        val countdown = calculateEventCountdown(targetDateYmd, todayYmd)

        val requiredMonthlySavings = when {
            remainingGap == 0L -> 0L
            countdown.remainingSavingMonths <= 0 -> remainingGap
            else -> {
                val gap = BigInteger.valueOf(remainingGap)
                val months = BigInteger.valueOf(countdown.remainingSavingMonths.toLong())
                gap.add(months).subtract(BigInteger.ONE).divide(months).longValueExact()
            }
        }

        return MarriageDashboardSummary(
            estimatedBudgetMinor = estBudget,
            sumCategoryBudgetsMinor = sumCategoryBudgets,
            budgetReconciliationDeltaMinor = budgetDelta,
            totalPaidMinor = totalPaid,
            totalCommittedMinor = totalCommitted,
            plannedOnlyMinor = plannedOnly,
            outstandingVendorPayablesMinor = outstandingPayables,
            projectedFinalExpenditureMinor = projectedFinal,
            availableSavingsMinor = availableSavings,
            actualSavingsTransferredMinor = actualSavingsTransferred,
            receivedContributionsMinor = receivedContributions,
            expectedPendingContributionsMinor = expectedPendingContributions,
            otherConfirmedFundingMinor = otherConfirmed,
            confirmedFundingTotalMinor = confirmedFundingTotal,
            remainingFundingGapMinor = remainingGap,
            fundingSurplusMinor = fundingSurplus,
            requiredMonthlySavingsMinor = requiredMonthlySavings,
            budgetUtilizationPct = Money.calculatePercentage(totalPaid, estBudget),
            committedUtilizationPct = Money.calculatePercentage(totalCommitted, estBudget),
            countdown = countdown,
        )
    }

    fun simulateFundingMix(input: FundingMixInput): FundingMixResult {
        val budget = maxOf(0L, input.totalEstimatedBudgetMinor)
        val personal = maxOf(0L, input.personalSavingsMinor)
        val monthly = maxOf(0L, input.monthlySavingsMinor)
        val months = maxOf(0, input.savingMonths)
        val contrib = maxOf(0L, input.confirmedContributionsMinor)
        val cash = maxOf(0L, input.eligibleCashMinor)
        val loan = maxOf(0L, input.loanPrincipalMinor)
        val other = maxOf(0L, input.otherFundingMinor)

        val totalProjectedMonthly = Math.multiplyExact(monthly, months.toLong())
        val nonLoanFunding = personal + totalProjectedMonthly + contrib + cash + other
        val totalWithLoan = nonLoanFunding + loan

        return FundingMixResult(
            totalEstimatedBudgetMinor = budget,
            totalProjectedMonthlySavingsMinor = totalProjectedMonthly,
            nonLoanFundingMinor = nonLoanFunding,
            totalFundingWithLoanMinor = totalWithLoan,
            uncoveredGapWithoutLoanMinor = maxOf(0L, budget - nonLoanFunding),
            uncoveredGapWithLoanMinor = maxOf(0L, budget - totalWithLoan),
            surplusMinor = maxOf(0L, totalWithLoan - budget),
        )
    }
}
