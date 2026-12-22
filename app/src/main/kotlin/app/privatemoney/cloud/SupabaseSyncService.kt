package app.privatemoney.cloud

import android.content.Context
import androidx.room.withTransaction
import app.privatemoney.data.AppSettings
import app.privatemoney.data.local.AccountEntity
import app.privatemoney.data.local.AppDatabase
import app.privatemoney.data.local.CategoryEntity
import app.privatemoney.data.local.ChitFundEntity
import app.privatemoney.data.local.DebtEntity
import app.privatemoney.data.local.GoalEntity
import app.privatemoney.data.local.JournalEntryEntity
import app.privatemoney.data.local.LifeEventCategoryBudgetEntity
import app.privatemoney.data.local.LifeEventCategoryEntity
import app.privatemoney.data.local.LifeEventContributionEntity
import app.privatemoney.data.local.LifeEventDateEntity
import app.privatemoney.data.local.LifeEventEntity
import app.privatemoney.data.local.LifeEventExpenseEntity
import app.privatemoney.data.local.LifeEventLoanOfferEntity
import app.privatemoney.data.local.LifeEventPaymentEntity
import app.privatemoney.data.local.LifeEventSavingsAllocationEntity
import app.privatemoney.data.local.LifeEventVendorEntity
import app.privatemoney.data.local.RecurringTxnEntity
import app.privatemoney.data.local.TxnEntity
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL

data class SyncResult(
    val accountsPulled: Int = 0,
    val txnsPulled: Int = 0,
    val accountsPushed: Int = 0,
    val txnsPushed: Int = 0,
    val chitsPulled: Int = 0,
    val recurringPulled: Int = 0,
    val isSuccess: Boolean = true,
    val errorMessage: String? = null,
)

/**
 * High-performance, idempotent bidirectional synchronization service between
 * Android Room SQLite and Supabase PostgreSQL tables.
 */
class SupabaseSyncService(
    private val context: Context,
    private val db: AppDatabase,
    private val settings: AppSettings = AppSettings(context),
) {

    suspend fun syncAll(): SyncResult = withContext(Dispatchers.IO) {
        val userId = settings.supabaseUserId
        val token = settings.supabaseAccessToken
        val url = settings.supabaseUrl.ifBlank { AppSettings.DEFAULT_SUPABASE_URL }.trimEnd('/')
        val anonKey = settings.supabaseAnonKey

        if (userId.isNullOrBlank() || token.isNullOrBlank()) {
            val res = SyncResult(isSuccess = false, errorMessage = "Please sign in with your email to sync.")
            settings.lastSyncStatus = "NOT_AUTHENTICATED"
            return@withContext res
        }

        if (anonKey.isBlank()) {
            val res = SyncResult(isSuccess = false, errorMessage = "Supabase Anon Key is missing.")
            settings.lastSyncStatus = "CONFIG_MISSING"
            return@withContext res
        }

        if (!url.startsWith("https://", ignoreCase = true)) {
            val res = SyncResult(isSuccess = false, errorMessage = "Supabase URL must use HTTPS.")
            settings.lastSyncStatus = "CONFIG_INVALID"
            return@withContext res
        }

        try {
            // Step 1: Pull from Supabase
            val pullResult = pullFromSupabase(url, anonKey, token, userId)

            // Step 2: Push local changes up to Supabase
            val pushResult = pushToSupabase(url, anonKey, token, userId)

            settings.lastSyncTimestamp = System.currentTimeMillis()
            settings.lastSyncStatus = "SUCCESS"

            SyncResult(
                accountsPulled = pullResult.accountsPulled,
                txnsPulled = pullResult.txnsPulled,
                accountsPushed = pushResult.accountsPushed,
                txnsPushed = pushResult.txnsPushed,
                chitsPulled = pullResult.chitsPulled,
                recurringPulled = pullResult.recurringPulled,
                isSuccess = true,
            )
        } catch (e: Exception) {
            val msg = e.message ?: "Sync encountered an unexpected error"
            settings.lastSyncStatus = "FAILED"
            SyncResult(isSuccess = false, errorMessage = msg)
        }
    }

    private suspend fun pullFromSupabase(
        baseUrl: String,
        anonKey: String,
        token: String,
        userId: String,
    ): SyncResult {
        // 1. Categories
        val categoriesJson = httpGet("$baseUrl/rest/v1/user_categories?user_id=eq.$userId&archived=eq.false", anonKey, token)
        val categoryEntities = mutableListOf<CategoryEntity>()
        for (i in 0 until categoriesJson.length()) {
            val o = categoriesJson.getJSONObject(i)
            categoryEntities.add(
                CategoryEntity(
                    id = o.optStringLenient("id", "id"),
                    parentId = o.optNullableStringLenient("parentId", "parent_id"),
                    name = o.optStringLenient("name", "name"),
                    kind = o.optStringLenient("kind", "kind", "EXPENSE"),
                    needWant = o.optNullableStringLenient("needWant", "need_want"),
                    icon = o.optStringLenient("icon", "icon", "category"),
                    color = o.optLongLenient("color", "color", 0xFF8E8E96),
                    archived = o.optBooleanLenient("archived", "archived", false),
                    sortOrder = o.optIntLenient("sortOrder", "sort_order", 0),
                )
            )
        }

        // 2. Accounts
        val accountsJson = httpGet("$baseUrl/rest/v1/user_accounts?user_id=eq.$userId&archived=eq.false", anonKey, token)
        val accountEntities = mutableListOf<AccountEntity>()
        for (i in 0 until accountsJson.length()) {
            val o = accountsJson.getJSONObject(i)
            accountEntities.add(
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
                    createdAt = o.optLongLenient("createdAt", "created_at", System.currentTimeMillis()),
                    updatedAt = o.optLongLenient("updatedAt", "updated_at", System.currentTimeMillis()),
                )
            )
        }

        // 3. Transactions (paginated to prevent PostgREST 1000-row truncation)
        val txnsJson = httpGetPaged("$baseUrl/rest/v1/user_transactions?user_id=eq.$userId&deleted_at=is.null&order=created_at.asc", anonKey, token)
        val txnEntities = mutableListOf<TxnEntity>()
        for (i in 0 until txnsJson.length()) {
            val o = txnsJson.getJSONObject(i)
            val dateStr = o.optStringLenient("localDate", "local_date", o.optStringLenient("date", "date"))
            txnEntities.add(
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
                    createdAt = o.optLongLenient("createdAt", "created_at", System.currentTimeMillis()),
                    updatedAt = o.optLongLenient("updatedAt", "updated_at", System.currentTimeMillis()),
                    deletedAt = null,
                )
            )
        }

        // 4. Journal Entries (paginated)
        val journalJson = httpGetPaged("$baseUrl/rest/v1/user_journal_entries?user_id=eq.$userId&order=row_id.asc", anonKey, token)
        val journalEntities = mutableListOf<JournalEntryEntity>()
        for (i in 0 until journalJson.length()) {
            val o = journalJson.getJSONObject(i)
            journalEntities.add(
                JournalEntryEntity(
                    txnId = o.optStringLenient("txnId", "txn_id"),
                    accountId = o.optNullableStringLenient("accountId", "account_id"),
                    categoryId = o.optNullableStringLenient("categoryId", "category_id"),
                    amountMinor = o.optLongLenient("amountMinor", "amount_minor", 0L),
                )
            )
        }

        // 5. Goals
        val goalsJson = httpGet("$baseUrl/rest/v1/user_goals?user_id=eq.$userId&archived=eq.false", anonKey, token)
        val goalEntities = mutableListOf<GoalEntity>()
        for (i in 0 until goalsJson.length()) {
            val o = goalsJson.getJSONObject(i)
            goalEntities.add(
                GoalEntity(
                    id = o.optStringLenient("id", "id"),
                    name = o.optStringLenient("name", "name"),
                    targetAmountMinor = o.optLongLenient("targetAmountMinor", "target_amount_minor", 0L),
                    currentAmountMinor = o.optLongLenient("currentAmountMinor", "current_amount_minor", 0L),
                    plannedMonthlyContributionMinor = o.optLongLenient("plannedMonthlyContributionMinor", "planned_monthly_contribution_minor", 0L),
                    currency = o.optStringLenient("currency", "currency", "INR"),
                    targetDate = o.optStringLenient("targetDate", "target_date"),
                    archived = o.optBooleanLenient("archived", "archived", false),
                    createdAt = o.optLongLenient("createdAt", "created_at", System.currentTimeMillis()),
                    updatedAt = o.optLongLenient("updatedAt", "updated_at", System.currentTimeMillis()),
                )
            )
        }

        // 6. Debts
        val debtsJson = httpGet("$baseUrl/rest/v1/user_debts?user_id=eq.$userId&archived=eq.false", anonKey, token)
        val debtEntities = mutableListOf<DebtEntity>()
        for (i in 0 until debtsJson.length()) {
            val o = debtsJson.getJSONObject(i)
            debtEntities.add(
                DebtEntity(
                    id = o.optStringLenient("id", "id"),
                    name = o.optStringLenient("name", "name"),
                    principalMinor = o.optLongLenient("principalMinor", "principal_minor", 0L),
                    currentBalanceMinor = o.optLongLenient("currentBalanceMinor", "current_balance_minor", 0L),
                    annualPercent = o.optStringLenient("annualPercent", "annual_percent", "0"),
                    expectedMonthlyPaymentMinor = o.optLongLenient("expectedMonthlyPaymentMinor", "expected_monthly_payment_minor", 0L),
                    currency = o.optStringLenient("currency", "currency", "INR"),
                    archived = o.optBooleanLenient("archived", "archived", false),
                    createdAt = o.optLongLenient("createdAt", "created_at", System.currentTimeMillis()),
                    updatedAt = o.optLongLenient("updatedAt", "updated_at", System.currentTimeMillis()),
                )
            )
        }

        // 7. Chit Funds
        val chitsJson = httpGet("$baseUrl/rest/v1/user_chit_funds?user_id=eq.$userId&active=eq.true", anonKey, token)
        val chitEntities = mutableListOf<ChitFundEntity>()
        for (i in 0 until chitsJson.length()) {
            val o = chitsJson.getJSONObject(i)
            chitEntities.add(
                ChitFundEntity(
                    id = o.optStringLenient("id", "id"),
                    name = o.optStringLenient("name", "name"),
                    totalMonths = o.optIntLenient("totalMonths", "total_months", 20),
                    startMonth = o.optStringLenient("startMonth", "start_month", "2026-10"),
                    monthlyContributionMinor = o.optLongLenient("monthlyContributionMinor", "monthly_contribution_minor", 0L),
                    currency = o.optStringLenient("currency", "currency", "INR"),
                    active = o.optBooleanLenient("active", "active", true),
                    createdAt = o.optLongLenient("createdAt", "created_at", System.currentTimeMillis()),
                    updatedAt = o.optLongLenient("updatedAt", "updated_at", System.currentTimeMillis()),
                )
            )
        }

        // 8. Recurring Transactions
        val recurringJson = httpGet("$baseUrl/rest/v1/user_recurring_transactions?user_id=eq.$userId&active=eq.true", anonKey, token)
        val recurringEntities = mutableListOf<RecurringTxnEntity>()
        for (i in 0 until recurringJson.length()) {
            val o = recurringJson.getJSONObject(i)
            recurringEntities.add(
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
                    createdAt = o.optLongLenient("createdAt", "created_at", System.currentTimeMillis()),
                    updatedAt = o.optLongLenient("updatedAt", "updated_at", System.currentTimeMillis()),
                    autoPost = o.optBooleanLenient("autoPost", "auto_post", false),
                )
            )
        }

        val (newTxnsCount, balancedNewTxns) = db.withTransaction {
            // Deduplicate against ALL local transactions (including soft-deleted) so deleted txns never duplicate journal legs
            val existingTxns = db.ledgerDao().getAllIncludingDeletedForBackup().map { it.id }.toSet()
            val candidateNewTxns = txnEntities.filter { it.id.isNotBlank() && !existingTxns.contains(it.id) }
            val entriesByTxn = journalEntities.groupBy { it.txnId }
            val validNewTxns = candidateNewTxns.filter { t ->
                val legs = entriesByTxn[t.id].orEmpty()
                legs.isNotEmpty() && legs.sumOf { it.amountMinor } == 0L
            }
            val newTxnIds = validNewTxns.map { it.id }.toSet()
            val newJournalEntries = journalEntities.filter { newTxnIds.contains(it.txnId) }

            if (categoryEntities.isNotEmpty()) {
                db.categoryDao().insertAll(categoryEntities)
            }
            if (accountEntities.isNotEmpty()) {
                db.accountDao().restoreAccounts(accountEntities)
            }
            if (validNewTxns.isNotEmpty()) {
                db.ledgerDao().restoreTxns(validNewTxns)
            }
            if (newJournalEntries.isNotEmpty()) {
                db.ledgerDao().restoreEntries(newJournalEntries)
            }
            if (goalEntities.isNotEmpty()) {
                db.goalDao().restoreGoals(goalEntities)
            }
            if (debtEntities.isNotEmpty()) {
                db.debtDao().restoreDebts(debtEntities)
            }
            if (chitEntities.isNotEmpty()) {
                db.chitFundDao().restoreChitFunds(chitEntities)
            }
            if (recurringEntities.isNotEmpty()) {
                db.recurringTxnDao().restoreRecurringTxns(recurringEntities)
            }
            validNewTxns.size to validNewTxns
        }

        pullLifeEventsFromSupabase(baseUrl, anonKey, token, userId)

        return SyncResult(
            accountsPulled = accountEntities.size,
            txnsPulled = newTxnsCount,
            chitsPulled = chitEntities.size,
            recurringPulled = recurringEntities.size,
        )
    }

    private suspend fun pushToSupabase(
        baseUrl: String,
        anonKey: String,
        token: String,
        userId: String,
    ): SyncResult {
        val accounts = db.accountDao().getAllForBackup()
        val txns = db.ledgerDao().getAllIncludingDeletedForBackup()
        val entries = db.ledgerDao().getAllEntriesForBackup()
        val goals = db.goalDao().getAllForBackup()
        val debts = db.debtDao().getAllForBackup()
        val categories = db.categoryDao().getAllForBackup()

        // Upsert categories
        if (categories.isNotEmpty()) {
            val arr = JSONArray()
            categories.forEach { c ->
                arr.put(JSONObject().apply {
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
                })
            }
            httpPostUpsert("$baseUrl/rest/v1/user_categories", anonKey, token, arr)
        }

        // Upsert accounts
        if (accounts.isNotEmpty()) {
            val arr = JSONArray()
            accounts.forEach { a ->
                arr.put(JSONObject().apply {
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
                    put("created_at", a.createdAt)
                    put("updated_at", a.updatedAt)
                })
            }
            httpPostUpsert("$baseUrl/rest/v1/user_accounts", anonKey, token, arr)
        }

        // Upsert transactions
        if (txns.isNotEmpty()) {
            val arr = JSONArray()
            txns.forEach { t ->
                arr.put(JSONObject().apply {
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
                    put("created_at", t.createdAt)
                    put("updated_at", t.updatedAt)
                    put("deleted_at", t.deletedAt ?: JSONObject.NULL)
                })
            }
            httpPostUpsert("$baseUrl/rest/v1/user_transactions", anonKey, token, arr)
        }

        // Insert only journal entries whose composite key is not yet present on Supabase (avoids 23505 HTTP 409)
        if (entries.isNotEmpty()) {
            val remoteJson = httpGet(
                "$baseUrl/rest/v1/user_journal_entries?select=txn_id,account_id,category_id&user_id=eq.$userId",
                anonKey,
                token,
            )
            val existingRemoteKeys = HashSet<String>(remoteJson.length() * 2 + 1)
            for (i in 0 until remoteJson.length()) {
                val r = remoteJson.getJSONObject(i)
                val k = "${r.optString("txn_id")}|${if (r.isNull("account_id")) "" else r.optString("account_id")}|${if (r.isNull("category_id")) "" else r.optString("category_id")}"
                existingRemoteKeys.add(k)
            }
            val arr = JSONArray()
            entries.forEach { j ->
                val k = "${j.txnId}|${j.accountId ?: ""}|${j.categoryId ?: ""}"
                if (!existingRemoteKeys.contains(k)) {
                    arr.put(JSONObject().apply {
                        put("user_id", userId)
                        put("txn_id", j.txnId)
                        put("account_id", j.accountId ?: JSONObject.NULL)
                        put("category_id", j.categoryId ?: JSONObject.NULL)
                        put("amount_minor", j.amountMinor)
                    })
                }
            }
            if (arr.length() > 0) {
                httpPostInsert("$baseUrl/rest/v1/user_journal_entries", anonKey, token, arr)
            }
        }

        // Upsert goals
        if (goals.isNotEmpty()) {
            val arr = JSONArray()
            goals.forEach { g ->
                arr.put(JSONObject().apply {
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
                })
            }
            httpPostUpsert("$baseUrl/rest/v1/user_goals", anonKey, token, arr)
        }

        // Upsert debts
        if (debts.isNotEmpty()) {
            val arr = JSONArray()
            debts.forEach { d ->
                arr.put(JSONObject().apply {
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
                })
            }
            httpPostUpsert("$baseUrl/rest/v1/user_debts", anonKey, token, arr)
        }

        // Upsert chit funds
        val chits = db.chitFundDao().getAllForBackup()
        if (chits.isNotEmpty()) {
            val arr = JSONArray()
            chits.forEach { c ->
                arr.put(JSONObject().apply {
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
                })
            }
            httpPostUpsert("$baseUrl/rest/v1/user_chit_funds", anonKey, token, arr)
        }

        // Upsert recurring transactions
        val recurring = db.recurringTxnDao().getAllForBackup()
        if (recurring.isNotEmpty()) {
            val arr = JSONArray()
            recurring.forEach { r ->
                arr.put(JSONObject().apply {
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
                    put("auto_post", r.autoPost)
                    put("active", r.active)
                    put("created_at", r.createdAt)
                    put("updated_at", r.updatedAt)
                })
            }
            httpPostUpsert("$baseUrl/rest/v1/user_recurring_transactions", anonKey, token, arr)
        }

        pushLifeEventsToSupabase(baseUrl, anonKey, token, userId)

        return SyncResult(
            accountsPushed = accounts.size,
            txnsPushed = txns.size,
        )
    }

    private fun httpGetPaged(urlString: String, anonKey: String, token: String): JSONArray {
        val all = JSONArray()
        val pageSize = 1000
        for (page in 0 until 50) {
            val from = page * pageSize
            val to = from + pageSize - 1
            val batch = httpGet(urlString, anonKey, token, rangeHeader = "$from-$to")
            for (i in 0 until batch.length()) {
                all.put(batch.get(i))
            }
            if (batch.length() < pageSize) break
        }
        return all
    }

    private fun httpGet(urlString: String, anonKey: String, token: String, rangeHeader: String? = null): JSONArray {
        val url = URL(urlString)
        val conn = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            setRequestProperty("apikey", anonKey)
            setRequestProperty("Authorization", "Bearer $token")
            setRequestProperty("Accept", "application/json")
            if (rangeHeader != null) {
                setRequestProperty("Range", rangeHeader)
                setRequestProperty("Range-Unit", "items")
            }
            connectTimeout = 15000
            readTimeout = 15000
        }
        return try {
            val code = conn.responseCode
            if (code !in 200..299) {
                val err = conn.errorStream?.bufferedReader()?.use { it.readText() } ?: "HTTP $code"
                throw IllegalStateException("Cloud fetch failed ($code): $err")
            }
            val response = conn.inputStream.bufferedReader().use { it.readText() }
            JSONArray(response)
        } finally {
            conn.disconnect()
        }
    }

    private suspend fun pullLifeEventsFromSupabase(baseUrl: String, anonKey: String, token: String, userId: String) {
        val leDao = db.lifeEventDao()
        val now = System.currentTimeMillis()
        fun safeGet(path: String): JSONArray =
            runCatching { httpGetPaged("$baseUrl/rest/v1/$path", anonKey, token) }.getOrDefault(JSONArray())

        val evJson = safeGet("life_events?user_id=eq.$userId&deleted_at=is.null")
        val events = (0 until evJson.length()).map { evJson.getJSONObject(it) }.map { o ->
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
            )
        }
        if (events.isNotEmpty()) leDao.restoreEvents(events)

        val catsJson = safeGet("life_event_categories?user_id=eq.$userId&archived=eq.false")
        val cats = (0 until catsJson.length()).map { catsJson.getJSONObject(it) }.map { o ->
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
        if (cats.isNotEmpty()) leDao.insertCategoriesIgnore(cats)

        val bJson = safeGet("life_event_category_budgets?user_id=eq.$userId")
        val budgets = (0 until bJson.length()).map { bJson.getJSONObject(it) }.map { o ->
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
        if (budgets.isNotEmpty()) leDao.restoreCategoryBudgets(budgets)

        val vJson = safeGet("life_event_vendors?user_id=eq.$userId&deleted_at=is.null")
        val vendors = (0 until vJson.length()).map { vJson.getJSONObject(it) }.map { o ->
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
            )
        }
        if (vendors.isNotEmpty()) leDao.restoreVendors(vendors)

        val expJson = safeGet("life_event_expenses?user_id=eq.$userId&deleted_at=is.null")
        val expenses = (0 until expJson.length()).map { expJson.getJSONObject(it) }.map { o ->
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
            )
        }
        if (expenses.isNotEmpty()) leDao.restoreExpenses(expenses)

        val payJson = safeGet("life_event_payments?user_id=eq.$userId&deleted_at=is.null")
        val payments = (0 until payJson.length()).map { payJson.getJSONObject(it) }.map { o ->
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
            )
        }
        if (payments.isNotEmpty()) leDao.restorePayments(payments)

        val conJson = safeGet("life_event_contributions?user_id=eq.$userId&deleted_at=is.null")
        val contribs = (0 until conJson.length()).map { conJson.getJSONObject(it) }.map { o ->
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
            )
        }
        if (contribs.isNotEmpty()) leDao.restoreContributions(contribs)

        val savJson = safeGet("life_event_savings_allocations?user_id=eq.$userId&deleted_at=is.null")
        val savings = (0 until savJson.length()).map { savJson.getJSONObject(it) }.map { o ->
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
            )
        }
        if (savings.isNotEmpty()) leDao.restoreSavingsAllocations(savings)

        val offJson = safeGet("life_event_loan_offers?user_id=eq.$userId&deleted_at=is.null")
        val offers = (0 until offJson.length()).map { offJson.getJSONObject(it) }.map { o ->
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
            )
        }
        if (offers.isNotEmpty()) leDao.restoreLoanOffers(offers)
    }

    private suspend fun pushLifeEventsToSupabase(baseUrl: String, anonKey: String, token: String, userId: String) {
        val leDao = db.lifeEventDao()
        fun safePost(table: String, arr: JSONArray) {
            if (arr.length() > 0) runCatching { httpPostUpsert("$baseUrl/rest/v1/$table", anonKey, token, arr) }
        }

        val events = leDao.getAllEventsForBackup()
        safePost("life_events", JSONArray().apply {
            events.forEach { e ->
                put(JSONObject().apply {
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
                })
            }
        })

        val cats = leDao.getAllCategoriesForBackup()
        safePost("life_event_categories", JSONArray().apply {
            cats.forEach { c ->
                put(JSONObject().apply {
                    put("id", c.id); put("user_id", userId); put("group_code", c.groupCode); put("name", c.name)
                    put("is_custom", c.isCustom); put("sort_order", c.sortOrder); put("archived", c.archived)
                    put("created_at", c.createdAt); put("updated_at", c.updatedAt)
                })
            }
        })

        val budgets = leDao.getAllCategoryBudgetsForBackup()
        safePost("life_event_category_budgets", JSONArray().apply {
            budgets.forEach { b ->
                put(JSONObject().apply {
                    put("id", b.id); put("user_id", userId); put("event_id", b.eventId); put("category_id", b.categoryId)
                    put("allocated_minor", b.allocatedMinor); put("notes", b.notes ?: JSONObject.NULL)
                    put("created_at", b.createdAt); put("updated_at", b.updatedAt)
                })
            }
        })

        val vendors = leDao.getAllVendorsForBackup()
        safePost("life_event_vendors", JSONArray().apply {
            vendors.forEach { v ->
                put(JSONObject().apply {
                    put("id", v.id); put("user_id", userId); put("event_id", v.eventId); put("name", v.name)
                    put("category_id", v.categoryId ?: JSONObject.NULL); put("contact_number", v.contactNumber ?: JSONObject.NULL)
                    put("location", v.location ?: JSONObject.NULL); put("quoted_minor", v.quotedMinor); put("agreed_minor", v.agreedMinor)
                    put("due_date", v.dueDate ?: JSONObject.NULL); put("agreement_notes", v.agreementNotes ?: JSONObject.NULL)
                    put("rating", v.rating ?: JSONObject.NULL); put("created_at", v.createdAt); put("updated_at", v.updatedAt)
                    put("deleted_at", v.deletedAt ?: JSONObject.NULL)
                })
            }
        })

        val expenses = leDao.getAllExpensesForBackup()
        safePost("life_event_expenses", JSONArray().apply {
            expenses.forEach { e ->
                put(JSONObject().apply {
                    put("id", e.id); put("user_id", userId); put("event_id", e.eventId); put("category_id", e.categoryId)
                    put("vendor_id", e.vendorId ?: JSONObject.NULL); put("title", e.title)
                    put("estimated_minor", e.estimatedMinor); put("agreed_minor", e.agreedMinor); put("status", e.status)
                    put("expense_date", e.expenseDate ?: JSONObject.NULL); put("due_date", e.dueDate ?: JSONObject.NULL)
                    put("payment_method", e.paymentMethod ?: JSONObject.NULL); put("payment_account_id", e.paymentAccountId ?: JSONObject.NULL)
                    put("invoice_number", e.invoiceNumber ?: JSONObject.NULL); put("notes", e.notes ?: JSONObject.NULL)
                    put("is_actual", e.isActual); put("created_at", e.createdAt); put("updated_at", e.updatedAt)
                    put("deleted_at", e.deletedAt ?: JSONObject.NULL)
                })
            }
        })

        val payments = leDao.getAllPaymentsForBackup()
        safePost("life_event_payments", JSONArray().apply {
            payments.forEach { p ->
                put(JSONObject().apply {
                    put("id", p.id); put("user_id", userId); put("event_id", p.eventId); put("expense_id", p.expenseId)
                    put("txn_id", p.txnId ?: JSONObject.NULL); put("payment_kind", p.paymentKind); put("amount_minor", p.amountMinor)
                    put("payment_date", p.paymentDate); put("payment_method", p.paymentMethod ?: JSONObject.NULL)
                    put("account_id", p.accountId ?: JSONObject.NULL); put("reference_note", p.referenceNote ?: JSONObject.NULL)
                    put("created_at", p.createdAt); put("updated_at", p.updatedAt); put("deleted_at", p.deletedAt ?: JSONObject.NULL)
                })
            }
        })

        val contribs = leDao.getAllContributionsForBackup()
        safePost("life_event_contributions", JSONArray().apply {
            contribs.forEach { c ->
                put(JSONObject().apply {
                    put("id", c.id); put("user_id", userId); put("event_id", c.eventId); put("contributor_name", c.contributorName)
                    put("relationship_label", c.relationshipLabel ?: JSONObject.NULL)
                    put("expected_minor", c.expectedMinor); put("received_minor", c.receivedMinor)
                    put("contribution_date", c.contributionDate ?: JSONObject.NULL); put("method", c.method ?: JSONObject.NULL)
                    put("account_id", c.accountId ?: JSONObject.NULL); put("txn_id", c.txnId ?: JSONObject.NULL)
                    put("status", c.status); put("notes", c.notes ?: JSONObject.NULL)
                    put("created_at", c.createdAt); put("updated_at", c.updatedAt); put("deleted_at", c.deletedAt ?: JSONObject.NULL)
                })
            }
        })

        val savings = leDao.getAllSavingsAllocationsForBackup()
        safePost("life_event_savings_allocations", JSONArray().apply {
            savings.forEach { s ->
                put(JSONObject().apply {
                    put("id", s.id); put("user_id", userId); put("event_id", s.eventId); put("month", s.month)
                    put("planned_minor", s.plannedMinor); put("actual_saved_minor", s.actualSavedMinor)
                    put("from_account_id", s.fromAccountId ?: JSONObject.NULL); put("to_account_id", s.toAccountId ?: JSONObject.NULL)
                    put("goal_id", s.goalId ?: JSONObject.NULL); put("txn_id", s.txnId ?: JSONObject.NULL)
                    put("allocation_date", s.allocationDate ?: JSONObject.NULL); put("notes", s.notes ?: JSONObject.NULL)
                    put("created_at", s.createdAt); put("updated_at", s.updatedAt); put("deleted_at", s.deletedAt ?: JSONObject.NULL)
                })
            }
        })

        val offers = leDao.getAllLoanOffersForBackup()
        safePost("life_event_loan_offers", JSONArray().apply {
            offers.forEach { o ->
                put(JSONObject().apply {
                    put("id", o.id); put("user_id", userId); put("event_id", o.eventId); put("lender_label", o.lenderLabel)
                    put("principal_minor", o.principalMinor); put("annual_rate_bps", o.annualRateBps); put("tenure_months", o.tenureMonths)
                    put("processing_fee_minor", o.processingFeeMinor); put("gst_on_fee_bps", o.gstOnFeeBps)
                    put("additional_charges_minor", o.additionalChargesMinor); put("repayment_method", o.repaymentMethod)
                    put("first_payment_date", o.firstPaymentDate ?: JSONObject.NULL); put("notes", o.notes ?: JSONObject.NULL)
                    put("created_at", o.createdAt); put("updated_at", o.updatedAt); put("deleted_at", o.deletedAt ?: JSONObject.NULL)
                })
            }
        })
    }

    private fun httpPostInsert(urlString: String, anonKey: String, token: String, data: JSONArray) {
        httpPostInternal(urlString, anonKey, token, data, prefer = "return=minimal")
    }

    private fun httpPostUpsert(urlString: String, anonKey: String, token: String, data: JSONArray) {
        httpPostInternal(urlString, anonKey, token, data, prefer = "resolution=merge-duplicates")
    }

    private fun httpPostInternal(urlString: String, anonKey: String, token: String, data: JSONArray, prefer: String) {
        val url = URL(urlString)
        val conn = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            doOutput = true
            setRequestProperty("apikey", anonKey)
            setRequestProperty("Authorization", "Bearer $token")
            setRequestProperty("Content-Type", "application/json")
            setRequestProperty("Prefer", prefer)
            connectTimeout = 15000
            readTimeout = 15000
        }
        try {
            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
                writer.write(data.toString())
                writer.flush()
            }
            val code = conn.responseCode
            if (code !in 200..299) {
                val err = conn.errorStream?.bufferedReader()?.use { it.readText() } ?: "HTTP $code"
                throw IllegalStateException("Cloud save failed ($code): $err")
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

    private fun JSONObject.optLongLenient(camel: String, snake: String, default: Long = 0L): Long {
        if (has(camel) && !isNull(camel)) {
            val v = opt(camel)
            if (v is Number) return v.toLong()
            if (v is String) return v.toLongOrNull() ?: default
        }
        if (has(snake) && !isNull(snake)) {
            val v = opt(snake)
            if (v is Number) return v.toLong()
            if (v is String) return v.toLongOrNull() ?: default
        }
        return default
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
