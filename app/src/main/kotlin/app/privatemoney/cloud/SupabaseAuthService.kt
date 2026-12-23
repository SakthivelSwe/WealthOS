package app.privatemoney.cloud

import android.content.Context
import app.privatemoney.data.AppSettings
import io.github.jan.supabase.SupabaseClient
import io.github.jan.supabase.createSupabaseClient
import io.github.jan.supabase.gotrue.Auth
import io.github.jan.supabase.gotrue.OtpType
import io.github.jan.supabase.gotrue.auth
import io.github.jan.supabase.gotrue.providers.builtin.OTP
import io.github.jan.supabase.storage.Storage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * Manages Supabase GoTrue authentication for Android, matching WealthOS Web OTP flow.
 */
class SupabaseAuthService(
    private val context: Context,
    private val settings: AppSettings = AppSettings(context),
) {

    @Volatile
    private var clientInstance: SupabaseClient? = null
    private var cachedKey: String = ""
    private var cachedUrl: String = ""

    @Synchronized
    fun getClient(): SupabaseClient {
        val url = settings.supabaseUrl.ifBlank { AppSettings.DEFAULT_SUPABASE_URL }
        val anonKey = settings.supabaseAnonKey

        if (anonKey.isBlank()) {
            throw IllegalStateException("Supabase Publishable Anon Key is required. Please configure it in Settings.")
        }

        if (clientInstance == null || cachedKey != anonKey || cachedUrl != url) {
            cachedKey = anonKey
            cachedUrl = url
            clientInstance = createSupabaseClient(
                supabaseUrl = url,
                supabaseKey = anonKey,
            ) {
                install(Auth)
                install(Storage)
            }
        }
        return clientInstance!!
    }

    suspend fun sendEmailOtp(
        email: String,
        redirectUrl: String = "wealthos://login-callback",
    ): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            val cleanEmail = email.trim()
            if (!cleanEmail.contains("@") || !cleanEmail.contains(".")) {
                throw IllegalArgumentException("Please enter a valid email address.")
            }
            val client = getClient()
            client.auth.signInWith(OTP, redirectUrl = redirectUrl) {
                this.email = cleanEmail
            }
        }
    }

    suspend fun verifyEmailOtp(email: String, token: String): Result<String> = withContext(Dispatchers.IO) {
        runCatching {
            val cleanEmail = email.trim()
            val cleanToken = token.trim()
            if (cleanToken.length < 6) {
                throw IllegalArgumentException("Please enter the complete verification code or link.")
            }
            val client = getClient()
            try {
                client.auth.verifyEmailOtp(
                    type = OtpType.Email.EMAIL,
                    email = cleanEmail,
                    token = cleanToken,
                )
            } catch (e: Exception) {
                // Fallback to MAGIC_LINK OTP type if EMAIL type fails
                client.auth.verifyEmailOtp(
                    type = OtpType.Email.MAGIC_LINK,
                    email = cleanEmail,
                    token = cleanToken,
                )
            }

            persistAuthenticatedSession(cleanEmail)
        }
    }

    suspend fun verifyTokenOrLink(email: String, input: String): Result<String> = withContext(Dispatchers.IO) {
        runCatching {
            val cleanEmail = email.trim()
            val trimmed = input.trim()

            if (trimmed.isBlank()) {
                throw IllegalArgumentException("Verification code or link cannot be blank.")
            }

            val client = getClient()

            // Case 1: Pure 6-digit OTP code
            if (trimmed.length == 6 && trimmed.all { it.isDigit() }) {
                return@runCatching verifyEmailOtp(cleanEmail, trimmed).getOrThrow()
            }

            // Case 2: URL containing #access_token=... (e.g. copied from browser address bar)
            if (trimmed.contains("access_token=")) {
                val tokenRegex = "access_token=([^&]+)".toRegex()
                val refreshRegex = "refresh_token=([^&]+)".toRegex()
                val accessToken = tokenRegex.find(trimmed)?.groupValues?.get(1)
                    ?: throw IllegalArgumentException("Could not find access_token in link.")
                val refreshToken = refreshRegex.find(trimmed)?.groupValues?.get(1) ?: ""

                client.auth.importAuthToken(accessToken, refreshToken, autoRefresh = true, retrieveUser = true)
                return@runCatching persistAuthenticatedSession(cleanEmail)
            }

            // Case 3: Direct Supabase verification URL from email (contains /auth/v1/verify or token=)
            if (trimmed.startsWith("http://") || trimmed.startsWith("https://") || trimmed.startsWith("wealthos://")) {
                val tokenRegex = "[?&]token=([^&]+)".toRegex()
                val typeRegex = "[?&]type=([^&]+)".toRegex()
                val tokenMatch = tokenRegex.find(trimmed)?.groupValues?.get(1)
                val typeMatch = typeRegex.find(trimmed)?.groupValues?.get(1) ?: "magiclink"

                if (tokenMatch != null) {
                    val otpType = if (typeMatch.equals("email", ignoreCase = true)) OtpType.Email.EMAIL else OtpType.Email.MAGIC_LINK
                    try {
                        client.auth.verifyEmailOtp(
                            type = otpType,
                            email = cleanEmail,
                            token = tokenMatch,
                        )
                        return@runCatching persistAuthenticatedSession(cleanEmail)
                    } catch (_: Exception) {
                        // If direct API verify fails with token hash, follow HTTP redirect to extract session
                        resolveSessionFromHttpVerification(trimmed, client)
                        return@runCatching persistAuthenticatedSession(cleanEmail)
                    }
                } else {
                    resolveSessionFromHttpVerification(trimmed, client)
                    return@runCatching persistAuthenticatedSession(cleanEmail)
                }
            }

            // Case 4: Raw token / hash pasted directly
            try {
                client.auth.verifyEmailOtp(type = OtpType.Email.EMAIL, email = cleanEmail, token = trimmed)
            } catch (_: Exception) {
                client.auth.verifyEmailOtp(type = OtpType.Email.MAGIC_LINK, email = cleanEmail, token = trimmed)
            }
            persistAuthenticatedSession(cleanEmail)
        }
    }

    suspend fun signInWithPassword(email: String, password: String): Result<String> = withContext(Dispatchers.IO) {
        runCatching {
            val cleanEmail = email.trim()
            if (!cleanEmail.contains("@") || !cleanEmail.contains(".")) {
                throw IllegalArgumentException("Please enter a valid email address.")
            }
            if (password.isBlank()) {
                throw IllegalArgumentException("Password cannot be blank.")
            }
            val client = getClient()
            client.auth.signInWith(io.github.jan.supabase.gotrue.providers.builtin.Email) {
                this.email = cleanEmail
                this.password = password
            }
            persistAuthenticatedSession(cleanEmail)
        }
    }

    suspend fun signUpWithPassword(email: String, password: String): Result<String> = withContext(Dispatchers.IO) {
        runCatching {
            val cleanEmail = email.trim()
            if (!cleanEmail.contains("@") || !cleanEmail.contains(".")) {
                throw IllegalArgumentException("Please enter a valid email address.")
            }
            if (password.length < 6) {
                throw IllegalArgumentException("Password must be at least 6 characters.")
            }
            val client = getClient()
            client.auth.signUpWith(io.github.jan.supabase.gotrue.providers.builtin.Email) {
                this.email = cleanEmail
                this.password = password
            }
            persistAuthenticatedSession(cleanEmail)
        }
    }

    private suspend fun resolveSessionFromHttpVerification(urlStr: String, client: SupabaseClient) = withContext(Dispatchers.IO) {
        val url = java.net.URL(urlStr)
        val configuredHost = runCatching { java.net.URI(settings.supabaseUrl).host }.getOrNull()
        if (!url.protocol.equals("https", ignoreCase = true) || configuredHost.isNullOrBlank() || !url.host.equals(configuredHost, ignoreCase = true)) {
            throw SecurityException("Untrusted verification URL host.")
        }
        val conn = (url.openConnection() as java.net.HttpURLConnection).apply {
            instanceFollowRedirects = false
            requestMethod = "GET"
            setRequestProperty("User-Agent", "WealthOS-Android/3.0")
            connectTimeout = 12000
            readTimeout = 12000
        }
        val location = try {
            conn.connect()
            conn.getHeaderField("Location") ?: ""
        } finally {
            conn.disconnect()
        }

        if (location.contains("error_description=")) {
            val errorDesc = "[?&#]error_description=([^&]+)".toRegex().find(location)?.groupValues?.get(1)
            val decoded = java.net.URLDecoder.decode(errorDesc ?: "Verification failed", "UTF-8")
            throw IllegalStateException(decoded)
        }

        if (location.contains("access_token=")) {
            val tokenRegex = "access_token=([^&]+)".toRegex()
            val refreshRegex = "refresh_token=([^&]+)".toRegex()
            val accessToken = tokenRegex.find(location)?.groupValues?.get(1)
                ?: throw IllegalStateException("No access token found in redirect.")
            val refreshToken = refreshRegex.find(location)?.groupValues?.get(1) ?: ""
            client.auth.importAuthToken(accessToken, refreshToken, autoRefresh = true, retrieveUser = true)
            return@withContext
        }

        throw IllegalStateException("Sign-in link is invalid or already used. Please request a new link.")
    }

    private suspend fun persistAuthenticatedSession(fallbackEmail: String): String {
        val client = getClient()
        val session = client.auth.currentSessionOrNull()
            ?: throw IllegalStateException("Authentication failed: No active session received.")
        val user = client.auth.currentUserOrNull()
            ?: throw IllegalStateException("Authentication failed: User details missing.")

        val userId = user.id
        val userEmail = user.email ?: fallbackEmail
        val accessToken = session.accessToken
        val refreshToken = session.refreshToken

        settings.supabaseUserId = userId
        settings.supabaseUserEmail = userEmail
        settings.supabaseAccessToken = accessToken
        if (refreshToken.isNotBlank()) {
            settings.supabaseRefreshToken = refreshToken
        }

        return userId
    }

    /** Refreshes expired Supabase access JWT using the Keystore-wrapped refresh token. */
    suspend fun refreshSessionIfNeeded(): Boolean = withContext(Dispatchers.IO) {
        val refreshToken = settings.supabaseRefreshToken?.takeIf { it.isNotBlank() } ?: return@withContext false
        val baseUrl = settings.supabaseUrl.ifBlank { AppSettings.DEFAULT_SUPABASE_URL }.trimEnd('/')
        val anonKey = settings.supabaseAnonKey.takeIf { it.isNotBlank() } ?: return@withContext false
        runCatching {
            val url = java.net.URL("$baseUrl/auth/v1/token?grant_type=refresh_token")
            val conn = (url.openConnection() as java.net.HttpURLConnection).apply {
                requestMethod = "POST"
                doOutput = true
                setRequestProperty("apikey", anonKey)
                setRequestProperty("Content-Type", "application/json")
                connectTimeout = 12000
                readTimeout = 12000
            }
            try {
                val payload = org.json.JSONObject().put("refresh_token", refreshToken).toString()
                conn.outputStream.use { it.write(payload.toByteArray(Charsets.UTF_8)) }
                if (conn.responseCode !in 200..299) return@withContext false
                val body = conn.inputStream.bufferedReader().use { it.readText() }
                val json = org.json.JSONObject(body)
                val newAccess = json.optString("access_token")
                val newRefresh = json.optString("refresh_token")
                if (newAccess.isBlank()) return@withContext false
                settings.supabaseAccessToken = newAccess
                if (newRefresh.isNotBlank()) {
                    settings.supabaseRefreshToken = newRefresh
                }
                true
            } finally {
                conn.disconnect()
            }
        }.getOrDefault(false)
    }

    suspend fun signOut(clearLocalVaultDb: app.privatemoney.data.local.AppDatabase? = null): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            try {
                clientInstance?.auth?.signOut()
            } catch (_: Exception) {}
            clientInstance = null

            settings.clearAuthAndCloudState()
            if (clearLocalVaultDb != null) {
                clearLocalVaultDb.clearAllTables()
                java.io.File(context.filesDir, "backups").deleteRecursively()
            }
        }
    }

    /** Calls the authenticated delete-account Edge Function, then wipes local encrypted database & keys. */
    suspend fun deleteCloudAndLocalAccount(db: app.privatemoney.data.local.AppDatabase, keyProvider: app.privatemoney.security.DatabaseKeyProvider): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            val token = settings.supabaseAccessToken
            val baseUrl = settings.supabaseUrl.ifBlank { AppSettings.DEFAULT_SUPABASE_URL }.trimEnd('/')
            val anonKey = settings.supabaseAnonKey
            if (!token.isNullOrBlank() && anonKey.isNotBlank()) {
                val url = java.net.URL("$baseUrl/functions/v1/delete-account")
                val conn = (url.openConnection() as java.net.HttpURLConnection).apply {
                    requestMethod = "POST"
                    doOutput = true
                    setRequestProperty("apikey", anonKey)
                    setRequestProperty("Authorization", "Bearer $token")
                    setRequestProperty("Content-Type", "application/json")
                    connectTimeout = 15000
                    readTimeout = 30000
                }
                try {
                    conn.outputStream.use { it.write("""{"confirm":"DELETE_MY_ACCOUNT"}""".toByteArray(Charsets.UTF_8)) }
                    if (conn.responseCode !in 200..299) {
                        val err = conn.errorStream?.bufferedReader()?.use { it.readText() } ?: "HTTP ${conn.responseCode}"
                        throw IllegalStateException("Cloud account deletion failed: $err")
                    }
                } finally {
                    conn.disconnect()
                }
            }
            try {
                clientInstance?.auth?.signOut()
            } catch (_: Exception) {}
            clientInstance = null
            db.clearAllTables()
            java.io.File(context.filesDir, "backups").deleteRecursively()
            java.io.File(context.cacheDir, "exports").deleteRecursively()
            keyProvider.destroy()
            settings.resetAllPreferences()
        }
    }

    fun isLoggedIn(): Boolean {
        return !settings.supabaseUserId.isNullOrBlank() && !settings.supabaseAccessToken.isNullOrBlank()
    }

    fun currentUserEmail(): String? = settings.supabaseUserEmail

    fun currentUserId(): String? = settings.supabaseUserId

    fun currentAccessToken(): String? = settings.supabaseAccessToken
}
