package app.privatemoney.cloud

import android.content.Context
import androidx.room.withTransaction
import app.privatemoney.data.AppSettings
import app.privatemoney.data.local.*
import app.privatemoney.domain.model.Currency
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

enum class SyncStatus {
    SYNCED,
    PENDING,
    OFFLINE,
    FAILED,
    CONFLICT_DETECTED,
}

data class SyncResult(
    val isSuccess: Boolean,
    val accountsPulled: Int = 0,
    val txnsPulled: Int = 0,
    val accountsPushed: Int = 0,
    val txnsPushed: Int = 0,
    val errorMessage: String? = null,
    val status: SyncStatus = if (isSuccess) SyncStatus.SYNCED else SyncStatus.FAILED,
    val conflictCount: Int = 0,
    val failedTables: List<String> = emptyList(),
    val recordsUpdated: Int = 0,
)

/**
 * Bidirectional Cloud Sync Engine between Android Room (SQLCipher) and Supabase PostgreSQL.
 *
 * V2.1 Guarantees:
 * - Paginated pulls & chunked pushes (supports ledgers > 1,000+ rows).
 * - Deterministic Last-Write-Wins (LWW by `updated_at` epoch millis) + conflict detection.
 * - Tombstone propagation (`deleted_at`) both ways, including cleaning remote journal legs on deleted txns.
 * - Syncs ALL V2.1 entities (`salary_cycles`, `user_settings`, `user_financial_profiles`,
 *   `life_event_dates`, `life_event_funding_scenarios`, `life_event_attachments`,
 *   `user_net_worth_valuations`, `user_reconciliation_sessions`, plus v2 account/category/txn/recurring columns).
 * - Honest partial-failure & offline status reporting; automatic 1x JWT refresh on HTTP 401.
 */
class SupabaseSyncService(
    private val context: Context,
    private val db: AppDatabase,
    private val settings: AppSettings = AppSettings(context),
) {
    private class UnauthorizedException(message: String) : IllegalStateException(message)

    suspend fun syncAll(): SyncResult = withContext(Dispatchers.IO) {
        val url = settings.supabaseUrl.ifBlank { AppSettings.DEFAULT_SUPABASE_URL }.trimEnd('/')
        val anonKey = settings.supabaseAnonKey
        val userId = settings.supabaseUserId
        var token = settings.supabaseAccessToken

        if (userId.isNullOrBlank() || token.isNullOrBlank()) {
            val res = SyncResult(
                isSuccess = false,
                status = SyncStatus.FAILED,
                errorMessage = "Please sign in with your email to sync.",
            )
            persistSyncState(res)
            return@withContext res
        }
        if (anonKey.isBlank()) {
            val res = SyncResult(
                isSuccess = false,
                status = SyncStatus.FAILED,
                errorMessage = "Supabase Anon Key is missing.",
            )
            persistSyncState(res)
            return@withContext res
        }
        if (!url.startsWith("https://")) {
            val res = SyncResult(
                isSuccess = false,
                status = SyncStatus.FAILED,
                errorMessage = "Supabase URL must use HTTPS.",
            )
            persistSyncState(res)
            return@withContext res
        }

        return@withContext try {
            executeSyncCycle(url, anonKey, token, userId)
        } catch (_: UnauthorizedException) {
            val refreshed = runCatching { SupabaseAuthService(context, settings).refreshSessionIfNeeded() }.getOrDefault(false)
            token = settings.supabaseAccessToken
            if (refreshed && !token.isNullOrBlank()) {
                runCatching { executeSyncCycle(url, anonKey, token!!, userId) }
                    .getOrElse { ex -> buildErrorResult(ex) }
            } else {
                val res = SyncResult(
                    isSuccess = false,
                    status = SyncStatus.FAILED,
                    errorMessage = "Cloud session expired. Please sign in again.",
                )
                persistSyncState(res)
                res
            }
        } catch (ex: Exception) {
            buildErrorResult(ex)
        }
    }

    private fun buildErrorResult(e: Throwable): SyncResult {
        val isOffline = e is IOException ||
            e.message?.contains("Unable to resolve host", ignoreCase = true) == true ||
            e.message?.contains("timeout", ignoreCase = true) == true ||
            e.message?.contains("Failed to connect", ignoreCase = true) == true
        val status = if (isOffline) SyncStatus.OFFLINE else SyncStatus.FAILED
        val msg = when {
            isOffline -> "Offline — local changes saved on device and will sync when back online."
            e.message?.contains("401") == true -> "Cloud session expired. Please sign in again."
            else -> e.message ?: "Sync failed"
        }
        val res = SyncResult(isSuccess = false, status = status, errorMessage = msg)
        persistSyncState(res)
        return res
    }

    private fun persistSyncState(res: SyncResult) {
        if (res.isSuccess && res.failedTables.isEmpty()) {
            settings.lastSyncTimestamp = System.currentTimeMillis()
        }
        settings.lastSyncStatus = res.status.name
        settings.lastSyncConflictCount = res.conflictCount
        settings.lastSyncFailedTables = res.failedTables.joinToString(", ").ifBlank { null }
        settings.lastSyncError = res.errorMessage
    }

    private suspend fun executeSyncCycle(
        baseUrl: String,
        anonKey: String,
        token: String,
        userId: String,
    ): SyncResult {
        val failedTables = mutableListOf<String>()
        var conflictCount = 0
        val lastSync = settings.lastSyncTimestamp

        // STEP 1: Pull remote core entities (including tombstones so deletions propagate)
        val categoriesJson = httpGetPaged("$baseUrl/rest/v1/user_categories?user_id=eq.$userId&order=sort_order.asc", anonKey, token)
        val accountsJson = httpGetPaged("$baseUrl/rest/v1/user_accounts?user_id=eq.$userId&order=created_at.asc", anonKey, token)
        val txnsJson = httpGetPaged("$baseUrl/rest/v1/user_transactions?user_id=eq.$userId&order=created_at.asc", anonKey, token)
        val journalJson = httpGetPaged("$baseUrl/rest/v1/user_journal_entries?user_id=eq.$userId&order=row_id.asc", anonKey, token)
        val goalsJson = httpGetPaged("$baseUrl/rest/v1/user_goals?user_id=eq.$userId", anonKey, token)
        val debtsJson = httpGetPaged("$baseUrl/rest/v1/user_debts?user_id=eq.$userId", anonKey, token)
        val chitsJson = httpGetPaged("$baseUrl/rest/v1/user_chit_funds?user_id=eq.$userId", anonKey, token)
        val recurringJson = httpGetPaged("$baseUrl/rest/v1/user_recurring_transactions?user_id=eq.$userId", anonKey, token)

        val now = System.currentTimeMillis()
        val remoteAccountUpdated = mutableMapOf<String, Long>()
        val remoteCategoryUpdated = mutableMapOf<String, Long>()
        val remoteTxnUpdated = mutableMapOf<String, Long>()
        val remoteGoalUpdated = mutableMapOf<String, Long>()
        val remoteDebtUpdated = mutableMapOf<String, Long>()
        val remoteChitUpdated = mutableMapOf<String, Long>()
        val remoteRecurringUpdated = mutableMapOf<String, Long>()

        val categoryEntities = parseCategories(categoriesJson, now).also { list ->
            list.forEach { remoteCategoryUpdated[it.id] = it.updatedAt }
        }
        val accountEntities = parseAccounts(accountsJson, now).also { list ->
            list.forEach { remoteAccountUpdated[it.id] = it.updatedAt }
        }
        val txnEntities = parseTxns(txnsJson, now).also { list ->
            list.forEach { remoteTxnUpdated[it.id] = it.updatedAt }
        }
        val journalEntities = parseJournalEntries(journalJson)
        val goalEntities = parseGoals(goalsJson, now).also { list ->
            list.forEach { remoteGoalUpdated[it.id] = it.updatedAt }
        }
        val debtEntities = parseDebts(debtsJson, now).also { list ->
            list.forEach { remoteDebtUpdated[it.id] = it.updatedAt }
        }
        val chitEntities = parseChits(chitsJson, now).also { list ->
            list.forEach { remoteChitUpdated[it.id] = it.updatedAt }
        }
        val recurringEntities = parseRecurring(recurringJson, now).also { list ->
            list.forEach { remoteRecurringUpdated[it.id] = it.updatedAt }
        }

        val entriesByTxn = journalEntities.groupBy { it.txnId }
        var pulledNewTxns = 0
        var updatedRecords = 0

        db.withTransaction {
            // Merge categories (LWW by updated_at)
            val localCats = db.categoryDao().getAllForBackup().associateBy { it.id }
            val catsToInsert = mutableListOf<CategoryEntity>()
            val catsToUpdate = mutableListOf<CategoryEntity>()
            for (rc in categoryEntities) {
                val lc = localCats[rc.id]
                if (lc == null) {
                    catsToInsert.add(rc)
                } else if (rc.updatedAt > lc.updatedAt) {
                    if (lastSync > 0L && lc.updatedAt > lastSync) conflictCount++
                    catsToUpdate.add(rc)
                }
            }
            if (catsToInsert.isNotEmpty()) db.categoryDao().insertAll(catsToInsert)
            if (catsToUpdate.isNotEmpty()) {
                db.categoryDao().upsertAll(catsToUpdate)
                updatedRecords += catsToUpdate.size
            }

            // Merge accounts (LWW)
            val localAccts = db.accountDao().getAllForBackup().associateBy { it.id }
            val acctsToInsert = mutableListOf<AccountEntity>()
            val acctsToUpdate = mutableListOf<AccountEntity>()
            for (ra in accountEntities) {
                val la = localAccts[ra.id]
                if (la == null) {
                    acctsToInsert.add(ra)
                } else if (ra.updatedAt > la.updatedAt) {
                    if (lastSync > 0L && la.updatedAt > lastSync) conflictCount++
                    acctsToUpdate.add(ra)
                }
            }
            if (acctsToInsert.isNotEmpty()) db.accountDao().restoreAccounts(acctsToInsert)
            if (acctsToUpdate.isNotEmpty()) {
                db.accountDao().upsertAll(acctsToUpdate)
                updatedRecords += acctsToUpdate.size
            }

            // Merge transactions (insert balanced new txns; update newer remote txns via @Update to protect journal CASCADE)
            val localTxns = db.ledgerDao().getAllIncludingDeletedForBackup().associateBy { it.id }
            val txnsToInsert = mutableListOf<TxnEntity>()
            val txnsToUpdate = mutableListOf<TxnEntity>()
            for (rt in txnEntities) {
                if (rt.id.isBlank()) continue
                val lt = localTxns[rt.id]
                if (lt == null) {
                    val legs = entriesByTxn[rt.id].orEmpty()
                    if (rt.deletedAt != null || (legs.isNotEmpty() && legs.sumOf { it.amountMinor } == 0L)) {
                        txnsToInsert.add(rt)
                    }
                } else if (rt.updatedAt > lt.updatedAt) {
                    if (lastSync > 0L && lt.updatedAt > lastSync) conflictCount++
                    txnsToUpdate.add(rt)
                }
            }
            val newTxnIds = txnsToInsert.map { it.id }.toSet()
            val newEntries = journalEntities.filter { newTxnIds.contains(it.txnId) }
            if (txnsToInsert.isNotEmpty()) {
                db.ledgerDao().restoreTxns(txnsToInsert)
                pulledNewTxns = txnsToInsert.size
            }
            if (newEntries.isNotEmpty()) {
                db.ledgerDao().restoreEntries(newEntries)
            }
            if (txnsToUpdate.isNotEmpty()) {
                db.ledgerDao().updateTxns(txnsToUpdate)
                // Also ensure updated non-deleted txns have matching journal entries if remote legs exist
                for (ut in txnsToUpdate) {
                    if (ut.deletedAt == null) {
                        val remoteLegs = entriesByTxn[ut.id].orEmpty()
                        if (remoteLegs.isNotEmpty() && remoteLegs.sumOf { it.amountMinor } == 0L) {
                            db.ledgerDao().deleteEntriesForTxn(ut.id)
                            db.ledgerDao().insertEntries(remoteLegs)
                        }
                    }
                }
                updatedRecords += txnsToUpdate.size
            }

            // Goals
            val localGoals = db.goalDao().getAllForBackup().associateBy { it.id }
            val goalsNew = goalEntities.filter { it.id !in localGoals }
            val goalsUpd = goalEntities.filter { rg ->
                val lg = localGoals[rg.id]
                if (lg != null && rg.updatedAt > lg.updatedAt) {
                    if (lastSync > 0L && lg.updatedAt > lastSync) conflictCount++
                    true
                } else false
            }
            if (goalsNew.isNotEmpty()) db.goalDao().restoreGoals(goalsNew)
            if (goalsUpd.isNotEmpty()) {
                db.goalDao().upsertAll(goalsUpd)
                updatedRecords += goalsUpd.size
            }

            // Debts
            val localDebts = db.debtDao().getAllForBackup().associateBy { it.id }
            val debtsNew = debtEntities.filter { it.id !in localDebts }
            val debtsUpd = debtEntities.filter { rd ->
                val ld = localDebts[rd.id]
                if (ld != null && rd.updatedAt > ld.updatedAt) {
                    if (lastSync > 0L && ld.updatedAt > lastSync) conflictCount++
                    true
                } else false
            }
            if (debtsNew.isNotEmpty()) db.debtDao().restoreDebts(debtsNew)
            if (debtsUpd.isNotEmpty()) {
                db.debtDao().upsertAll(debtsUpd)
                updatedRecords += debtsUpd.size
            }

            // Chit Funds
            val localChits = db.chitFundDao().getAllForBackup().associateBy { it.id }
            val chitsNew = chitEntities.filter { it.id !in localChits }
            val chitsUpd = chitEntities.filter { rc ->
                val lc = localChits[rc.id]
                if (lc != null && rc.updatedAt > lc.updatedAt) {
                    if (lastSync > 0L && lc.updatedAt > lastSync) conflictCount++
                    true
                } else false
            }
            if (chitsNew.isNotEmpty()) db.chitFundDao().restoreChitFunds(chitsNew)
            if (chitsUpd.isNotEmpty()) {
                db.chitFundDao().upsertAll(chitsUpd)
                updatedRecords += chitsUpd.size
            }

            // Recurring Transactions
            val localRec = db.recurringTxnDao().getAllForBackup().associateBy { it.id }
            val recNew = recurringEntities.filter { it.id !in localRec }
            val recUpd = recurringEntities.filter { rr ->
                val lr = localRec[rr.id]
                if (lr != null && rr.updatedAt > lr.updatedAt) {
                    if (lastSync > 0L && lr.updatedAt > lastSync) conflictCount++
                    true
                } else false
            }
            if (recNew.isNotEmpty()) db.recurringTxnDao().restoreRecurringTxns(recNew)
            if (recUpd.isNotEmpty()) {
                db.recurringTxnDao().upsertAll(recUpd)
                updatedRecords += recUpd.size
            }
        }

        // STEP 1B: Pull V2.1 & Life Events tables safely (track failures rather than hiding them)
        val remoteCycleIds = pullSalaryCycles(baseUrl, anonKey, token, userId, failedTables)
        val remoteValuationUpdated = pullNetWorthValuations(baseUrl, anonKey, token, userId, failedTables, lastSync) { conflictCount += it }
        val remoteSessionUpdated = pullReconciliationSessions(baseUrl, anonKey, token, userId, failedTables, lastSync) { conflictCount += it }
        pullUserSettings(baseUrl, anonKey, token, userId, failedTables)
        pullUserFinancialProfile(baseUrl, anonKey, token, userId, failedTables)
        pullLifeEventsFromSupabase(baseUrl, anonKey, token, userId, failedTables, lastSync) { conflictCount += it }

        // STEP 2: Push newer / new local records cleanly in chunks
        var pushedAccountsCount = 0
        var pushedTxnsCount = 0

        val allAccts = db.accountDao().getAllForBackup()
        val acctsToPush = allAccts.filter { a ->
            val rUpd = remoteAccountUpdated[a.id]
            rUpd == null || a.updatedAt > rUpd
        }
        if (acctsToPush.isNotEmpty()) {
            val arr = JSONArray().apply {
                acctsToPush.forEach { a -> put(accountToJson(a, userId)) }
            }
            if (safeUpsertChunked("$baseUrl/rest/v1/user_accounts", anonKey, token, arr, "user_accounts", failedTables)) {
                pushedAccountsCount = acctsToPush.size
            }
        }

        val allCats = db.categoryDao().getAllForBackup()
        val catsToPush = allCats.filter { c ->
            val rUpd = remoteCategoryUpdated[c.id]
            rUpd == null || c.updatedAt > rUpd
        }
        if (catsToPush.isNotEmpty()) {
            val arr = JSONArray().apply { catsToPush.forEach { c -> put(categoryToJson(c, userId)) } }
            safeUpsertChunked("$baseUrl/rest/v1/user_categories", anonKey, token, arr, "user_categories", failedTables)
        }

        val allTxns = db.ledgerDao().getAllIncludingDeletedForBackup()
        val txnsToPush = allTxns.filter { t ->
            val rUpd = remoteTxnUpdated[t.id]
            rUpd == null || t.updatedAt > rUpd
        }
        if (txnsToPush.isNotEmpty()) {
            val arr = JSONArray().apply { txnsToPush.forEach { t -> put(txnToJson(t, userId)) } }
            if (safeUpsertChunked("$baseUrl/rest/v1/user_transactions", anonKey, token, arr, "user_transactions", failedTables)) {
                pushedTxnsCount = txnsToPush.size
            }
        }

        // Remove remote journal entries for soft-deleted transactions & push missing journal entries for active txns
        val deletedTxnIds = allTxns.filter { it.deletedAt != null }.map { it.id }
        for (chunk in deletedTxnIds.chunked(100)) {
            val inList = chunk.joinToString(",")
            runCatching {
                httpDelete("$baseUrl/rest/v1/user_journal_entries?user_id=eq.$userId&txn_id=in.($inList)", anonKey, token)
            }.onFailure { failedTables.add("user_journal_entries(delete)") }
        }

        val remoteJournalKeys = runCatching {
            val existingJ = httpGetPaged("$baseUrl/rest/v1/user_journal_entries?select=txn_id&user_id=eq.$userId", anonKey, token)
            (0 until existingJ.length()).map { existingJ.getJSONObject(it).optString("txn_id") }.toSet()
        }.getOrElse {
            failedTables.add("user_journal_entries")
            emptySet()
        }
        val activeEntries = db.ledgerDao().getAllEntriesForBackup()
            .filter { !remoteJournalKeys.contains(it.txnId) }
        if (activeEntries.isNotEmpty()) {
            val arr = JSONArray().apply {
                activeEntries.forEach { j ->
                    put(
                        JSONObject().apply {
                            put("txn_id", j.txnId)
                            put("user_id", userId)
                            put("account_id", j.accountId ?: JSONObject.NULL)
                            put("category_id", j.categoryId ?: JSONObject.NULL)
                            put("amount_minor", j.amountMinor)
                        }
                    )
                }
            }
            safeInsertChunked("$baseUrl/rest/v1/user_journal_entries", anonKey, token, arr, "user_journal_entries", failedTables)
        }

        val goalsToPush = db.goalDao().getAllForBackup().filter { it.updatedAt > (remoteGoalUpdated[it.id] ?: -1L) }
        if (goalsToPush.isNotEmpty()) {
            val arr = JSONArray().apply { goalsToPush.forEach { put(goalToJson(it, userId)) } }
            safeUpsertChunked("$baseUrl/rest/v1/user_goals", anonKey, token, arr, "user_goals", failedTables)
        }

        val debtsToPush = db.debtDao().getAllForBackup().filter { it.updatedAt > (remoteDebtUpdated[it.id] ?: -1L) }
        if (debtsToPush.isNotEmpty()) {
            val arr = JSONArray().apply { debtsToPush.forEach { put(debtToJson(it, userId)) } }
            safeUpsertChunked("$baseUrl/rest/v1/user_debts", anonKey, token, arr, "user_debts", failedTables)
        }

        val chitsToPush = db.chitFundDao().getAllForBackup().filter { it.updatedAt > (remoteChitUpdated[it.id] ?: -1L) }
        if (chitsToPush.isNotEmpty()) {
            val arr = JSONArray().apply { chitsToPush.forEach { put(chitToJson(it, userId)) } }
            safeUpsertChunked("$baseUrl/rest/v1/user_chit_funds", anonKey, token, arr, "user_chit_funds", failedTables)
        }

        val recurringToPush = db.recurringTxnDao().getAllForBackup().filter { it.updatedAt > (remoteRecurringUpdated[it.id] ?: -1L) }
        if (recurringToPush.isNotEmpty()) {
            val arr = JSONArray().apply { recurringToPush.forEach { put(recurringToJson(it, userId)) } }
            safeUpsertChunked("$baseUrl/rest/v1/user_recurring_transactions", anonKey, token, arr, "user_recurring_transactions", failedTables)
        }

        pushSalaryCycles(baseUrl, anonKey, token, userId, remoteCycleIds, failedTables)
        pushNetWorthValuations(baseUrl, anonKey, token, userId, remoteValuationUpdated, failedTables)
        pushReconciliationSessions(baseUrl, anonKey, token, userId, remoteSessionUpdated, failedTables)
        pushUserSettings(baseUrl, anonKey, token, userId, failedTables)
        pushUserFinancialProfile(baseUrl, anonKey, token, userId, failedTables)
        pushLifeEventsToSupabase(baseUrl, anonKey, token, userId, failedTables)

        val uniqueFailures = failedTables.distinct()
        val finalStatus = when {
            uniqueFailures.isNotEmpty() -> SyncStatus.FAILED
            conflictCount > 0 -> SyncStatus.CONFLICT_DETECTED
            else -> SyncStatus.SYNCED
        }
        val errMsg = if (uniqueFailures.isNotEmpty()) {
            "Partial sync failure on: ${uniqueFailures.joinToString(", ")}"
        } else null

        val result = SyncResult(
            isSuccess = uniqueFailures.isEmpty(),
            accountsPulled = accountEntities.size,
            txnsPulled = pulledNewTxns,
            accountsPushed = pushedAccountsCount,
            txnsPushed = pushedTxnsCount,
            errorMessage = errMsg,
            status = finalStatus,
            conflictCount = conflictCount,
            failedTables = uniqueFailures,
            recordsUpdated = updatedRecords,
        )
        persistSyncState(result)
        return result
    }

    // --- V2.1 Table Pull / Push helpers ---

    private suspend fun pullSalaryCycles(
        baseUrl: String,
        anonKey: String,
        token: String,
        userId: String,
        failedTables: MutableList<String>,
    ): Set<String> {
        val arr = runCatching { httpGetPaged("$baseUrl/rest/v1/salary_cycles?user_id=eq.$userId", anonKey, token) }
            .getOrElse {
                if (it is UnauthorizedException) throw it
                failedTables.add("salary_cycles")
                return emptySet()
            }
        val cycles = mutableListOf<SalaryCycleEntity>()
        val ids = mutableSetOf<String>()
        for (i in 0 until arr.length()) {
            val o = arr.getJSONObject(i)
            val id = o.optStringLenient("id", "id")
            if (id.isBlank()) continue
            ids.add(id)
            cycles.add(
                SalaryCycleEntity(
                    id = id,
                    userId = o.optStringLenient("userId", "user_id", userId),
                    cycleStartDate = o.optStringLenient("cycleStartDate", "cycle_start_date"),
                    salaryPaise = o.optLongLenient("salaryPaise", "salary_paise", 0L),
                    baselinePaise = o.optLongLenient("baselinePaise", "baseline_paise", 0L),
                    emiPaise = o.optLongLenient("emiPaise", "emi_paise", 0L),
                    framework = o.optStringLenient("framework", "framework", "SIX_JAR"),
                    jarAmountsJson = o.opt("jar_amounts")?.takeIf { it != JSONObject.NULL }?.toString()
                        ?: o.optNullableStringLenient("jarAmountsJson", "jar_amounts_json")
                        ?: "{}",
                    daysInCycle = o.optIntLenient("daysInCycle", "days_in_cycle", 30).coerceAtLeast(1),
                    dailySafeUpiPaise = o.optLongLenient("dailySafeUpiPaise", "daily_safe_upi_paise", 0L),
                    netWorthSnapshotPaise = o.optNullableLongLenient("netWorthSnapshotPaise", "net_worth_snapshot_paise"),
                    checklistStateJson = o.opt("checklist_state")?.takeIf { it != JSONObject.NULL }?.toString()
                        ?: o.optNullableStringLenient("checklistStateJson", "checklist_state_json")
                        ?: "{}",
                    createdAt = o.optLongLenient("createdAt", "created_at", System.currentTimeMillis()),
                    updatedAt = o.optLongLenient("updatedAt", "updated_at", System.currentTimeMillis()),
                )
            )
        }
        if (cycles.isNotEmpty()) db.salaryCycleDao().restoreAll(cycles)
        return ids
    }

    private suspend fun pushSalaryCycles(
        baseUrl: String,
        anonKey: String,
        token: String,
        userId: String,
        remoteIds: Set<String>,
        failedTables: MutableList<String>,
    ) {
        val local = db.salaryCycleDao().getAllForBackup().filter { it.deletedAt == null && !remoteIds.contains(it.id) }
        if (local.isEmpty()) return
        val arr = JSONArray().apply {
            local.forEach { s ->
                val jarsObj = runCatching { JSONObject(s.jarAmountsJson) }.getOrElse { JSONObject() }
                val chkObj = runCatching { JSONObject(s.checklistStateJson) }.getOrElse { JSONObject() }
                put(
                    JSONObject().apply {
                        put("id", s.id)
                        put("user_id", userId)
                        put("cycle_start_date", s.cycleStartDate)
                        put("salary_paise", s.salaryPaise)
                        put("baseline_paise", s.baselinePaise)
                        put("emi_paise", s.emiPaise)
                        put("framework", s.framework)
                        put("jar_amounts", jarsObj)
                        put("days_in_cycle", s.daysInCycle)
                        put("daily_safe_upi_paise", s.dailySafeUpiPaise)
                        put("net_worth_snapshot_paise", s.netWorthSnapshotPaise ?: JSONObject.NULL)
                        put("checklist_state", chkObj)
                        put("created_at", s.createdAt)
                    }
                )
            }
        }
        safeUpsertChunked("$baseUrl/rest/v1/salary_cycles", anonKey, token, arr, "salary_cycles", failedTables)
    }

    private suspend fun pullNetWorthValuations(
        baseUrl: String,
        anonKey: String,
        token: String,
        userId: String,
        failedTables: MutableList<String>,
        lastSync: Long,
        onConflict: (Int) -> Unit,
    ): Map<String, Long> {
        val arr = runCatching { httpGetPaged("$baseUrl/rest/v1/user_net_worth_valuations?user_id=eq.$userId", anonKey, token) }
            .getOrElse {
                if (it is UnauthorizedException) throw it
                // Gracefully degrade if V2.1 migration has not yet been applied remotely
                if (it.message?.contains("42P01") == true || it.message?.contains("404") == true) {
                    failedTables.add("user_net_worth_valuations(migration_pending)")
                } else {
                    failedTables.add("user_net_worth_valuations")
                }
                return emptyMap()
            }
        val now = System.currentTimeMillis()
        val remoteUpdated = mutableMapOf<String, Long>()
        val list = (0 until arr.length()).map { arr.getJSONObject(it) }.mapNotNull { o ->
            val id = o.optStringLenient("id", "id")
            if (id.isBlank()) return@mapNotNull null
            val upd = o.optLongLenient("updatedAt", "updated_at", now)
            remoteUpdated[id] = upd
            NetWorthValuationEntity(
                id = id,
                accountId = o.optNullableStringLenient("accountId", "account_id"),
                assetLabel = o.optStringLenient("assetLabel", "asset_label"),
                assetKind = o.optStringLenient("assetKind", "asset_kind", "INVESTMENT"),
                valuationMinor = o.optLongLenient("valuationMinor", "valuation_minor", 0L),
                currency = o.optStringLenient("currency", "currency", "INR"),
                valuationDate = o.optStringLenient("valuationDate", "valuation_date"),
                fxRateBps = o.optNullableLongLenient("fxRateBps", "fx_rate_bps"),
                notes = o.optNullableStringLenient("notes", "notes"),
                createdAt = o.optLongLenient("createdAt", "created_at", now),
                updatedAt = upd,
                deletedAt = o.optNullableLongLenient("deletedAt", "deleted_at"),
            )
        }
        val localMap = db.netWorthValuationDao().getAllForBackup().associateBy { it.id }
        val toNew = list.filter { it.id !in localMap }
        var conflicts = 0
        val toUpd = list.filter { r ->
            val l = localMap[r.id]
            if (l != null && r.updatedAt > l.updatedAt) {
                if (lastSync > 0L && l.updatedAt > lastSync) conflicts++
                true
            } else false
        }
        if (conflicts > 0) onConflict(conflicts)
        if (toNew.isNotEmpty()) db.netWorthValuationDao().restoreAll(toNew)
        if (toUpd.isNotEmpty()) db.netWorthValuationDao().upsertAll(toUpd)
        return remoteUpdated
    }

    private suspend fun pushNetWorthValuations(
        baseUrl: String,
        anonKey: String,
        token: String,
        userId: String,
        remoteUpdated: Map<String, Long>,
        failedTables: MutableList<String>,
    ) {
        val toPush = db.netWorthValuationDao().getAllForBackup().filter { it.updatedAt > (remoteUpdated[it.id] ?: -1L) }
        if (toPush.isEmpty()) return
        val arr = JSONArray().apply {
            toPush.forEach { v ->
                put(
                    JSONObject().apply {
                        put("id", v.id)
                        put("user_id", userId)
                        put("account_id", v.accountId ?: JSONObject.NULL)
                        put("asset_label", v.assetLabel)
                        put("asset_kind", v.assetKind)
                        put("valuation_minor", v.valuationMinor)
                        put("currency", v.currency)
                        put("valuation_date", v.valuationDate)
                        put("fx_rate_bps", v.fxRateBps ?: JSONObject.NULL)
                        put("notes", v.notes ?: JSONObject.NULL)
                        put("created_at", v.createdAt)
                        put("updated_at", v.updatedAt)
                        put("deleted_at", v.deletedAt ?: JSONObject.NULL)
                    }
                )
            }
        }
        safeUpsertChunked("$baseUrl/rest/v1/user_net_worth_valuations", anonKey, token, arr, "user_net_worth_valuations", failedTables)
    }

    private suspend fun pullReconciliationSessions(
        baseUrl: String,
        anonKey: String,
        token: String,
        userId: String,
        failedTables: MutableList<String>,
        lastSync: Long,
        onConflict: (Int) -> Unit,
    ): Map<String, Long> {
        val arr = runCatching { httpGetPaged("$baseUrl/rest/v1/user_reconciliation_sessions?user_id=eq.$userId", anonKey, token) }
            .getOrElse {
                if (it is UnauthorizedException) throw it
                if (it.message?.contains("42P01") == true || it.message?.contains("404") == true) {
                    failedTables.add("user_reconciliation_sessions(migration_pending)")
                } else {
                    failedTables.add("user_reconciliation_sessions")
                }
                return emptyMap()
            }
        val now = System.currentTimeMillis()
        val remoteUpdated = mutableMapOf<String, Long>()
        val list = (0 until arr.length()).map { arr.getJSONObject(it) }.mapNotNull { o ->
            val id = o.optStringLenient("id", "id")
            if (id.isBlank()) return@mapNotNull null
            val upd = o.optLongLenient("updatedAt", "updated_at", now)
            remoteUpdated[id] = upd
            ReconciliationSessionEntity(
                id = id,
                accountId = o.optStringLenient("accountId", "account_id"),
                currency = o.optStringLenient("currency", "currency", "INR"),
                statementStartDate = o.optStringLenient("statementStartDate", "statement_start_date"),
                statementEndDate = o.optStringLenient("statementEndDate", "statement_end_date"),
                openingBalanceMinor = o.optLongLenient("openingBalanceMinor", "opening_balance_minor", 0L),
                statementClosingMinor = o.optLongLenient("statementClosingMinor", "statement_closing_minor", 0L),
                ledgerClosingMinor = o.optLongLenient("ledgerClosingMinor", "ledger_closing_minor", 0L),
                status = o.optStringLenient("status", "status", "UNRECONCILED"),
                matchedCount = o.optIntLenient("matchedCount", "matched_count", 0),
                unmatchedCount = o.optIntLenient("unmatchedCount", "unmatched_count", 0),
                duplicateCount = o.optIntLenient("duplicateCount", "duplicate_count", 0),
                importBatchId = o.optNullableStringLenient("importBatchId", "import_batch_id"),
                notes = o.optNullableStringLenient("notes", "notes"),
                createdAt = o.optLongLenient("createdAt", "created_at", now),
                updatedAt = upd,
                deletedAt = o.optNullableLongLenient("deletedAt", "deleted_at"),
            )
        }
        val localMap = db.reconciliationSessionDao().getAllForBackup().associateBy { it.id }
        val toNew = list.filter { it.id !in localMap }
        var conflicts = 0
        val toUpd = list.filter { r ->
            val l = localMap[r.id]
            if (l != null && r.updatedAt > l.updatedAt) {
                if (lastSync > 0L && l.updatedAt > lastSync) conflicts++
                true
            } else false
        }
        if (conflicts > 0) onConflict(conflicts)
        if (toNew.isNotEmpty()) db.reconciliationSessionDao().restoreAll(toNew)
        if (toUpd.isNotEmpty()) db.reconciliationSessionDao().upsertAll(toUpd)
        return remoteUpdated
    }

    private suspend fun pushReconciliationSessions(
        baseUrl: String,
        anonKey: String,
        token: String,
        userId: String,
        remoteUpdated: Map<String, Long>,
        failedTables: MutableList<String>,
    ) {
        val toPush = db.reconciliationSessionDao().getAllForBackup().filter { it.updatedAt > (remoteUpdated[it.id] ?: -1L) }
        if (toPush.isEmpty()) return
        val arr = JSONArray().apply {
            toPush.forEach { s ->
                put(
                    JSONObject().apply {
                        put("id", s.id)
                        put("user_id", userId)
                        put("account_id", s.accountId)
                        put("currency", s.currency)
                        put("statement_start_date", s.statementStartDate)
                        put("statement_end_date", s.statementEndDate)
                        put("opening_balance_minor", s.openingBalanceMinor)
                        put("statement_closing_minor", s.statementClosingMinor)
                        put("ledger_closing_minor", s.ledgerClosingMinor)
                        put("status", s.status)
                        put("matched_count", s.matchedCount)
                        put("unmatched_count", s.unmatchedCount)
                        put("duplicate_count", s.duplicateCount)
                        put("import_batch_id", s.importBatchId ?: JSONObject.NULL)
                        put("notes", s.notes ?: JSONObject.NULL)
                        put("created_at", s.createdAt)
                        put("updated_at", s.updatedAt)
                        put("deleted_at", s.deletedAt ?: JSONObject.NULL)
                    }
                )
            }
        }
        safeUpsertChunked("$baseUrl/rest/v1/user_reconciliation_sessions", anonKey, token, arr, "user_reconciliation_sessions", failedTables)
    }

    private fun pullUserSettings(
        baseUrl: String,
        anonKey: String,
        token: String,
        userId: String,
        failedTables: MutableList<String>,
    ) {
        val arr = runCatching { httpGet("$baseUrl/rest/v1/user_settings?user_id=eq.$userId&limit=1", anonKey, token) }
            .getOrElse {
                if (it is UnauthorizedException) throw it
                failedTables.add("user_settings")
                return
            }
        if (arr.length() == 0) return
        val s = arr.getJSONObject(0)
        // Sync ONLY user-account-wide financial settings (keep device-local theme, lock, quiet hours, masking local)
        val remoteUpd = s.optLongLenient("updatedAt", "updated_at", 0L)
        if (remoteUpd > settings.lastSyncTimestamp) {
            Currency.fromCode(s.optNullableStringLenient("currency", "currency"))?.let { settings.currency = it }
            val basis = s.optLongLenient("basisIncomeMinor", "basis_income_minor", -1L)
            if (basis >= 0L) settings.basisIncomeMinor = basis
            val np = s.optIntLenient("needsPct", "needs_pct", -1)
            val wp = s.optIntLenient("wantsPct", "wants_pct", -1)
            val sp = s.optIntLenient("savingsPct", "savings_pct", -1)
            if (np >= 0 && wp >= 0 && sp >= 0 && np + wp + sp == 100) {
                settings.needsPct = np
                settings.wantsPct = wp
                settings.savingsPct = sp
            }
            s.optNullableStringLenient("userName", "user_name")?.takeIf { it.isNotBlank() }?.let {
                settings.userName = it
            }
        }
    }

    private fun pushUserSettings(
        baseUrl: String,
        anonKey: String,
        token: String,
        userId: String,
        failedTables: MutableList<String>,
    ) {
        val arr = JSONArray().apply {
            put(
                JSONObject().apply {
                    put("user_id", userId)
                    put("currency", settings.currency.code)
                    put("user_name", settings.userName)
                    put("basis_income_minor", settings.basisIncomeMinor)
                    put("needs_pct", settings.needsPct)
                    put("wants_pct", settings.wantsPct)
                    put("savings_pct", settings.savingsPct)
                    put("updated_at", System.currentTimeMillis())
                }
            )
        }
        safeUpsertChunked("$baseUrl/rest/v1/user_settings", anonKey, token, arr, "user_settings", failedTables)
    }

    private fun pullUserFinancialProfile(
        baseUrl: String,
        anonKey: String,
        token: String,
        userId: String,
        failedTables: MutableList<String>,
    ) {
        val arr = runCatching { httpGet("$baseUrl/rest/v1/user_financial_profiles?user_id=eq.$userId&limit=1", anonKey, token) }
            .getOrElse {
                if (it is UnauthorizedException) throw it
                failedTables.add("user_financial_profiles")
                return
            }
        if (arr.length() == 0) return
        val p = arr.getJSONObject(0)
        val remoteUpd = p.optLongLenient("updatedAt", "updated_at", 0L)
        if (remoteUpd > settings.lastSyncTimestamp) {
            p.optNullableStringLenient("incomeScheduleType", "income_schedule_type")?.let { settings.incomeScheduleType = it }
            settings.paydayWindowStartDay = p.optIntLenient("paydayWindowStartDay", "payday_window_start_day", settings.paydayWindowStartDay).coerceIn(1, 31)
            settings.paydayWindowEndDay = p.optIntLenient("paydayWindowEndDay", "payday_window_end_day", settings.paydayWindowEndDay).coerceIn(1, 31)
            p.optNullableLongLenient("fixedBaselinePaise", "fixed_baseline_paise")?.let { settings.fixedBaselinePaise = it }
            p.optNullableStringLenient("baselineMethod", "baseline_method")?.let { settings.baselineMethod = it }
            settings.lifestyleCreepLock = p.optBooleanLenient("lifestyleCreepLock", "lifestyle_creep_lock", settings.lifestyleCreepLock)
            settings.needsBufferPaise = p.optLongLenient("needsBufferPaise", "needs_buffer_paise", settings.needsBufferPaise)
            p.optNullableStringLenient("allocationFramework", "allocation_framework")?.let { settings.allocationFramework = it }
            settings.playToLongTermShift = p.optBooleanLenient("playToLongTermShift", "play_to_long_term_shift", settings.playToLongTermShift)
            settings.emergencyTargetMonths = p.optIntLenient("emergencyTargetMonths", "emergency_target_months", settings.emergencyTargetMonths).coerceIn(1, 36)
        }
    }

    private fun pushUserFinancialProfile(
        baseUrl: String,
        anonKey: String,
        token: String,
        userId: String,
        failedTables: MutableList<String>,
    ) {
        val arr = JSONArray().apply {
            put(
                JSONObject().apply {
                    put("user_id", userId)
                    put("income_schedule_type", settings.incomeScheduleType)
                    put("payday_window_start_day", settings.paydayWindowStartDay)
                    put("payday_window_end_day", settings.paydayWindowEndDay)
                    put("fixed_baseline_paise", settings.fixedBaselinePaise ?: JSONObject.NULL)
                    put("baseline_method", settings.baselineMethod)
                    put("lifestyle_creep_lock", settings.lifestyleCreepLock)
                    put("needs_buffer_paise", settings.needsBufferPaise)
                    put("allocation_framework", settings.allocationFramework)
                    put("play_to_long_term_shift", settings.playToLongTermShift)
                    put("emergency_target_months", settings.emergencyTargetMonths)
                    put("currency", settings.currency.code)
                    put("updated_at", System.currentTimeMillis())
                }
            )
        }
        safeUpsertChunked("$baseUrl/rest/v1/user_financial_profiles", anonKey, token, arr, "user_financial_profiles", failedTables)
    }

    // --- Life Events full pull/push (including dates, funding_scenarios, attachments & tombstones) ---

    private suspend fun pullLifeEventsFromSupabase(
        baseUrl: String,
        anonKey: String,
        token: String,
        userId: String,
        failedTables: MutableList<String>,
        lastSync: Long,
        onConflict: (Int) -> Unit,
    ) {
        val leDao = db.lifeEventDao()
        val now = System.currentTimeMillis()
        fun fetchArr(table: String): JSONArray? =
            runCatching { httpGetPaged("$baseUrl/rest/v1/$table?user_id=eq.$userId", anonKey, token) }
                .onFailure {
                    if (it is UnauthorizedException) throw it
                    failedTables.add(table)
                }
                .getOrNull()

        fetchArr("life_events")?.let { evJson ->
            val remote = (0 until evJson.length()).map { evJson.getJSONObject(it) }.map { o ->
                LifeEventEntity(
                    id = o.optStringLenient("id", "id"),
                    eventType = o.optStringLenient("eventType", "event_type", "MARRIAGE"),
                    name = o.optStringLenient("name", "name", "Life Event"),
                    primaryDate = o.optNullableStringLenient("primaryDate", "primary_date"),
                    city = o.optNullableStringLenient("city", "city"),
                    venue = o.optNullableStringLenient("venue", "venue"),
                    currency = o.optStringLenient("currency", "currency", "INR"),
                    estimatedBudgetMinor = o.optLongLenient("estimatedBudgetMinor", "estimated_budget_minor", 0L),
                    personalSavingsMinor = o.optLongLenient("personalSavingsMinor", "personal_savings_minor", 0L),
                    monthlySavingCapacityMinor = o.optLongLenient("monthlySavingCapacityMinor", "monthly_saving_capacity_minor", 0L),
                    familyContributionExpectationMinor = o.optLongLenient("familyContributionExpectationMinor", "family_contribution_expectation_minor", 0L),
                    additionalFundingReqMinor = o.optLongLenient("additionalFundingReqMinor", "additional_funding_req_minor", 0L),
                    notes = o.optNullableStringLenient("notes", "notes"),
                    status = o.optStringLenient("status", "status", "ACTIVE"),
                    linkedAccountId = o.optNullableStringLenient("linkedAccountId", "linked_account_id"),
                    linkedGoalId = o.optNullableStringLenient("linkedGoalId", "linked_goal_id"),
                    createdAt = o.optLongLenient("createdAt", "created_at", now),
                    updatedAt = o.optLongLenient("updatedAt", "updated_at", now),
                    deletedAt = o.optNullableLongLenient("deletedAt", "deleted_at"),
                )
            }
            val local = leDao.getAllEventsForBackup().associateBy { it.id }
            val news = remote.filter { it.id !in local }
            val upds = remote.filter { r ->
                val l = local[r.id]
                if (l != null && r.updatedAt > l.updatedAt) {
                    if (lastSync > 0L && l.updatedAt > lastSync) onConflict(1)
                    true
                } else false
            }
            if (news.isNotEmpty()) leDao.restoreEvents(news)
            upds.forEach { leDao.upsertEvent(it) }
        }

        fetchArr("life_event_dates")?.let { dJson ->
            val remote = (0 until dJson.length()).map { dJson.getJSONObject(it) }.map { o ->
                LifeEventDateEntity(
                    id = o.optStringLenient("id", "id"),
                    eventId = o.optStringLenient("eventId", "event_id"),
                    label = o.optStringLenient("label", "label"),
                    eventDate = o.optStringLenient("eventDate", "event_date"),
                    notes = o.optNullableStringLenient("notes", "notes"),
                    sortOrder = o.optIntLenient("sortOrder", "sort_order", 0),
                    createdAt = o.optLongLenient("createdAt", "created_at", now),
                    updatedAt = o.optLongLenient("updatedAt", "updated_at", now),
                    deletedAt = o.optNullableLongLenient("deletedAt", "deleted_at"),
                )
            }
            val local = leDao.getAllDatesForBackup().associateBy { it.id }
            val news = remote.filter { it.id !in local }
            val upds = remote.filter { r -> local[r.id]?.let { r.updatedAt > it.updatedAt } == true }
            if (news.isNotEmpty()) leDao.restoreDates(news)
            upds.forEach { leDao.upsertDate(it) }
        }

        fetchArr("life_event_categories")?.let { catsJson ->
            val remote = (0 until catsJson.length()).map { catsJson.getJSONObject(it) }.map { o ->
                LifeEventCategoryEntity(
                    id = o.optStringLenient("id", "id"),
                    groupCode = o.optStringLenient("groupCode", "group_code", "OTHER"),
                    name = o.optStringLenient("name", "name"),
                    isCustom = o.optBooleanLenient("isCustom", "is_custom", false),
                    sortOrder = o.optIntLenient("sortOrder", "sort_order", 0),
                    archived = o.optBooleanLenient("archived", "archived", false),
                    createdAt = o.optLongLenient("createdAt", "created_at", now),
                    updatedAt = o.optLongLenient("updatedAt", "updated_at", now),
                )
            }
            val local = leDao.getAllCategoriesForBackup().associateBy { it.id }
            val news = remote.filter { it.id !in local }
            val upds = remote.filter { r -> local[r.id]?.let { r.updatedAt > it.updatedAt } == true }
            if (news.isNotEmpty()) leDao.insertCategoriesIgnore(news)
            upds.forEach { leDao.upsertCategory(it) }
        }

        fetchArr("life_event_category_budgets")?.let { bJson ->
            val remote = (0 until bJson.length()).map { bJson.getJSONObject(it) }.map { o ->
                LifeEventCategoryBudgetEntity(
                    id = o.optStringLenient("id", "id"),
                    eventId = o.optStringLenient("eventId", "event_id"),
                    categoryId = o.optStringLenient("categoryId", "category_id"),
                    allocatedMinor = o.optLongLenient("allocatedMinor", "allocated_minor", 0L),
                    notes = o.optNullableStringLenient("notes", "notes"),
                    createdAt = o.optLongLenient("createdAt", "created_at", now),
                    updatedAt = o.optLongLenient("updatedAt", "updated_at", now),
                )
            }
            val local = leDao.getAllCategoryBudgetsForBackup().associateBy { it.id }
            val news = remote.filter { it.id !in local }
            val upds = remote.filter { r -> local[r.id]?.let { r.updatedAt > it.updatedAt } == true }
            if (news.isNotEmpty()) leDao.restoreCategoryBudgets(news)
            upds.forEach { leDao.upsertCategoryBudget(it) }
        }

        fetchArr("life_event_vendors")?.let { vJson ->
            val remote = (0 until vJson.length()).map { vJson.getJSONObject(it) }.map { o ->
                LifeEventVendorEntity(
                    id = o.optStringLenient("id", "id"),
                    eventId = o.optStringLenient("eventId", "event_id"),
                    name = o.optStringLenient("name", "name"),
                    categoryId = o.optNullableStringLenient("categoryId", "category_id"),
                    contactNumber = o.optNullableStringLenient("contactNumber", "contact_number"),
                    location = o.optNullableStringLenient("location", "location"),
                    quotedMinor = o.optLongLenient("quotedMinor", "quoted_minor", 0L),
                    agreedMinor = o.optLongLenient("agreedMinor", "agreed_minor", 0L),
                    dueDate = o.optNullableStringLenient("dueDate", "due_date"),
                    agreementNotes = o.optNullableStringLenient("agreementNotes", "agreement_notes"),
                    rating = if (o.isNull("rating")) null else o.optInt("rating").takeIf { it in 1..5 },
                    createdAt = o.optLongLenient("createdAt", "created_at", now),
                    updatedAt = o.optLongLenient("updatedAt", "updated_at", now),
                    deletedAt = o.optNullableLongLenient("deletedAt", "deleted_at"),
                )
            }
            val local = leDao.getAllVendorsForBackup().associateBy { it.id }
            val news = remote.filter { it.id !in local }
            val upds = remote.filter { r -> local[r.id]?.let { r.updatedAt > it.updatedAt } == true }
            if (news.isNotEmpty()) leDao.restoreVendors(news)
            upds.forEach { leDao.upsertVendor(it) }
        }

        fetchArr("life_event_expenses")?.let { expJson ->
            val remote = (0 until expJson.length()).map { expJson.getJSONObject(it) }.map { o ->
                LifeEventExpenseEntity(
                    id = o.optStringLenient("id", "id"),
                    eventId = o.optStringLenient("eventId", "event_id"),
                    categoryId = o.optStringLenient("categoryId", "category_id", "lec_other_emergency"),
                    vendorId = o.optNullableStringLenient("vendorId", "vendor_id"),
                    title = o.optStringLenient("title", "title"),
                    estimatedMinor = o.optLongLenient("estimatedMinor", "estimated_minor", 0L),
                    agreedMinor = o.optLongLenient("agreedMinor", "agreed_minor", 0L),
                    status = o.optStringLenient("status", "status", "PLANNED"),
                    expenseDate = o.optNullableStringLenient("expenseDate", "expense_date"),
                    dueDate = o.optNullableStringLenient("dueDate", "due_date"),
                    paymentMethod = o.optNullableStringLenient("paymentMethod", "payment_method"),
                    paymentAccountId = o.optNullableStringLenient("paymentAccountId", "payment_account_id"),
                    invoiceNumber = o.optNullableStringLenient("invoiceNumber", "invoice_number"),
                    notes = o.optNullableStringLenient("notes", "notes"),
                    isActual = o.optBooleanLenient("isActual", "is_actual", false),
                    createdAt = o.optLongLenient("createdAt", "created_at", now),
                    updatedAt = o.optLongLenient("updatedAt", "updated_at", now),
                    deletedAt = o.optNullableLongLenient("deletedAt", "deleted_at"),
                )
            }
            val local = leDao.getAllExpensesForBackup().associateBy { it.id }
            val news = remote.filter { it.id !in local }
            val upds = remote.filter { r ->
                val l = local[r.id]
                if (l != null && r.updatedAt > l.updatedAt) {
                    if (lastSync > 0L && l.updatedAt > lastSync) onConflict(1)
                    true
                } else false
            }
            if (news.isNotEmpty()) leDao.restoreExpenses(news)
            upds.forEach { leDao.upsertExpense(it) }
        }

        fetchArr("life_event_payments")?.let { payJson ->
            val remote = (0 until payJson.length()).map { payJson.getJSONObject(it) }.map { o ->
                LifeEventPaymentEntity(
                    id = o.optStringLenient("id", "id"),
                    eventId = o.optStringLenient("eventId", "event_id"),
                    expenseId = o.optStringLenient("expenseId", "expense_id"),
                    txnId = o.optNullableStringLenient("txnId", "txn_id"),
                    paymentKind = o.optStringLenient("paymentKind", "payment_kind", "INSTALLMENT"),
                    amountMinor = o.optLongLenient("amountMinor", "amount_minor", 0L),
                    paymentDate = o.optStringLenient("paymentDate", "payment_date"),
                    paymentMethod = o.optNullableStringLenient("paymentMethod", "payment_method"),
                    accountId = o.optNullableStringLenient("accountId", "account_id"),
                    referenceNote = o.optNullableStringLenient("referenceNote", "reference_note"),
                    createdAt = o.optLongLenient("createdAt", "created_at", now),
                    updatedAt = o.optLongLenient("updatedAt", "updated_at", now),
                    deletedAt = o.optNullableLongLenient("deletedAt", "deleted_at"),
                )
            }
            val local = leDao.getAllPaymentsForBackup().associateBy { it.id }
            val news = remote.filter { it.id !in local }
            val upds = remote.filter { r -> local[r.id]?.let { r.updatedAt > it.updatedAt } == true }
            if (news.isNotEmpty()) leDao.restorePayments(news)
            upds.forEach { leDao.upsertPayment(it) }
        }

        fetchArr("life_event_contributions")?.let { conJson ->
            val remote = (0 until conJson.length()).map { conJson.getJSONObject(it) }.map { o ->
                LifeEventContributionEntity(
                    id = o.optStringLenient("id", "id"),
                    eventId = o.optStringLenient("eventId", "event_id"),
                    contributorName = o.optStringLenient("contributorName", "contributor_name"),
                    relationshipLabel = o.optNullableStringLenient("relationshipLabel", "relationship_label"),
                    expectedMinor = o.optLongLenient("expectedMinor", "expected_minor", 0L),
                    receivedMinor = o.optLongLenient("receivedMinor", "received_minor", 0L),
                    contributionDate = o.optNullableStringLenient("contributionDate", "contribution_date"),
                    method = o.optNullableStringLenient("method", "method"),
                    accountId = o.optNullableStringLenient("accountId", "account_id"),
                    txnId = o.optNullableStringLenient("txnId", "txn_id"),
                    status = o.optStringLenient("status", "status", "EXPECTED"),
                    notes = o.optNullableStringLenient("notes", "notes"),
                    createdAt = o.optLongLenient("createdAt", "created_at", now),
                    updatedAt = o.optLongLenient("updatedAt", "updated_at", now),
                    deletedAt = o.optNullableLongLenient("deletedAt", "deleted_at"),
                )
            }
            val local = leDao.getAllContributionsForBackup().associateBy { it.id }
            val news = remote.filter { it.id !in local }
            val upds = remote.filter { r -> local[r.id]?.let { r.updatedAt > it.updatedAt } == true }
            if (news.isNotEmpty()) leDao.restoreContributions(news)
            upds.forEach { leDao.upsertContribution(it) }
        }

        fetchArr("life_event_savings_allocations")?.let { savJson ->
            val remote = (0 until savJson.length()).map { savJson.getJSONObject(it) }.map { o ->
                LifeEventSavingsAllocationEntity(
                    id = o.optStringLenient("id", "id"),
                    eventId = o.optStringLenient("eventId", "event_id"),
                    month = o.optStringLenient("month", "month"),
                    plannedMinor = o.optLongLenient("plannedMinor", "planned_minor", 0L),
                    actualSavedMinor = o.optLongLenient("actualSavedMinor", "actual_saved_minor", 0L),
                    fromAccountId = o.optNullableStringLenient("fromAccountId", "from_account_id"),
                    toAccountId = o.optNullableStringLenient("toAccountId", "to_account_id"),
                    goalId = o.optNullableStringLenient("goalId", "goal_id"),
                    txnId = o.optNullableStringLenient("txnId", "txn_id"),
                    allocationDate = o.optNullableStringLenient("allocationDate", "allocation_date"),
                    notes = o.optNullableStringLenient("notes", "notes"),
                    createdAt = o.optLongLenient("createdAt", "created_at", now),
                    updatedAt = o.optLongLenient("updatedAt", "updated_at", now),
                    deletedAt = o.optNullableLongLenient("deletedAt", "deleted_at"),
                )
            }
            val local = leDao.getAllSavingsAllocationsForBackup().associateBy { it.id }
            val news = remote.filter { it.id !in local }
            val upds = remote.filter { r -> local[r.id]?.let { r.updatedAt > it.updatedAt } == true }
            if (news.isNotEmpty()) leDao.restoreSavingsAllocations(news)
            upds.forEach { leDao.upsertSavingsAllocation(it) }
        }

        fetchArr("life_event_funding_scenarios")?.let { fJson ->
            val remote = (0 until fJson.length()).map { fJson.getJSONObject(it) }.map { o ->
                LifeEventFundingScenarioEntity(
                    id = o.optStringLenient("id", "id"),
                    eventId = o.optStringLenient("eventId", "event_id"),
                    name = o.optStringLenient("name", "name"),
                    personalSavingsMinor = o.optLongLenient("personalSavingsMinor", "personal_savings_minor", 0L),
                    monthlySavingsMinor = o.optLongLenient("monthlySavingsMinor", "monthly_savings_minor", 0L),
                    savingMonths = o.optIntLenient("savingMonths", "saving_months", 0),
                    confirmedContributionsMinor = o.optLongLenient("confirmedContributionsMinor", "confirmed_contributions_minor", 0L),
                    eligibleCashMinor = o.optLongLenient("eligibleCashMinor", "eligible_cash_minor", 0L),
                    loanPrincipalMinor = o.optLongLenient("loanPrincipalMinor", "loan_principal_minor", 0L),
                    otherFundingMinor = o.optLongLenient("otherFundingMinor", "other_funding_minor", 0L),
                    otherFundingLabel = o.optNullableStringLenient("otherFundingLabel", "other_funding_label"),
                    notes = o.optNullableStringLenient("notes", "notes"),
                    isSelected = o.optBooleanLenient("isSelected", "is_selected", false),
                    createdAt = o.optLongLenient("createdAt", "created_at", now),
                    updatedAt = o.optLongLenient("updatedAt", "updated_at", now),
                    deletedAt = o.optNullableLongLenient("deletedAt", "deleted_at"),
                )
            }
            val local = leDao.getAllFundingScenariosForBackup().associateBy { it.id }
            val news = remote.filter { it.id !in local }
            val upds = remote.filter { r -> local[r.id]?.let { r.updatedAt > it.updatedAt } == true }
            if (news.isNotEmpty()) leDao.restoreFundingScenarios(news)
            upds.forEach { leDao.upsertFundingScenario(it) }
        }

        fetchArr("life_event_loan_offers")?.let { offJson ->
            val remote = (0 until offJson.length()).map { offJson.getJSONObject(it) }.map { o ->
                LifeEventLoanOfferEntity(
                    id = o.optStringLenient("id", "id"),
                    eventId = o.optStringLenient("eventId", "event_id"),
                    lenderLabel = o.optStringLenient("lenderLabel", "lender_label", "Loan Offer"),
                    principalMinor = o.optLongLenient("principalMinor", "principal_minor", 0L),
                    annualRateBps = o.optIntLenient("annualRateBps", "annual_rate_bps", 0),
                    tenureMonths = o.optIntLenient("tenureMonths", "tenure_months", 12),
                    processingFeeMinor = o.optLongLenient("processingFeeMinor", "processing_fee_minor", 0L),
                    gstOnFeeBps = o.optIntLenient("gstOnFeeBps", "gst_on_fee_bps", 0),
                    additionalChargesMinor = o.optLongLenient("additionalChargesMinor", "additional_charges_minor", 0L),
                    repaymentMethod = o.optStringLenient("repaymentMethod", "repayment_method", "REDUCING_BALANCE"),
                    firstPaymentDate = o.optNullableStringLenient("firstPaymentDate", "first_payment_date"),
                    notes = o.optNullableStringLenient("notes", "notes"),
                    createdAt = o.optLongLenient("createdAt", "created_at", now),
                    updatedAt = o.optLongLenient("updatedAt", "updated_at", now),
                    deletedAt = o.optNullableLongLenient("deletedAt", "deleted_at"),
                )
            }
            val local = leDao.getAllLoanOffersForBackup().associateBy { it.id }
            val news = remote.filter { it.id !in local }
            val upds = remote.filter { r -> local[r.id]?.let { r.updatedAt > it.updatedAt } == true }
            if (news.isNotEmpty()) leDao.restoreLoanOffers(news)
            upds.forEach { leDao.upsertLoanOffer(it) }
        }

        fetchArr("life_event_attachments")?.let { attJson ->
            val remote = (0 until attJson.length()).map { attJson.getJSONObject(it) }.map { o ->
                LifeEventAttachmentEntity(
                    id = o.optStringLenient("id", "id"),
                    eventId = o.optStringLenient("eventId", "event_id"),
                    expenseId = o.optNullableStringLenient("expenseId", "expense_id"),
                    vendorId = o.optNullableStringLenient("vendorId", "vendor_id"),
                    fileName = o.optStringLenient("fileName", "file_name"),
                    mimeType = o.optStringLenient("mimeType", "mime_type", "application/pdf"),
                    byteSize = o.optLongLenient("byteSize", "byte_size", o.optLongLenient("sizeBytes", "size_bytes", 0L)),
                    storagePath = o.optNullableStringLenient("storagePath", "storage_path"),
                    localUri = o.optNullableStringLenient("localUri", "local_uri"),
                    createdAt = o.optLongLenient("createdAt", "created_at", now),
                    deletedAt = o.optNullableLongLenient("deletedAt", "deleted_at"),
                )
            }
            val local = leDao.getAllAttachmentsForBackup().associateBy { it.id }
            val news = remote.filter { it.id !in local }
            val upds = remote.filter { r -> local[r.id]?.let { l -> r.deletedAt != l.deletedAt && r.deletedAt != null } == true }
            if (news.isNotEmpty()) leDao.restoreAttachments(news)
            upds.forEach { leDao.upsertAttachment(it) }
        }
    }

    private suspend fun pushLifeEventsToSupabase(
        baseUrl: String,
        anonKey: String,
        token: String,
        userId: String,
        failedTables: MutableList<String>,
    ) {
        val leDao = db.lifeEventDao()

        val events = leDao.getAllEventsForBackup()
        if (events.isNotEmpty()) {
            val arr = JSONArray().apply {
                events.forEach { e ->
                    put(
                        JSONObject().apply {
                            put("id", e.id); put("user_id", userId); put("event_type", e.eventType); put("name", e.name)
                            put("primary_date", e.primaryDate ?: JSONObject.NULL); put("city", e.city ?: JSONObject.NULL)
                            put("venue", e.venue ?: JSONObject.NULL); put("currency", e.currency)
                            put("estimated_budget_minor", e.estimatedBudgetMinor); put("personal_savings_minor", e.personalSavingsMinor)
                            put("monthly_saving_capacity_minor", e.monthlySavingCapacityMinor)
                            put("family_contribution_expectation_minor", e.familyContributionExpectationMinor)
                            put("additional_funding_req_minor", e.additionalFundingReqMinor)
                            put("notes", e.notes ?: JSONObject.NULL); put("status", e.status)
                            put("linked_account_id", e.linkedAccountId ?: JSONObject.NULL); put("linked_goal_id", e.linkedGoalId ?: JSONObject.NULL)
                            put("created_at", e.createdAt); put("updated_at", e.updatedAt); put("deleted_at", e.deletedAt ?: JSONObject.NULL)
                        }
                    )
                }
            }
            safeUpsertChunked("$baseUrl/rest/v1/life_events", anonKey, token, arr, "life_events", failedTables)
        }

        val dates = leDao.getAllDatesForBackup()
        if (dates.isNotEmpty()) {
            val arr = JSONArray().apply {
                dates.forEach { d ->
                    put(
                        JSONObject().apply {
                            put("id", d.id); put("user_id", userId); put("event_id", d.eventId)
                            put("label", d.label); put("event_date", d.eventDate); put("notes", d.notes ?: JSONObject.NULL)
                            put("sort_order", d.sortOrder); put("created_at", d.createdAt)
                            put("updated_at", d.updatedAt); put("deleted_at", d.deletedAt ?: JSONObject.NULL)
                        }
                    )
                }
            }
            safeUpsertChunked("$baseUrl/rest/v1/life_event_dates", anonKey, token, arr, "life_event_dates", failedTables)
        }

        val cats = leDao.getAllCategoriesForBackup()
        if (cats.isNotEmpty()) {
            val arr = JSONArray().apply {
                cats.forEach { c ->
                    put(
                        JSONObject().apply {
                            put("id", c.id); put("user_id", userId); put("group_code", c.groupCode); put("name", c.name)
                            put("is_custom", c.isCustom); put("sort_order", c.sortOrder); put("archived", c.archived)
                            put("created_at", c.createdAt); put("updated_at", c.updatedAt)
                        }
                    )
                }
            }
            safeUpsertChunked("$baseUrl/rest/v1/life_event_categories", anonKey, token, arr, "life_event_categories", failedTables)
        }

        val budgets = leDao.getAllCategoryBudgetsForBackup()
        if (budgets.isNotEmpty()) {
            val arr = JSONArray().apply {
                budgets.forEach { b ->
                    put(
                        JSONObject().apply {
                            put("id", b.id); put("user_id", userId); put("event_id", b.eventId); put("category_id", b.categoryId)
                            put("allocated_minor", b.allocatedMinor); put("notes", b.notes ?: JSONObject.NULL)
                            put("created_at", b.createdAt); put("updated_at", b.updatedAt)
                        }
                    )
                }
            }
            safeUpsertChunked("$baseUrl/rest/v1/life_event_category_budgets", anonKey, token, arr, "life_event_category_budgets", failedTables)
        }

        val vendors = leDao.getAllVendorsForBackup()
        if (vendors.isNotEmpty()) {
            val arr = JSONArray().apply {
                vendors.forEach { v ->
                    put(
                        JSONObject().apply {
                            put("id", v.id); put("user_id", userId); put("event_id", v.eventId); put("name", v.name)
                            put("category_id", v.categoryId ?: JSONObject.NULL); put("contact_number", v.contactNumber ?: JSONObject.NULL)
                            put("location", v.location ?: JSONObject.NULL); put("quoted_minor", v.quotedMinor); put("agreed_minor", v.agreedMinor)
                            put("due_date", v.dueDate ?: JSONObject.NULL); put("agreement_notes", v.agreementNotes ?: JSONObject.NULL)
                            put("rating", v.rating ?: JSONObject.NULL)
                            put("created_at", v.createdAt); put("updated_at", v.updatedAt); put("deleted_at", v.deletedAt ?: JSONObject.NULL)
                        }
                    )
                }
            }
            safeUpsertChunked("$baseUrl/rest/v1/life_event_vendors", anonKey, token, arr, "life_event_vendors", failedTables)
        }

        val expenses = leDao.getAllExpensesForBackup()
        if (expenses.isNotEmpty()) {
            val arr = JSONArray().apply {
                expenses.forEach { e ->
                    put(
                        JSONObject().apply {
                            put("id", e.id); put("user_id", userId); put("event_id", e.eventId); put("category_id", e.categoryId)
                            put("vendor_id", e.vendorId ?: JSONObject.NULL); put("title", e.title)
                            put("estimated_minor", e.estimatedMinor); put("agreed_minor", e.agreedMinor); put("status", e.status)
                            put("expense_date", e.expenseDate ?: JSONObject.NULL); put("due_date", e.dueDate ?: JSONObject.NULL)
                            put("payment_method", e.paymentMethod ?: JSONObject.NULL); put("payment_account_id", e.paymentAccountId ?: JSONObject.NULL)
                            put("invoice_number", e.invoiceNumber ?: JSONObject.NULL); put("notes", e.notes ?: JSONObject.NULL)
                            put("is_actual", e.isActual); put("created_at", e.createdAt); put("updated_at", e.updatedAt); put("deleted_at", e.deletedAt ?: JSONObject.NULL)
                        }
                    )
                }
            }
            safeUpsertChunked("$baseUrl/rest/v1/life_event_expenses", anonKey, token, arr, "life_event_expenses", failedTables)
        }

        val payments = leDao.getAllPaymentsForBackup()
        if (payments.isNotEmpty()) {
            val arr = JSONArray().apply {
                payments.forEach { p ->
                    put(
                        JSONObject().apply {
                            put("id", p.id); put("user_id", userId); put("event_id", p.eventId); put("expense_id", p.expenseId)
                            put("txn_id", p.txnId ?: JSONObject.NULL); put("payment_kind", p.paymentKind); put("amount_minor", p.amountMinor)
                            put("payment_date", p.paymentDate); put("payment_method", p.paymentMethod ?: JSONObject.NULL)
                            put("account_id", p.accountId ?: JSONObject.NULL); put("reference_note", p.referenceNote ?: JSONObject.NULL)
                            put("created_at", p.createdAt); put("updated_at", p.updatedAt); put("deleted_at", p.deletedAt ?: JSONObject.NULL)
                        }
                    )
                }
            }
            safeUpsertChunked("$baseUrl/rest/v1/life_event_payments", anonKey, token, arr, "life_event_payments", failedTables)
        }

        val contribs = leDao.getAllContributionsForBackup()
        if (contribs.isNotEmpty()) {
            val arr = JSONArray().apply {
                contribs.forEach { c ->
                    put(
                        JSONObject().apply {
                            put("id", c.id); put("user_id", userId); put("event_id", c.eventId); put("contributor_name", c.contributorName)
                            put("relationship_label", c.relationshipLabel ?: JSONObject.NULL); put("expected_minor", c.expectedMinor)
                            put("received_minor", c.receivedMinor); put("contribution_date", c.contributionDate ?: JSONObject.NULL)
                            put("method", c.method ?: JSONObject.NULL); put("account_id", c.accountId ?: JSONObject.NULL)
                            put("txn_id", c.txnId ?: JSONObject.NULL); put("status", c.status); put("notes", c.notes ?: JSONObject.NULL)
                            put("created_at", c.createdAt); put("updated_at", c.updatedAt); put("deleted_at", c.deletedAt ?: JSONObject.NULL)
                        }
                    )
                }
            }
            safeUpsertChunked("$baseUrl/rest/v1/life_event_contributions", anonKey, token, arr, "life_event_contributions", failedTables)
        }

        val savings = leDao.getAllSavingsAllocationsForBackup()
        if (savings.isNotEmpty()) {
            val arr = JSONArray().apply {
                savings.forEach { s ->
                    put(
                        JSONObject().apply {
                            put("id", s.id); put("user_id", userId); put("event_id", s.eventId); put("month", s.month)
                            put("planned_minor", s.plannedMinor); put("actual_saved_minor", s.actualSavedMinor)
                            put("from_account_id", s.fromAccountId ?: JSONObject.NULL); put("to_account_id", s.toAccountId ?: JSONObject.NULL)
                            put("goal_id", s.goalId ?: JSONObject.NULL); put("txn_id", s.txnId ?: JSONObject.NULL)
                            put("allocation_date", s.allocationDate ?: JSONObject.NULL); put("notes", s.notes ?: JSONObject.NULL)
                            put("created_at", s.createdAt); put("updated_at", s.updatedAt); put("deleted_at", s.deletedAt ?: JSONObject.NULL)
                        }
                    )
                }
            }
            safeUpsertChunked("$baseUrl/rest/v1/life_event_savings_allocations", anonKey, token, arr, "life_event_savings_allocations", failedTables)
        }

        val scenarios = leDao.getAllFundingScenariosForBackup()
        if (scenarios.isNotEmpty()) {
            val arr = JSONArray().apply {
                scenarios.forEach { f ->
                    put(
                        JSONObject().apply {
                            put("id", f.id); put("user_id", userId); put("event_id", f.eventId); put("name", f.name)
                            put("personal_savings_minor", f.personalSavingsMinor); put("monthly_savings_minor", f.monthlySavingsMinor)
                            put("saving_months", f.savingMonths); put("confirmed_contributions_minor", f.confirmedContributionsMinor)
                            put("eligible_cash_minor", f.eligibleCashMinor); put("loan_principal_minor", f.loanPrincipalMinor)
                            put("other_funding_minor", f.otherFundingMinor); put("other_funding_label", f.otherFundingLabel ?: JSONObject.NULL)
                            put("notes", f.notes ?: JSONObject.NULL); put("is_selected", f.isSelected)
                            put("created_at", f.createdAt); put("updated_at", f.updatedAt); put("deleted_at", f.deletedAt ?: JSONObject.NULL)
                        }
                    )
                }
            }
            safeUpsertChunked("$baseUrl/rest/v1/life_event_funding_scenarios", anonKey, token, arr, "life_event_funding_scenarios", failedTables)
        }

        val offers = leDao.getAllLoanOffersForBackup()
        if (offers.isNotEmpty()) {
            val arr = JSONArray().apply {
                offers.forEach { o ->
                    put(
                        JSONObject().apply {
                            put("id", o.id); put("user_id", userId); put("event_id", o.eventId); put("lender_label", o.lenderLabel)
                            put("principal_minor", o.principalMinor); put("annual_rate_bps", o.annualRateBps); put("tenure_months", o.tenureMonths)
                            put("processing_fee_minor", o.processingFeeMinor); put("gst_on_fee_bps", o.gstOnFeeBps)
                            put("additional_charges_minor", o.additionalChargesMinor); put("repayment_method", o.repaymentMethod)
                            put("first_payment_date", o.firstPaymentDate ?: JSONObject.NULL); put("notes", o.notes ?: JSONObject.NULL)
                            put("created_at", o.createdAt); put("updated_at", o.updatedAt); put("deleted_at", o.deletedAt ?: JSONObject.NULL)
                        }
                    )
                }
            }
            safeUpsertChunked("$baseUrl/rest/v1/life_event_loan_offers", anonKey, token, arr, "life_event_loan_offers", failedTables)
        }

        val attachments = leDao.getAllAttachmentsForBackup()
        if (attachments.isNotEmpty()) {
            val arr = JSONArray().apply {
                attachments.forEach { a ->
                    put(
                        JSONObject().apply {
                            put("id", a.id); put("user_id", userId); put("event_id", a.eventId)
                            put("expense_id", a.expenseId ?: JSONObject.NULL); put("vendor_id", a.vendorId ?: JSONObject.NULL)
                            put("file_name", a.fileName); put("mime_type", a.mimeType)
                            put("byte_size", a.byteSize); put("storage_path", a.storagePath ?: JSONObject.NULL)
                            put("local_uri", a.localUri ?: JSONObject.NULL); put("created_at", a.createdAt)
                            put("deleted_at", a.deletedAt ?: JSONObject.NULL)
                        }
                    )
                }
            }
            safeUpsertChunked("$baseUrl/rest/v1/life_event_attachments", anonKey, token, arr, "life_event_attachments", failedTables)
        }
    }

    // --- Entity JSON serializers & parsers ---

    private fun parseCategories(arr: JSONArray, now: Long): List<CategoryEntity> =
        (0 until arr.length()).map { arr.getJSONObject(it) }.map { o ->
            CategoryEntity(
                id = o.optStringLenient("id", "id"),
                parentId = o.optNullableStringLenient("parentId", "parent_id"),
                name = o.optStringLenient("name", "name"),
                kind = o.optStringLenient("kind", "kind", "EXPENSE"),
                needWant = o.optNullableStringLenient("needWant", "need_want"),
                icon = o.optStringLenient("icon", "icon", "default"),
                color = o.optLongLenient("color", "color", 0xFF8E8E96L),
                archived = o.optBooleanLenient("archived", "archived", false),
                sortOrder = o.optIntLenient("sortOrder", "sort_order", 0),
                budgetLimitMinor = o.optNullableLongLenient("budgetLimitMinor", "budget_limit_minor"),
                updatedAt = o.optLongLenient("updatedAt", "updated_at", 0L),
                deletedAt = o.optNullableLongLenient("deletedAt", "deleted_at"),
            )
        }

    private fun parseAccounts(arr: JSONArray, now: Long): List<AccountEntity> =
        (0 until arr.length()).map { arr.getJSONObject(it) }.map { o ->
            AccountEntity(
                id = o.optStringLenient("id", "id"),
                name = o.optStringLenient("name", "name"),
                type = o.optStringLenient("type", "type", "BANK"),
                institution = o.optNullableStringLenient("institution", "institution"),
                lastFour = o.optNullableStringLenient("lastFour", "last_four"),
                openingBalanceMinor = o.optLongLenient("openingBalanceMinor", "opening_balance_minor", 0L),
                currency = o.optStringLenient("currency", "currency", "INR"),
                includeInNetWorth = o.optBooleanLenient("includeInNetWorth", "include_in_net_worth", true),
                includeInStats = o.optBooleanLenient("includeInStats", "include_in_stats", true),
                archived = o.optBooleanLenient("archived", "archived", false),
                createdAt = o.optLongLenient("createdAt", "created_at", now),
                updatedAt = o.optLongLenient("updatedAt", "updated_at", now),
                accountRole = o.optNullableStringLenient("accountRole", "account_role"),
                bankName = o.optNullableStringLenient("bankName", "bank_name"),
                interestRatePercentBps = o.optIntLenient("interestRatePercentBps", "interest_rate_percent_bps", 0),
                monthlyEmiPaise = o.optLongLenient("monthlyEmiPaise", "monthly_emi_paise", 0L),
                outstandingPaise = o.optLongLenient("outstandingPaise", "outstanding_paise", 0L),
                isBnpl = o.optBooleanLenient("isBnpl", "is_bnpl", false),
                deletedAt = o.optNullableLongLenient("deletedAt", "deleted_at"),
            )
        }

    private fun parseTxns(arr: JSONArray, now: Long): List<TxnEntity> =
        (0 until arr.length()).map { arr.getJSONObject(it) }.map { o ->
            val dateStr = o.optStringLenient("localDate", "local_date", o.optStringLenient("date", "date"))
            TxnEntity(
                id = o.optStringLenient("id", "id"),
                type = o.optStringLenient("type", "type", "EXPENSE"),
                amountMinor = o.optLongLenient("amountMinor", "amount_minor", 0L),
                currency = o.optStringLenient("currency", "currency", "INR"),
                localDate = if (dateStr.length >= 10) dateStr.substring(0, 10) else dateStr,
                localTime = o.optStringLenient("localTime", "local_time", "00:00"),
                accountId = o.optStringLenient("accountId", "account_id"),
                toAccountId = o.optNullableStringLenient("toAccountId", "to_account_id"),
                categoryId = o.optNullableStringLenient("categoryId", "category_id"),
                merchant = o.optNullableStringLenient("merchant", "merchant"),
                description = o.optNullableStringLenient("description", "description"),
                notes = o.optNullableStringLenient("notes", "notes"),
                paymentMethod = o.optNullableStringLenient("paymentMethod", "payment_method"),
                needWant = o.optNullableStringLenient("needWant", "need_want"),
                imported = o.optBooleanLenient("imported", "imported", false),
                source = o.optStringLenient("source", "source", "WEB_SYNC"),
                createdAt = o.optLongLenient("createdAt", "created_at", now),
                updatedAt = o.optLongLenient("updatedAt", "updated_at", now),
                deletedAt = o.optNullableLongLenient("deletedAt", "deleted_at"),
                jarBucket = o.optNullableStringLenient("jarBucket", "jar_bucket"),
                spendEmotionTag = o.optNullableStringLenient("spendEmotionTag", "spend_emotion_tag"),
                paymentRail = o.optNullableStringLenient("paymentRail", "payment_rail"),
                rrn = o.optNullableStringLenient("rrn", "rrn"),
                counterpartyName = o.optNullableStringLenient("counterpartyName", "counterparty_name"),
                vpa = o.optNullableStringLenient("vpa", "vpa"),
                importBatchId = o.optNullableStringLenient("importBatchId", "import_batch_id"),
                userOverridden = o.optBooleanLenient("userOverridden", "user_overridden", false),
                isRecurringMandate = o.optBooleanLenient("isRecurringMandate", "is_recurring_mandate", false),
            )
        }

    private fun parseJournalEntries(arr: JSONArray): List<JournalEntryEntity> =
        (0 until arr.length()).map { arr.getJSONObject(it) }.map { o ->
            JournalEntryEntity(
                txnId = o.optStringLenient("txnId", "txn_id"),
                accountId = o.optNullableStringLenient("accountId", "account_id"),
                categoryId = o.optNullableStringLenient("categoryId", "category_id"),
                amountMinor = o.optLongLenient("amountMinor", "amount_minor", 0L),
            )
        }

    private fun parseGoals(arr: JSONArray, now: Long): List<GoalEntity> =
        (0 until arr.length()).map { arr.getJSONObject(it) }.map { o ->
            GoalEntity(
                id = o.optStringLenient("id", "id"),
                name = o.optStringLenient("name", "name"),
                targetAmountMinor = o.optLongLenient("targetAmountMinor", "target_amount_minor", 0L),
                currentAmountMinor = o.optLongLenient("currentAmountMinor", "current_amount_minor", 0L),
                plannedMonthlyContributionMinor = o.optLongLenient("plannedMonthlyContributionMinor", "planned_monthly_contribution_minor", 0L),
                currency = o.optStringLenient("currency", "currency", "INR"),
                targetDate = o.optStringLenient("targetDate", "target_date"),
                archived = o.optBooleanLenient("archived", "archived", false),
                createdAt = o.optLongLenient("createdAt", "created_at", now),
                updatedAt = o.optLongLenient("updatedAt", "updated_at", now),
                deletedAt = o.optNullableLongLenient("deletedAt", "deleted_at"),
            )
        }

    private fun parseDebts(arr: JSONArray, now: Long): List<DebtEntity> =
        (0 until arr.length()).map { arr.getJSONObject(it) }.map { o ->
            DebtEntity(
                id = o.optStringLenient("id", "id"),
                name = o.optStringLenient("name", "name"),
                principalMinor = o.optLongLenient("principalMinor", "principal_minor", 0L),
                currentBalanceMinor = o.optLongLenient("currentBalanceMinor", "current_balance_minor", 0L),
                annualPercent = o.optStringLenient("annualPercent", "annual_percent", "0"),
                expectedMonthlyPaymentMinor = o.optLongLenient("expectedMonthlyPaymentMinor", "expected_monthly_payment_minor", 0L),
                currency = o.optStringLenient("currency", "currency", "INR"),
                archived = o.optBooleanLenient("archived", "archived", false),
                createdAt = o.optLongLenient("createdAt", "created_at", now),
                updatedAt = o.optLongLenient("updatedAt", "updated_at", now),
                deletedAt = o.optNullableLongLenient("deletedAt", "deleted_at"),
            )
        }

    private fun parseChits(arr: JSONArray, now: Long): List<ChitFundEntity> =
        (0 until arr.length()).map { arr.getJSONObject(it) }.map { o ->
            ChitFundEntity(
                id = o.optStringLenient("id", "id"),
                name = o.optStringLenient("name", "name"),
                totalMonths = o.optIntLenient("totalMonths", "total_months", 20),
                startMonth = o.optStringLenient("startMonth", "start_month", "2026-10"),
                monthlyContributionMinor = o.optLongLenient("monthlyContributionMinor", "monthly_contribution_minor", 0L),
                currency = o.optStringLenient("currency", "currency", "INR"),
                active = o.optBooleanLenient("active", "active", true),
                createdAt = o.optLongLenient("createdAt", "created_at", now),
                updatedAt = o.optLongLenient("updatedAt", "updated_at", now),
                deletedAt = o.optNullableLongLenient("deletedAt", "deleted_at"),
            )
        }

    private fun parseRecurring(arr: JSONArray, now: Long): List<RecurringTxnEntity> =
        (0 until arr.length()).map { arr.getJSONObject(it) }.map { o ->
            val phRaw = o.opt("price_history")?.takeIf { it != JSONObject.NULL }?.toString()
                ?: o.optNullableStringLenient("priceHistory", "price_history")
                ?: "[]"
            RecurringTxnEntity(
                id = o.optStringLenient("id", "id"),
                type = o.optStringLenient("type", "type", "EXPENSE"),
                amountMinor = o.optLongLenient("amountMinor", "amount_minor", 0L),
                currency = o.optStringLenient("currency", "currency", "INR"),
                accountId = o.optStringLenient("accountId", "account_id"),
                categoryId = o.optNullableStringLenient("categoryId", "category_id"),
                description = o.optNullableStringLenient("description", "description"),
                frequency = o.optStringLenient("frequency", "frequency", "MONTHLY"),
                nextRunDate = o.optStringLenient("nextRunDate", "next_run_date", "2026-10-01"),
                active = o.optBooleanLenient("active", "active", true),
                createdAt = o.optLongLenient("createdAt", "created_at", now),
                updatedAt = o.optLongLenient("updatedAt", "updated_at", now),
                autoPost = o.optBooleanLenient("autoPost", "auto_post", false),
                renewalDate = o.optNullableStringLenient("renewalDate", "renewal_date"),
                reminderDaysBefore = o.optIntLenient("reminderDaysBefore", "reminder_days_before", 3),
                cancellationNotes = o.optNullableStringLenient("cancellationNotes", "cancellation_notes"),
                archived = o.optBooleanLenient("archived", "archived", false),
                lastAmountMinor = o.optNullableLongLenient("lastAmountMinor", "last_amount_minor"),
                priceHistoryJson = phRaw,
                deletedAt = o.optNullableLongLenient("deletedAt", "deleted_at"),
            )
        }

    private fun accountToJson(a: AccountEntity, userId: String) = JSONObject().apply {
        put("id", a.id)
        put("user_id", userId)
        put("name", a.name)
        put("type", a.type)
        put("institution", a.institution ?: JSONObject.NULL)
        put("last_four", a.lastFour ?: JSONObject.NULL)
        put("opening_balance_minor", a.openingBalanceMinor)
        put("currency", a.currency)
        put("include_in_net_worth", a.includeInNetWorth)
        put("include_in_stats", a.includeInStats)
        put("archived", a.archived)
        put("account_role", a.accountRole ?: JSONObject.NULL)
        put("bank_name", a.bankName ?: JSONObject.NULL)
        put("interest_rate_percent_bps", a.interestRatePercentBps)
        put("monthly_emi_paise", a.monthlyEmiPaise)
        put("outstanding_paise", a.outstandingPaise)
        put("is_bnpl", a.isBnpl)
        put("created_at", a.createdAt)
        put("updated_at", a.updatedAt)
        put("deleted_at", a.deletedAt ?: JSONObject.NULL)
    }

    private fun categoryToJson(c: CategoryEntity, userId: String) = JSONObject().apply {
        put("id", c.id)
        put("user_id", userId)
        put("parent_id", c.parentId ?: JSONObject.NULL)
        put("name", c.name)
        put("kind", c.kind)
        put("need_want", c.needWant ?: JSONObject.NULL)
        put("icon", c.icon)
        put("color", c.color)
        put("archived", c.archived)
        put("sort_order", c.sortOrder)
        put("budget_limit_minor", c.budgetLimitMinor ?: JSONObject.NULL)
        put("updated_at", c.updatedAt)
        put("deleted_at", c.deletedAt ?: JSONObject.NULL)
    }

    private fun txnToJson(t: TxnEntity, userId: String) = JSONObject().apply {
        put("id", t.id)
        put("user_id", userId)
        put("type", t.type)
        put("amount_minor", t.amountMinor)
        put("currency", t.currency)
        put("local_date", t.localDate)
        put("local_time", t.localTime)
        put("account_id", t.accountId)
        put("to_account_id", t.toAccountId ?: JSONObject.NULL)
        put("category_id", t.categoryId ?: JSONObject.NULL)
        put("merchant", t.merchant ?: JSONObject.NULL)
        put("description", t.description ?: JSONObject.NULL)
        put("notes", t.notes ?: JSONObject.NULL)
        put("payment_method", t.paymentMethod ?: JSONObject.NULL)
        put("need_want", t.needWant ?: JSONObject.NULL)
        put("imported", t.imported)
        put("source", t.source)
        put("jar_bucket", t.jarBucket ?: JSONObject.NULL)
        put("spend_emotion_tag", t.spendEmotionTag ?: JSONObject.NULL)
        put("payment_rail", t.paymentRail ?: JSONObject.NULL)
        put("rrn", t.rrn ?: JSONObject.NULL)
        put("counterparty_name", t.counterpartyName ?: JSONObject.NULL)
        put("vpa", t.vpa ?: JSONObject.NULL)
        put("import_batch_id", t.importBatchId ?: JSONObject.NULL)
        put("user_overridden", t.userOverridden)
        put("is_recurring_mandate", t.isRecurringMandate)
        put("created_at", t.createdAt)
        put("updated_at", t.updatedAt)
        put("deleted_at", t.deletedAt ?: JSONObject.NULL)
    }

    private fun goalToJson(g: GoalEntity, userId: String) = JSONObject().apply {
        put("id", g.id)
        put("user_id", userId)
        put("name", g.name)
        put("target_amount_minor", g.targetAmountMinor)
        put("current_amount_minor", g.currentAmountMinor)
        put("planned_monthly_contribution_minor", g.plannedMonthlyContributionMinor)
        put("currency", g.currency)
        put("target_date", g.targetDate)
        put("archived", g.archived)
        put("created_at", g.createdAt)
        put("updated_at", g.updatedAt)
        put("deleted_at", g.deletedAt ?: JSONObject.NULL)
    }

    private fun debtToJson(d: DebtEntity, userId: String) = JSONObject().apply {
        put("id", d.id)
        put("user_id", userId)
        put("name", d.name)
        put("principal_minor", d.principalMinor)
        put("current_balance_minor", d.currentBalanceMinor)
        put("annual_percent", d.annualPercent)
        put("expected_monthly_payment_minor", d.expectedMonthlyPaymentMinor)
        put("currency", d.currency)
        put("archived", d.archived)
        put("created_at", d.createdAt)
        put("updated_at", d.updatedAt)
        put("deleted_at", d.deletedAt ?: JSONObject.NULL)
    }

    private fun chitToJson(c: ChitFundEntity, userId: String) = JSONObject().apply {
        put("id", c.id)
        put("user_id", userId)
        put("name", c.name)
        put("total_months", c.totalMonths)
        put("start_month", c.startMonth)
        put("monthly_contribution_minor", c.monthlyContributionMinor)
        put("currency", c.currency)
        put("active", c.active)
        put("created_at", c.createdAt)
        put("updated_at", c.updatedAt)
        put("deleted_at", c.deletedAt ?: JSONObject.NULL)
    }

    private fun recurringToJson(r: RecurringTxnEntity, userId: String) = JSONObject().apply {
        val phArr = runCatching { JSONArray(r.priceHistoryJson) }.getOrElse { JSONArray() }
        put("id", r.id)
        put("user_id", userId)
        put("type", r.type)
        put("amount_minor", r.amountMinor)
        put("currency", r.currency)
        put("account_id", r.accountId)
        put("category_id", r.categoryId ?: JSONObject.NULL)
        put("description", r.description ?: JSONObject.NULL)
        put("frequency", r.frequency)
        put("next_run_date", r.nextRunDate)
        put("active", r.active)
        put("auto_post", r.autoPost)
        put("renewal_date", r.renewalDate ?: JSONObject.NULL)
        put("reminder_days_before", r.reminderDaysBefore)
        put("cancellation_notes", r.cancellationNotes ?: JSONObject.NULL)
        put("archived", r.archived)
        put("last_amount_minor", r.lastAmountMinor ?: JSONObject.NULL)
        put("price_history", phArr)
        put("created_at", r.createdAt)
        put("updated_at", r.updatedAt)
        put("deleted_at", r.deletedAt ?: JSONObject.NULL)
    }

    // --- HTTP transport helpers ---

    private fun safeUpsertChunked(
        urlString: String,
        anonKey: String,
        token: String,
        data: JSONArray,
        tableName: String,
        failedTables: MutableList<String>,
    ): Boolean {
        if (data.length() == 0) return true
        return try {
            var offset = 0
            val chunkSize = 200
            while (offset < data.length()) {
                val end = minOf(offset + chunkSize, data.length())
                val chunk = JSONArray()
                for (i in offset until end) chunk.put(data.get(i))
                httpPostUpsert(urlString, anonKey, token, chunk)
                offset = end
            }
            true
        } catch (u: UnauthorizedException) {
            throw u
        } catch (_: Exception) {
            failedTables.add(tableName)
            false
        }
    }

    private fun safeInsertChunked(
        urlString: String,
        anonKey: String,
        token: String,
        data: JSONArray,
        tableName: String,
        failedTables: MutableList<String>,
    ): Boolean {
        if (data.length() == 0) return true
        return try {
            var offset = 0
            val chunkSize = 200
            while (offset < data.length()) {
                val end = minOf(offset + chunkSize, data.length())
                val chunk = JSONArray()
                for (i in offset until end) chunk.put(data.get(i))
                httpPostInsert(urlString, anonKey, token, chunk)
                offset = end
            }
            true
        } catch (u: UnauthorizedException) {
            throw u
        } catch (_: Exception) {
            failedTables.add(tableName)
            false
        }
    }

    private fun httpGetPaged(urlString: String, anonKey: String, token: String): JSONArray {
        val pageSize = 1000
        var offset = 0
        val merged = JSONArray()
        while (true) {
            val batch = httpGet(urlString, anonKey, token, "$offset-${offset + pageSize - 1}")
            for (i in 0 until batch.length()) {
                merged.put(batch.get(i))
            }
            if (batch.length() < pageSize) break
            offset += pageSize
        }
        return merged
    }

    private fun httpGet(urlString: String, anonKey: String, token: String, rangeHeader: String? = null): JSONArray {
        val conn = (URL(urlString).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            setRequestProperty("apikey", anonKey)
            setRequestProperty("Authorization", "Bearer $token")
            setRequestProperty("Accept", "application/json")
            if (rangeHeader != null) {
                setRequestProperty("Range", rangeHeader)
                setRequestProperty("Range-Unit", "items")
            }
            connectTimeout = 15000
            readTimeout = 20000
        }
        return try {
            val code = conn.responseCode
            if (code == 401) throw UnauthorizedException("HTTP 401")
            if (code !in 200..299) {
                val err = conn.errorStream?.bufferedReader()?.use { it.readText() } ?: "HTTP $code"
                throw IllegalStateException("Cloud fetch failed ($code): $err")
            }
            JSONArray(conn.inputStream.bufferedReader().use { it.readText() })
        } finally {
            conn.disconnect()
        }
    }

    private fun httpPostInsert(urlString: String, anonKey: String, token: String, data: JSONArray) {
        httpPostInternal(urlString, anonKey, token, data, "resolution=ignore-duplicates,return=minimal")
    }

    private fun httpPostUpsert(urlString: String, anonKey: String, token: String, data: JSONArray) {
        httpPostInternal(urlString, anonKey, token, data, "resolution=merge-duplicates,return=minimal")
    }

    private fun httpPostInternal(urlString: String, anonKey: String, token: String, data: JSONArray, prefer: String) {
        val conn = (URL(urlString).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            doOutput = true
            setRequestProperty("apikey", anonKey)
            setRequestProperty("Authorization", "Bearer $token")
            setRequestProperty("Content-Type", "application/json")
            setRequestProperty("Prefer", prefer)
            connectTimeout = 15000
            readTimeout = 25000
        }
        try {
            conn.outputStream.use { it.write(data.toString().toByteArray(Charsets.UTF_8)) }
            val code = conn.responseCode
            if (code == 401) throw UnauthorizedException("HTTP 401")
            if (code !in 200..299) {
                val err = conn.errorStream?.bufferedReader()?.use { it.readText() } ?: "HTTP $code"
                throw IllegalStateException("Cloud sync failed ($code): $err")
            }
        } finally {
            conn.disconnect()
        }
    }

    private fun httpDelete(urlString: String, anonKey: String, token: String) {
        val conn = (URL(urlString).openConnection() as HttpURLConnection).apply {
            requestMethod = "DELETE"
            setRequestProperty("apikey", anonKey)
            setRequestProperty("Authorization", "Bearer $token")
            setRequestProperty("Prefer", "return=minimal")
            connectTimeout = 15000
            readTimeout = 15000
        }
        try {
            val code = conn.responseCode
            if (code == 401) throw UnauthorizedException("HTTP 401")
            if (code !in 200..299) {
                val err = conn.errorStream?.bufferedReader()?.use { it.readText() } ?: "HTTP $code"
                throw IllegalStateException("Cloud delete failed ($code): $err")
            }
        } finally {
            conn.disconnect()
        }
    }

    private fun JSONObject.optStringLenient(camel: String, snake: String, default: String = ""): String {
        return when {
            has(camel) && !isNull(camel) -> optString(camel, default)
            has(snake) && !isNull(snake) -> optString(snake, default)
            else -> default
        }
    }

    private fun JSONObject.optNullableStringLenient(camel: String, snake: String): String? {
        val v = when {
            has(camel) && !isNull(camel) -> optString(camel)
            has(snake) && !isNull(snake) -> optString(snake)
            else -> null
        }
        return if (v == null || v == "null" || v.isBlank()) null else v
    }

    private fun JSONObject.optNullableLongLenient(camel: String, snake: String): Long? {
        if (has(camel) && !isNull(camel)) {
            val v = opt(camel)
            if (v is Number) return v.toLong()
            if (v is String) return v.toLongOrNull()
        }
        if (has(snake) && !isNull(snake)) {
            val v = opt(snake)
            if (v is Number) return v.toLong()
            if (v is String) return v.toLongOrNull()
        }
        return null
    }

    private fun JSONObject.optLongLenient(camel: String, snake: String, default: Long = 0L): Long {
        return optNullableLongLenient(camel, snake) ?: default
    }

    private fun JSONObject.optIntLenient(camel: String, snake: String, default: Int = 0): Int {
        if (has(camel) && !isNull(camel)) {
            val v = opt(camel)
            if (v is Number) return v.toInt()
            if (v is String) return v.toIntOrNull() ?: default
        }
        if (has(snake) && !isNull(snake)) {
            val v = opt(snake)
            if (v is Number) return v.toInt()
            if (v is String) return v.toIntOrNull() ?: default
        }
        return default
    }

    private fun JSONObject.optBooleanLenient(camel: String, snake: String, default: Boolean = false): Boolean {
        if (has(camel) && !isNull(camel)) return optBoolean(camel, default)
        if (has(snake) && !isNull(snake)) return optBoolean(snake, default)
        return default
    }
}
