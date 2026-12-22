package app.privatemoney.notification

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log

/**
 * Ensures nightly reminders remain scheduled across phone reboots,
 * app updates, and system time changes.
 */
class BootReceiver : BroadcastReceiver() {

    private companion object {
        val ALLOWED_ACTIONS = setOf(
            Intent.ACTION_BOOT_COMPLETED,
            Intent.ACTION_MY_PACKAGE_REPLACED,
            Intent.ACTION_TIME_CHANGED,
            Intent.ACTION_TIMEZONE_CHANGED,
        )
    }

    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        if (action !in ALLOWED_ACTIONS) return
        Log.i("WealthOS", "BootReceiver re-arming scheduled reminders for action: $action")
        NightlyReminderScheduler.scheduleNightlyAlarms(context)
    }
}
