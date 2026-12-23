package app.privatemoney.work

import android.Manifest
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.room.withTransaction
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import app.privatemoney.App
import app.privatemoney.MainActivity
import app.privatemoney.data.TransactionDetails
import app.privatemoney.domain.ledger.TransactionDraft
import app.privatemoney.domain.ledger.TransactionType
import app.privatemoney.domain.model.Currency
import app.privatemoney.domain.model.Money
import app.privatemoney.domain.planning.RecurrenceEngine
import app.privatemoney.domain.planning.RecurrenceFrequency
import app.privatemoney.notification.NotificationHub
import app.privatemoney.ui.MoneyFormat
import kotlinx.coroutines.flow.first
import java.time.LocalDate

class RecurringWorker(
    appContext: Context,
    workerParams: WorkerParameters,
) : CoroutineWorker(appContext, workerParams) {

    override suspend fun doWork(): Result {
        val app = applicationContext as App
        val db = app.database
        val ledger = app.ledger
        val settings = app.settings

        val today = LocalDate.now()
        val todayStr = today.toString()
        val dueTxns = db.recurringTxnDao().observeActive().first().filter { it.nextRunDate <= todayStr }

        var autoPostedCount = 0
        var reminderCount = 0

        for (recurring in dueTxns) {
        val freq = RecurrenceFrequency.fromString(recurring.frequency)
            val currentRunDate = try {
                LocalDate.parse(recurring.nextRunDate)
            } catch (_: Exception) {
                today
            }
            val anchorDay = currentRunDate.dayOfMonth

            if (recurring.autoPost) {
                val (computedDueDates, _) = RecurrenceEngine.getDueOccurrences(
                    initialNextRunDate = currentRunDate,
                    frequency = freq,
                    asOfDate = today,
                    anchorDayOfMonth = anchorDay,
                    maxCatchUp = 12,
                )
                val dueDates = computedDueDates.ifEmpty { listOf(currentRunDate) }

                val type = try {
                    TransactionType.valueOf(recurring.type)
                } catch (_: Exception) {
                    TransactionType.EXPENSE
                }
                val category = recurring.categoryId?.let { catId ->
                    db.categoryDao().observeActive().first().find { it.id == catId }
                }

                for (occDate in dueDates) {
                    val deterministicTxnId = RecurrenceEngine.occurrenceKey(recurring.id, occDate)
                    try {
                        var postedThisCycle = false
                        db.withTransaction {
                            // Check including soft-deleted rows so deleted recurring instances advance instead of wedging
                            val existing = db.ledgerDao().getTxnIncludingDeleted(deterministicTxnId)
                            if (existing == null) {
                                val targetAcct = db.accountDao().get(recurring.accountId)
                                    ?: db.accountDao().getAllForBackup().firstOrNull { !it.archived }
                                if (targetAcct != null) {
                                    val draft = TransactionDraft(
                                        id = deterministicTxnId,
                                        type = type,
                                        amountMinor = recurring.amountMinor,
                                        currency = Currency.fromCode(targetAcct.currency) ?: Currency.fromCode(recurring.currency) ?: Currency.INR,
                                        accountId = targetAcct.id,
                                        toAccountId = null,
                                        categoryId = recurring.categoryId,
                                    )
                                    val details = TransactionDetails(
                                        localDate = occDate.toString(),
                                        localTime = "09:00:00",
                                        description = recurring.description ?: "Scheduled Bill",
                                        merchant = recurring.description,
                                        source = "RECURRING_BILL",
                                        needWant = category?.needWant,
                                    )
                                    ledger.record(draft, details)
                                    postedThisCycle = true
                                }
                            }
                            val nextRunDate = RecurrenceEngine.nextOccurrenceDate(
                                currentDate = occDate,
                                frequency = freq,
                                anchorDayOfMonth = anchorDay,
                            ).toString()
                            db.recurringTxnDao().insert(
                                recurring.copy(
                                    nextRunDate = nextRunDate,
                                    updatedAt = System.currentTimeMillis(),
                                )
                            )
                        }
                        if (postedThisCycle) autoPostedCount++
                    } catch (e: Exception) {
                        android.util.Log.w("WealthOS", "Recurring post notice for ${recurring.id}", e)
                    }
                }
            } else {
                // Reminder-only mode: do not automatically book transactions into the ledger
                val billDedup = "bill_due_${recurring.id}_${recurring.nextRunDate}"
                NotificationHub.sendBillDueReminder(
                    context = applicationContext,
                    title = "Scheduled Bill Due",
                    description = recurring.description ?: "Scheduled Bill",
                    amountMinor = recurring.amountMinor,
                    currencyCode = recurring.currency,
                    hideSensitive = settings.hideSensitiveNotificationDetails,
                    settings = settings,
                    dedupKey = billDedup,
                )

                try {
                    app.notifications.postNotification(
                        title = "Bill Reminder Due",
                        message = "${recurring.description ?: "Scheduled Bill"} is due today (${recurring.nextRunDate}).",
                        category = "BILL",
                        actionType = NotificationHub.ACTION_VIEW_PLANS,
                        dedupKey = billDedup,
                    )
                } catch (_: Exception) {}

                // Advance nextRunDate to the next scheduled interval
                val nextRunDate = RecurrenceEngine.nextOccurrenceDate(
                    currentDate = currentRunDate,
                    frequency = freq,
                    anchorDayOfMonth = anchorDay,
                ).toString()

                db.recurringTxnDao().insert(
                    recurring.copy(
                        nextRunDate = nextRunDate,
                        updatedAt = System.currentTimeMillis(),
                    )
                )
                reminderCount++
            }
        }

        if (autoPostedCount > 0) {
            if (!NotificationHub.isQuietHours(settings)) {
                sendNotification(autoPostedCount)
            }
            try {
                app.notifications.postNotification(
                    title = "Scheduled Bills Recorded",
                    message = "Auto-posted $autoPostedCount due recurring bill(s) to ledger.",
                    category = "BILL",
                    actionType = NotificationHub.ACTION_VIEW_PLANS,
                    dedupKey = "bill_autopost_${todayStr}_$autoPostedCount",
                )
            } catch (_: Exception) {}
        }

        // Additional deterministic checks: subscription renewals, budget 80%/100% thresholds, and low/negative liquid balances
        try {
            val allSubs = db.recurringTxnDao().observeAll().first()
            for (sub in allSubs.filter { !it.archived && !it.renewalDate.isNullOrBlank() }) {
                val rDate = runCatching { LocalDate.parse(sub.renewalDate) }.getOrNull() ?: continue
                val daysUntil = java.time.temporal.ChronoUnit.DAYS.between(today, rDate)
                if (daysUntil in 0..sub.reminderDaysBefore.coerceAtLeast(1)) {
                    val renewalKey = "sub_renewal_${sub.id}_${sub.renewalDate}"
                    val desc = sub.description ?: "Subscription"
                    NotificationHub.sendAlertNotification(
                        context = applicationContext,
                        settings = settings,
                        channelId = NotificationHub.CHANNEL_BILLS,
                        dedupKey = renewalKey,
                        title = "Subscription Renewal Approaching",
                        publicTitle = "Upcoming Renewal",
                        publicText = "A recurring subscription renewal is approaching.",
                        privateDetail = "$desc renews on ${sub.renewalDate}.",
                        actionExtra = NotificationHub.ACTION_VIEW_PLANS,
                    )
                    app.notifications.postNotification(
                        title = "Subscription Renewal Approaching",
                        message = "$desc renews on ${sub.renewalDate}.",
                        category = "BILL",
                        actionType = NotificationHub.ACTION_VIEW_PLANS,
                        dedupKey = renewalKey,
                    )
                }
            }
        } catch (_: Exception) {}

        try {
            val liquid = db.ledgerDao().observeLiquidBalance(settings.currency.code).first()
            val cur = settings.currency
            val lowThresholdMinor = 1000L * (1..cur.minorUnit).fold(1L) { acc, _ -> acc * 10L }
            if (liquid < 0L || liquid < lowThresholdMinor) {
                val lowKey = "low_bal_${cur.code}_$todayStr"
                val formatted = MoneyFormat.format(liquid, cur)
                NotificationHub.sendAlertNotification(
                    context = applicationContext,
                    settings = settings,
                    channelId = NotificationHub.CHANNEL_BUDGET,
                    dedupKey = lowKey,
                    title = if (liquid < 0L) "Negative Liquid Balance Alert" else "Low Liquid Balance Notice",
                    publicTitle = "Account Balance Notice",
                    publicText = "Your liquid account balance needs attention.",
                    privateDetail = "Liquid ${cur.code} balance is currently $formatted.",
                    actionExtra = NotificationHub.ACTION_REVIEW_DAY,
                )
                app.notifications.postNotification(
                    title = if (liquid < 0L) "Negative Liquid Balance Alert" else "Low Liquid Balance Notice",
                    message = "Liquid ${cur.code} balance is currently $formatted.",
                    category = "BUDGET",
                    actionType = NotificationHub.ACTION_REVIEW_DAY,
                    dedupKey = lowKey,
                )
            }
        } catch (_: Exception) {}

        try {
            val basis = settings.basisIncomeMinor
            if (basis > 0L) {
                val ym = java.time.YearMonth.from(today)
                val fromDate = ym.atDay(1).toString()
                val toDate = ym.plusMonths(1).atDay(1).toString()
                val laneTotals = db.ledgerDao().observeLaneTotals(fromDate, toDate, settings.currency.code).first()
                val laneLimits = mapOf(
                    "NEED" to (basis * settings.needsPct / 100L),
                    "WANT" to (basis * settings.wantsPct / 100L),
                )
                for (row in laneTotals) {
                    val limit = laneLimits[row.needWant] ?: continue
                    if (limit <= 0L) continue
                    val pct = Money.calculatePercentage(row.total, limit)
                    val threshold = when {
                        pct >= 100 -> 100
                        pct >= 80 -> 80
                        else -> 0
                    }
                    if (threshold > 0) {
                        val bKey = "budget_${ym}_${row.needWant}_$threshold"
                        NotificationHub.sendAlertNotification(
                            context = applicationContext,
                            settings = settings,
                            channelId = NotificationHub.CHANNEL_BUDGET,
                            dedupKey = bKey,
                            title = if (threshold >= 100) "${row.needWant} Budget Exceeded" else "${row.needWant} Budget at $pct%",
                            publicTitle = "Budget Threshold Alert",
                            publicText = "A monthly spending lane reached $threshold% of its limit.",
                            privateDetail = "${row.needWant} spending is at $pct% of your monthly limit.",
                            actionExtra = NotificationHub.ACTION_VIEW_PLANS,
                        )
                        app.notifications.postNotification(
                            title = if (threshold >= 100) "${row.needWant} Budget Exceeded" else "${row.needWant} Budget at $pct%",
                            message = "${row.needWant} spending is at $pct% of your monthly limit.",
                            category = "BUDGET",
                            actionType = NotificationHub.ACTION_VIEW_PLANS,
                            dedupKey = bKey,
                        )
                    }
                }
            }
        } catch (_: Exception) {}

        return Result.success()
    }

    private fun sendNotification(count: Int) {
        if (ContextCompat.checkSelfPermission(applicationContext, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return
        }

        val intent = Intent(applicationContext, MainActivity::class.java).apply {
            putExtra(NotificationHub.EXTRA_ACTION, NotificationHub.ACTION_VIEW_PLANS)
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pendingIntent = PendingIntent.getActivity(
            applicationContext, 108, intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val publicNotification = NotificationCompat.Builder(applicationContext, NotificationHub.CHANNEL_BILLS)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle("Scheduled Bills Processed")
            .setContentText("Recorded due bill(s) in your ledger.")
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .build()

        val notification = NotificationCompat.Builder(applicationContext, NotificationHub.CHANNEL_BILLS)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle("Scheduled Bills Processed")
            .setContentText("Successfully recorded $count due bill(s) in your ledger.")
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(publicNotification)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)
            .build()

        NotificationManagerCompat.from(applicationContext).notify(1001, notification)
    }
}
