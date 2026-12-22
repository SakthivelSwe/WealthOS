package app.privatemoney.security

import android.os.SystemClock
import app.privatemoney.data.AppSettings
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Tracks whether the UI must be hidden behind authentication. Locks on cold start,
 * after [AppSettings.lockTimeoutMs] in background, and after foreground inactivity.
 * Uses the monotonic clock so wall-clock changes cannot extend unlocked windows.
 */
class AppLock(
    private val settings: AppSettings,
    private val now: () -> Long = SystemClock::elapsedRealtime,
) {
    private val _locked = MutableStateFlow(settings.lockEnabled)
    val locked: StateFlow<Boolean> = _locked.asStateFlow()

    private var backgroundedAt: Long? = null
    private var lastActivityAt: Long = now()
    private var suppressNextLockCycle: Boolean = false

    fun onBackground() {
        backgroundedAt = now()
    }

    /** Prevents an unlock prompt activity transition (e.g. OS PIN prompt) from re-locking at 0ms timeout. */
    fun setPromptingAuthentication(active: Boolean) {
        if (active) suppressNextLockCycle = true
    }

    fun onForeground() {
        if (suppressNextLockCycle) {
            suppressNextLockCycle = false
            backgroundedAt = null
            return
        }
        if (settings.lockEnabled) {
            val at = backgroundedAt
            if (at == null || now() - at >= settings.lockTimeoutMs) {
                _locked.value = true
            }
        }
        backgroundedAt = null
    }

    fun onUserInteraction() {
        lastActivityAt = now()
    }

    fun checkIdleTimeout() {
        if (!settings.lockEnabled || _locked.value) return
        val timeout = settings.lockTimeoutMs
        if (timeout > 0L && now() - lastActivityAt >= timeout) {
            _locked.value = true
        }
    }

    fun lockNow() {
        if (settings.lockEnabled) {
            _locked.value = true
        }
    }

    fun unlocked() {
        suppressNextLockCycle = false
        lastActivityAt = now()
        _locked.value = false
    }

    /** Call after the user changes lock settings. */
    fun refresh() {
        if (!settings.lockEnabled) _locked.value = false
    }
}
