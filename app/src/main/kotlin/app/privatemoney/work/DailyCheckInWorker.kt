package app.privatemoney.work

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import app.privatemoney.App
import app.privatemoney.notification.NotificationHub
import java.time.LocalDate

class DailyCheckInWorker(
    appContext: Context,
    workerParams: WorkerParameters,
) : CoroutineWorker(appContext, workerParams) {

    override suspend fun doWork(): Result {
        val app = applicationContext as App
        val settings = app.settings
        if (!settings.dailyReminderEnabled) return Result.success()

        val today = LocalDate.now().toString()
        val hasTxn = app.database.ledgerDao().hasTransactionOnDate(today) != null

        if (settings.remindOnlyWhenNoTxnLogged && hasTxn) {
            // Already logged today's spending, no need to interrupt the user
            // Check upcoming Life Events expense due dates within next 3 days (deduplicated per date)
        try {
            val cutoff = LocalDate.now().plusDays(3).toString()
            val dao = app.database.lifeEventDao()
            val dueExpenses = dao.getAllExpensesForBackup().filter {
                it.deletedAt == null &&
                    it.status !in listOf("CANCELLED", "FULLY_PAID", "REFUNDED") &&
                    !it.dueDate.isNullOrBlank() &&
                    it.dueDate >= today &&
                    it.dueDate <= cutoff
            }
            for (exp in dueExpenses.take(3)) {
                NotificationHub.sendLifeEventReminder(
                    context = applicationContext,
                    settings = settings,
                    dedupKey = "le_due_${exp.id}_${exp.dueDate}",
                    title = "Upcoming Event Payment Due",
                    privateDetail = "${exp.title} is due on ${exp.dueDate}.",
                )
            }
        } catch (_: Exception) {}

        return Result.success()
        }

        NotificationHub.sendDailyCheckIn(applicationContext, settings)

        // Log in in-app notification center inbox (deduplicated per calendar day)
        try {
            app.notifications.postNotification(
                title = "Daily Money Check-in",
                message = "Have you recorded today's expenses? Keep your money tracker up to date.",
                category = "CHECK_IN",
                actionType = NotificationHub.ACTION_ADD_EXPENSE,
                dedupKey = "checkin_daily_$today",
            )
        } catch (_: Exception) {}

        // Check upcoming Life Events expense due dates within next 3 days (deduplicated per date)
        try {
            val cutoff = LocalDate.now().plusDays(3).toString()
            val dao = app.database.lifeEventDao()
            val dueExpenses = dao.getAllExpensesForBackup().filter {
                it.deletedAt == null &&
                    it.status !in listOf("CANCELLED", "FULLY_PAID", "REFUNDED") &&
                    !it.dueDate.isNullOrBlank() &&
                    it.dueDate >= today &&
                    it.dueDate <= cutoff
            }
            for (exp in dueExpenses.take(3)) {
                NotificationHub.sendLifeEventReminder(
                    context = applicationContext,
                    settings = settings,
                    dedupKey = "le_due_${exp.id}_${exp.dueDate}",
                    title = "Upcoming Event Payment Due",
                    privateDetail = "${exp.title} is due on ${exp.dueDate}.",
                )
            }
        } catch (_: Exception) {}

        return Result.success()
    }
}
