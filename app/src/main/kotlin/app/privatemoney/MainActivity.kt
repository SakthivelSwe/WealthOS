package app.privatemoney

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.view.MotionEvent
import android.view.WindowManager
import android.widget.Toast
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.lifecycleScope
import app.privatemoney.notification.NightlyReminderScheduler
import app.privatemoney.notification.NotificationHub
import app.privatemoney.security.BiometricAuth
import app.privatemoney.ui.PmosRoot
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.net.URI

class MainActivity : FragmentActivity() {
    private val app get() = application as App
    private var prompting = false
    private var pendingAction by mutableStateOf<String?>(null)
    private var idleCheckJob: Job? = null

    companion object {
        private const val REQUEST_CODE_NOTIFICATIONS = 1001
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        updateSecureFlag()
        handleNotificationAction(intent)
        handleDeepLinkAuth(intent)

        NightlyReminderScheduler.scheduleNightlyAlarms(this)
        if (app.settings.onboarded) {
            requestNotificationPermissionIfNeeded()
        }

        setContent {
            val locked by app.lock.locked.collectAsState()

            PmosRoot(
                app = app,
                locked = locked,
                onUnlock = ::promptUnlock,
                onSecureFlagChange = ::updateSecureFlag,
                initialAction = pendingAction,
                onActionConsumed = { pendingAction = null },
                onRequireReauth = ::promptReauth,
                onOnboardingCompleted = ::requestNotificationPermissionIfNeeded,
            )
        }
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                ActivityCompat.requestPermissions(
                    this,
                    arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                    REQUEST_CODE_NOTIFICATIONS,
                )
            }
        }
    }

    override fun dispatchTouchEvent(ev: MotionEvent?): Boolean {
        app.lock.onUserInteraction()
        return super.dispatchTouchEvent(ev)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleNotificationAction(intent)
        handleDeepLinkAuth(intent)
    }

    private fun isTrustedAuthUri(uri: android.net.Uri): Boolean {
        if (uri.scheme == "wealthos" && (uri.host == "login-callback" || uri.host == "auth")) {
            return true
        }
        if (uri.scheme.equals("https", ignoreCase = true)) {
            val configuredHost = runCatching { URI(app.settings.supabaseUrl).host }.getOrNull()
            return !configuredHost.isNullOrBlank() && uri.host.equals(configuredHost, ignoreCase = true)
        }
        return false
    }

    private fun handleDeepLinkAuth(intent: Intent?) {
        val uri = intent?.data ?: return
        // Reject unsolicited auth deep links while vault is locked
        if (app.lock.locked.value) {
            Toast.makeText(this, "Unlock WealthOS before completing authentication.", Toast.LENGTH_SHORT).show()
            return
        }
        if (!isTrustedAuthUri(uri)) return

        val fullUrl = uri.toString()
        val previousUserId = app.settings.supabaseUserId
        lifecycleScope.launch(Dispatchers.IO) {
            val email = app.authService.currentUserEmail() ?: app.settings.supabaseUserEmail ?: ""
            val res = app.authService.verifyTokenOrLink(email, fullUrl)
            withContext(Dispatchers.Main) {
                if (res.isSuccess) {
                    val newUserId = res.getOrNull()
                    if (!previousUserId.isNullOrBlank() && previousUserId != newUserId) {
                        // Never silently upload previous user's local ledger into a different user's account
                        Toast.makeText(
                            this@MainActivity,
                            "Account changed. Open Cloud Sync to review or switch local vault.",
                            Toast.LENGTH_LONG,
                        ).show()
                    } else {
                        Toast.makeText(
                            this@MainActivity,
                            "Cloud account authenticated. Open Cloud Sync to synchronize.",
                            Toast.LENGTH_SHORT,
                        ).show()
                    }
                } else {
                    Toast.makeText(
                        this@MainActivity,
                        "Sign-in verification failed: ${res.exceptionOrNull()?.message ?: "Invalid link"}",
                        Toast.LENGTH_LONG,
                    ).show()
                }
            }
        }
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray,
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQUEST_CODE_NOTIFICATIONS && grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            NightlyReminderScheduler.scheduleNightlyAlarms(this)
        }
    }

    private fun handleNotificationAction(intent: Intent?) {
        val action = intent?.getStringExtra(NotificationHub.EXTRA_ACTION)
        if (!action.isNullOrBlank()) {
            pendingAction = action
        }
    }

    fun updateSecureFlag() {
        if (app.settings.blockScreenshots) {
            window.setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE)
        } else {
            window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
    }

    override fun onResume() {
        super.onResume()
        updateSecureFlag()
        app.lock.onUserInteraction()
    }

    override fun onStart() {
        super.onStart()
        app.lock.onForeground()
        if (app.lock.locked.value && BiometricAuth.isAvailable(this)) {
            promptUnlock()
        }
        idleCheckJob?.cancel()
        idleCheckJob = lifecycleScope.launch {
            while (true) {
                delay(10_000L)
                app.lock.checkIdleTimeout()
            }
        }
    }

    override fun onStop() {
        super.onStop()
        idleCheckJob?.cancel()
        idleCheckJob = null
        app.lock.onBackground()
    }

    private fun promptUnlock() {
        if (prompting || !BiometricAuth.isAvailable(this)) return
        prompting = true
        app.lock.setPromptingAuthentication(true)
        BiometricAuth.prompt(this, getString(R.string.unlock_prompt)) { success ->
            prompting = false
            app.lock.setPromptingAuthentication(false)
            if (success) app.lock.unlocked()
        }
    }

    private fun promptReauth(reason: String, onVerified: (Boolean) -> Unit) {
        if (BiometricAuth.isAvailable(this)) {
            app.lock.setPromptingAuthentication(true)
            BiometricAuth.prompt(this, reason) { success ->
                app.lock.setPromptingAuthentication(false)
                onVerified(success)
            }
            return
        }
        val input = android.widget.EditText(this).apply {
            hint = "Type CONFIRM to proceed"
            inputType = android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS
        }
        android.app.AlertDialog.Builder(this)
            .setTitle("Security Confirmation")
            .setMessage("Device biometrics are unavailable.\n$reason\n\nType CONFIRM below to authorize.")
            .setView(input)
            .setCancelable(true)
            .setOnCancelListener { onVerified(false) }
            .setNegativeButton("Cancel") { d, _ ->
                d.dismiss()
                onVerified(false)
            }
            .setPositiveButton("Verify") { d, _ ->
                val ok = input.text?.toString()?.trim()?.equals("CONFIRM", ignoreCase = false) == true
                d.dismiss()
                if (!ok) {
                    Toast.makeText(this, "Confirmation phrase mismatch. Action cancelled.", Toast.LENGTH_SHORT).show()
                }
                onVerified(ok)
            }
            .show()
    }
}
