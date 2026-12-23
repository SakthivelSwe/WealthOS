package app.privatemoney.notification

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import app.privatemoney.App
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * BroadcastReceiver triggered at 9:00 PM and 10:00 PM every night.
 * Uses goAsync() so OS process lifecycle stays active while persisting the inbox entry.
 */
class NightlyReminderReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        Log.i("WealthOS", "NightlyReminderReceiver triggered: $action")
        val app = context.applicationContext as? App

        val todayStr = java.time.LocalDate.now().toString()

        when (action) {
            NightlyReminderScheduler.ACTION_NIGHTLY_9PM -> {
                NotificationHub.sendNightly9PmCheckIn(context, app?.settings)
                NightlyReminderScheduler.scheduleNightlyAlarms(context)

                app?.let {
                    val pendingResult = goAsync()
                    CoroutineScope(Dispatchers.IO).launch {
                        try {
                            it.notifications.postNotification(
                                title = "Evening Money Check-in (9:00 PM)",
                                message = "Take a minute to log your dinner, transport, or UPI payments today. Keep your ledger clear and accurate!",
                                category = "CHECK_IN",
                                actionType = NotificationHub.ACTION_ADD_EXPENSE,
                                dedupKey = "checkin_9pm_$todayStr",
                            )
                        } catch (_: Exception) {
                        } finally {
                            pendingResult.finish()
                        }
                    }
                }
            }
            NightlyReminderScheduler.ACTION_NIGHTLY_10PM -> {
                NotificationHub.sendNightly10PmWrapUp(context, app?.settings)
                NightlyReminderScheduler.scheduleNightlyAlarms(context)

                app?.let {
                    val pendingResult = goAsync()
                    CoroutineScope(Dispatchers.IO).launch {
                        try {
                            it.notifications.postNotification(
                                title = "Nightly Wealth Wrap-up (10:00 PM)",
                                message = "Review your daily pacing and make sure today's transactions are balanced before sleep.",
                                category = "CHECK_IN",
                                actionType = NotificationHub.ACTION_REVIEW_DAY,
                                dedupKey = "checkin_10pm_$todayStr",
                            )
                        } catch (_: Exception) {
                        } finally {
                            pendingResult.finish()
                        }
                    }
                }
            }
            else -> NightlyReminderScheduler.scheduleNightlyAlarms(context)
        }
    }
}
