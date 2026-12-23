package app.privatemoney.domain.planning

import app.privatemoney.domain.model.Money
import java.time.LocalDate

enum class BillCycleStatus {
    PAID_THIS_CYCLE,
    DUE_SOON,
    UPCOMING_PLANNED,
    OVERDUE,
    ARCHIVED,
    PAUSED,
}

data class RecurringBillRecord(
    val id: String,
    val title: String,
    val type: String, // "EXPENSE" | "INCOME" | "TRANSFER"
    val amountMinor: Long,
    val currency: String,
    val frequency: String,
    val nextRunDate: String,
    val renewalDate: String? = null,
    val active: Boolean = true,
    val archived: Boolean = false,
    val reminderDaysBefore: Int = 3,
    val cancellationNotes: String? = null,
)

data class BillNormalizedCost(
    val monthlyEquivalentMinor: Long,
    val annualCostMinor: Long,
)

data class SubscriptionStatusSummary(
    val record: RecurringBillRecord,
    val status: BillCycleStatus,
    val normalizedMonthlyMinor: Long,
    val normalizedAnnualMinor: Long,
)

data class SubscriptionsOverview(
    val totalMonthlyNormalizedExpenseMinor: Long,
    val totalAnnualNormalizedExpenseMinor: Long,
    val upcomingThisMonthMinor: Long,
    val paidThisMonthMinor: Long,
    val items: List<SubscriptionStatusSummary>,
)

/**
 * Extended Recurring Bills & Subscriptions Engine built on RecurrenceEngine.
 * Uses pure integer/HALF_UP arithmetic and differentiates planned vs paid bills cleanly.
 */
object SubscriptionsEngine {

    fun computeNormalizedCost(amountMinor: Long, frequency: String): BillNormalizedCost {
        val safeAmt = maxOf(0L, amountMinor)
        if (safeAmt == 0L) return BillNormalizedCost(0L, 0L)
        return when (RecurrenceFrequency.fromString(frequency)) {
            RecurrenceFrequency.DAILY -> BillNormalizedCost(safeAmt * 30L, safeAmt * 365L)
            RecurrenceFrequency.WEEKLY -> BillNormalizedCost(Money.roundHalfUp(safeAmt * 52L, 12L), safeAmt * 52L)
            RecurrenceFrequency.BIWEEKLY -> BillNormalizedCost(Money.roundHalfUp(safeAmt * 26L, 12L), safeAmt * 26L)
            RecurrenceFrequency.MONTHLY -> BillNormalizedCost(safeAmt, safeAmt * 12L)
            RecurrenceFrequency.QUARTERLY -> BillNormalizedCost(Money.roundHalfUp(safeAmt, 3L), safeAmt * 4L)
            RecurrenceFrequency.YEARLY -> BillNormalizedCost(Money.roundHalfUp(safeAmt, 12L), safeAmt)
        }
    }

    fun summarizeBills(
        bills: List<RecurringBillRecord>,
        paidOccurrenceKeysOrIds: Set<String>,
        todayYmd: String,
        currency: String,
    ): SubscriptionsOverview {
        val today = LocalDate.parse(todayYmd)
        val curMonthPrefix = todayYmd.take(7)

        var totalMonthly = 0L
        var totalAnnual = 0L
        var upcomingMonth = 0L
        var paidMonth = 0L

        val summaries = bills
            .filter { it.currency.equals(currency, ignoreCase = true) }
            .map { bill ->
                val norm = computeNormalizedCost(bill.amountMinor, bill.frequency)
                val nextDate = runCatching { LocalDate.parse(bill.nextRunDate) }.getOrNull()
                val occKey = nextDate?.let { RecurrenceEngine.occurrenceKey(bill.id, it) }
                val isPaid = (occKey != null && occKey in paidOccurrenceKeysOrIds) || bill.id in paidOccurrenceKeysOrIds

                val status = when {
                    bill.archived -> BillCycleStatus.ARCHIVED
                    !bill.active -> BillCycleStatus.PAUSED
                    isPaid -> BillCycleStatus.PAID_THIS_CYCLE
                    nextDate != null && nextDate.isBefore(today) -> BillCycleStatus.OVERDUE
                    nextDate != null && !nextDate.isAfter(today.plusDays(bill.reminderDaysBefore.coerceIn(0, 30).toLong())) ->
                        BillCycleStatus.DUE_SOON
                    else -> BillCycleStatus.UPCOMING_PLANNED
                }

                if (!bill.archived && bill.active && bill.type.equals("EXPENSE", ignoreCase = true)) {
                    totalMonthly += norm.monthlyEquivalentMinor
                    totalAnnual += norm.annualCostMinor
                    if (isPaid) {
                        paidMonth += bill.amountMinor
                    } else if (bill.nextRunDate.startsWith(curMonthPrefix)) {
                        upcomingMonth += bill.amountMinor
                    }
                }

                SubscriptionStatusSummary(
                    record = bill,
                    status = status,
                    normalizedMonthlyMinor = norm.monthlyEquivalentMinor,
                    normalizedAnnualMinor = norm.annualCostMinor,
                )
            }

        return SubscriptionsOverview(
            totalMonthlyNormalizedExpenseMinor = totalMonthly,
            totalAnnualNormalizedExpenseMinor = totalAnnual,
            upcomingThisMonthMinor = upcomingMonth,
            paidThisMonthMinor = paidMonth,
            items = summaries,
        )
    }
}
