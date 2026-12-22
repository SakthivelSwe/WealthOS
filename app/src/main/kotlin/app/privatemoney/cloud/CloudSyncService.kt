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
import app.privatemoney.data.local.LifeEventAttachmentEntity
import app.privatemoney.data.local.LifeEventCategoryBudgetEntity
import app.privatemoney.data.local.LifeEventCategoryEntity
import app.privatemoney.data.local.LifeEventContributionEntity
import app.privatemoney.data.local.LifeEventDateEntity
import app.privatemoney.data.local.LifeEventEntity
import app.privatemoney.data.local.LifeEventExpenseEntity
import app.privatemoney.data.local.LifeEventFundingScenarioEntity
import app.privatemoney.data.local.LifeEventLoanOfferEntity
import app.privatemoney.data.local.LifeEventPaymentEntity
import app.privatemoney.data.local.LifeEventSavingsAllocationEntity
import app.privatemoney.data.local.LifeEventVendorEntity
import app.privatemoney.data.local.RecurringTxnEntity
import app.privatemoney.data.local.TxnEntity
import io.github.jan.supabase.SupabaseClient
import io.github.jan.supabase.createSupabaseClient
import io.github.jan.supabase.storage.Storage
import io.github.jan.supabase.storage.storage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.nio.ByteBuffer
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

/**
 * Enterprise-grade, versioned, tamper-evident Backup & Restore Service.
 *
 * Security: PBKDF2WithHmacSHA256 (100,000 iterations, 256-bit key) + AES-GCM-128.
 * Format:
 * [4 bytes MAGIC "WOSB"]
 * [4 bytes VERSION = 1]
 * [4 bytes METADATA_LEN]
 * [METADATA_BYTES]
 * [16 bytes SALT]
 * [12 bytes IV]
 * [CIPHERTEXT + 16 byte GCM tag]
 */
class CloudSyncService(
    private val context: Context,
    private val db: AppDatabase,
    private val settings: AppSettings = AppSettings(context),
) {

    private val magic = byteArrayOf(0x57, 0x4F, 0x53, 0x42) // "WOSB"
    private val currentVersion = 1

    private data class BackupDataSnapshot(
        val accounts: List<AccountEntity>,
        val categories: List<CategoryEntity>,
        val txns: List<TxnEntity>,
        val entries: List<JournalEntryEntity>,
        val goals: List<GoalEntity>,
        val debts: List<DebtEntity>,
        val chits: List<ChitFundEntity>,
        val recurring: List<RecurringTxnEntity>,
        val lifeEvents: List<LifeEventEntity> = emptyList(),
        val lifeEventDates: List<LifeEventDateEntity> = emptyList(),
        val lifeEventCategories: List<LifeEventCategoryEntity> = emptyList(),
        val lifeEventCategoryBudgets: List<LifeEventCategoryBudgetEntity> = emptyList(),
        val lifeEventVendors: List<LifeEventVendorEntity> = emptyList(),
        val lifeEventExpenses: List<LifeEventExpenseEntity> = emptyList(),
        val lifeEventPayments: List<LifeEventPaymentEntity> = emptyList(),
        val lifeEventContributions: List<LifeEventContributionEntity> = emptyList(),
        val lifeEventSavingsAllocations: List<LifeEventSavingsAllocationEntity> = emptyList(),
        val lifeEventFundingScenarios: List<LifeEventFundingScenarioEntity> = emptyList(),
        val lifeEventLoanOffers: List<LifeEventLoanOfferEntity> = emptyList(),
        val lifeEventAttachments: List<LifeEventAttachmentEntity> = emptyList(),
    )

    /**
     * Creates an encrypted, portable backup envelope from the local Room database.
     * Reads all tables atomically within a single database transaction.
     * Uses PBKDF2WithHmacSHA256 (100,000 iterations, 256-bit key) and AES/GCM/NoPadding (128-bit tag).
     * Binds unencrypted metadata via AEAD Associated Authenticated Data (AAD).
     */
    suspend fun createBackupEnvelope(userPin: String = ""): ByteArray = withContext(Dispatchers.IO) {
        val trimmedPin = userPin.trim()
        val effectivePin = if (trimmedPin.isBlank()) settings.autoVaultKey else trimmedPin

        val snapshot = db.withTransaction {
            val le = db.lifeEventDao()
            BackupDataSnapshot(
                accounts = db.accountDao().getAllForBackup(),
                categories = db.categoryDao().getAllForBackup(),
                txns = db.ledgerDao().getAllForBackup(),
                entries = db.ledgerDao().getAllEntriesForBackup(),
                goals = db.goalDao().getAllForBackup(),
                debts = db.debtDao().getAllForBackup(),
                chits = db.chitFundDao().getAllForBackup(),
                recurring = db.recurringTxnDao().getAllForBackup(),
                lifeEvents = le.getAllEventsForBackup(),
                lifeEventDates = le.getAllDatesForBackup(),
                lifeEventCategories = le.getAllCategoriesForBackup(),
                lifeEventCategoryBudgets = le.getAllCategoryBudgetsForBackup(),
                lifeEventVendors = le.getAllVendorsForBackup(),
                lifeEventExpenses = le.getAllExpensesForBackup(),
                lifeEventPayments = le.getAllPaymentsForBackup(),
                lifeEventContributions = le.getAllContributionsForBackup(),
                lifeEventSavingsAllocations = le.getAllSavingsAllocationsForBackup(),
                lifeEventFundingScenarios = le.getAllFundingScenariosForBackup(),
                lifeEventLoanOffers = le.getAllLoanOffersForBackup(),
                lifeEventAttachments = le.getAllAttachmentsForBackup(),
            )
        }

        val accounts = snapshot.accounts
        val categories = snapshot.categories
        val txns = snapshot.txns
        val entries = snapshot.entries
        val goals = snapshot.goals
        val debts = snapshot.debts
        val chits = snapshot.chits
        val recurring = snapshot.recurring

        val rootJson = JSONObject().apply {
            put("accounts", JSONArray().apply {
                accounts.forEach { a ->
                    put(JSONObject().apply {
                        put("id", a.id)
                        put("name", a.name)
                        put("type", a.type)
                        put("institution", a.institution ?: JSONObject.NULL)
                        put("lastFour", a.lastFour ?: JSONObject.NULL)
                        put("openingBalanceMinor", a.openingBalanceMinor)
                        put("currency", a.currency)
                        put("includeInNetWorth", a.includeInNetWorth)
                        put("includeInStats", a.includeInStats)
                        put("archived", a.archived)
                        put("createdAt", a.createdAt)
                        put("updatedAt", a.updatedAt)
                    })
                }
            })
            put("categories", JSONArray().apply {
                categories.forEach { c ->
                    put(JSONObject().apply {
                        put("id", c.id)
                        put("parentId", c.parentId ?: JSONObject.NULL)
                        put("name", c.name)
                        put("kind", c.kind)
                        put("needWant", c.needWant ?: JSONObject.NULL)
                        put("icon", c.icon)
                        put("color", c.color)
                        put("archived", c.archived)
                        put("sortOrder", c.sortOrder)
                    })
                }
            })
            put("txns", JSONArray().apply {
                txns.forEach { t ->
                    put(JSONObject().apply {
                        put("id", t.id)
                        put("type", t.type)
                        put("amountMinor", t.amountMinor)
                        put("currency", t.currency)
                        put("localDate", t.localDate)
                        put("localTime", t.localTime)
                        put("accountId", t.accountId)
                        put("toAccountId", t.toAccountId ?: JSONObject.NULL)
                        put("categoryId", t.categoryId ?: JSONObject.NULL)
                        put("merchant", t.merchant ?: JSONObject.NULL)
                        put("description", t.description ?: JSONObject.NULL)
                        put("notes", t.notes ?: JSONObject.NULL)
                        put("paymentMethod", t.paymentMethod ?: JSONObject.NULL)
                        put("needWant", t.needWant ?: JSONObject.NULL)
                        put("imported", t.imported)
                        put("source", t.source)
                        put("createdAt", t.createdAt)
                        put("updatedAt", t.updatedAt)
                    })
                }
            })
            put("journal_entries", JSONArray().apply {
                entries.forEach { j ->
                    put(JSONObject().apply {
                        put("txnId", j.txnId)
                        put("accountId", j.accountId ?: JSONObject.NULL)
                        put("categoryId", j.categoryId ?: JSONObject.NULL)
                        put("amountMinor", j.amountMinor)
                    })
                }
            })
            put("goals", JSONArray().apply {
                goals.forEach { g ->
                    put(JSONObject().apply {
                        put("id", g.id)
                        put("name", g.name)
                        put("targetAmountMinor", g.targetAmountMinor)
                        put("currentAmountMinor", g.currentAmountMinor)
                        put("plannedMonthlyContributionMinor", g.plannedMonthlyContributionMinor)
                        put("currency", g.currency)
                        put("targetDate", g.targetDate)
                        put("archived", g.archived)
                        put("createdAt", g.createdAt)
                        put("updatedAt", g.updatedAt)
                    })
                }
            })
            put("debts", JSONArray().apply {
                debts.forEach { d ->
                    put(JSONObject().apply {
                        put("id", d.id)
                        put("name", d.name)
                        put("principalMinor", d.principalMinor)
                        put("currentBalanceMinor", d.currentBalanceMinor)
                        put("annualPercent", d.annualPercent)
                        put("expectedMonthlyPaymentMinor", d.expectedMonthlyPaymentMinor)
                        put("currency", d.currency)
                        put("archived", d.archived)
                        put("createdAt", d.createdAt)
                        put("updatedAt", d.updatedAt)
                    })
                }
            })
            put("chits", JSONArray().apply {
                chits.forEach { c ->
                    put(JSONObject().apply {
                        put("id", c.id)
                        put("name", c.name)
                        put("totalMonths", c.totalMonths)
                        put("startMonth", c.startMonth)
                        put("monthlyContributionMinor", c.monthlyContributionMinor)
                        put("currency", c.currency)
                        put("active", c.active)
                        put("createdAt", c.createdAt)
                        put("updatedAt", c.updatedAt)
                    })
                }
            })
            put("recurring", JSONArray().apply {
                recurring.forEach { r ->
                    put(JSONObject().apply {
                        put("id", r.id)
                        put("type", r.type)
                        put("amountMinor", r.amountMinor)
                        put("currency", r.currency)
                        put("accountId", r.accountId)
                        put("categoryId", r.categoryId ?: JSONObject.NULL)
                        put("description", r.description ?: JSONObject.NULL)
                        put("frequency", r.frequency)
                        put("nextRunDate", r.nextRunDate)
                        put("active", r.active)
                        put("createdAt", r.createdAt)
                        put("updatedAt", r.updatedAt)
                        put("autoPost", r.autoPost)
                    })
                }
            })
            put("life_events", JSONArray().apply {
                snapshot.lifeEvents.forEach { e ->
                    put(JSONObject().apply {
                        put("id", e.id); put("event_type", e.eventType); put("name", e.name)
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
            put("life_event_dates", JSONArray().apply {
                snapshot.lifeEventDates.forEach { d ->
                    put(JSONObject().apply {
                        put("id", d.id); put("event_id", d.eventId); put("label", d.label); put("event_date", d.eventDate)
                        put("notes", d.notes ?: JSONObject.NULL); put("sort_order", d.sortOrder)
                        put("created_at", d.createdAt); put("updated_at", d.updatedAt); put("deleted_at", d.deletedAt ?: JSONObject.NULL)
                    })
                }
            })
            put("life_event_categories", JSONArray().apply {
                snapshot.lifeEventCategories.forEach { c ->
                    put(JSONObject().apply {
                        put("id", c.id); put("group_code", c.groupCode); put("name", c.name)
                        put("is_custom", c.isCustom); put("sort_order", c.sortOrder); put("archived", c.archived)
                        put("created_at", c.createdAt); put("updated_at", c.updatedAt)
                    })
                }
            })
            put("life_event_category_budgets", JSONArray().apply {
                snapshot.lifeEventCategoryBudgets.forEach { b ->
                    put(JSONObject().apply {
                        put("id", b.id); put("event_id", b.eventId); put("category_id", b.categoryId)
                        put("allocated_minor", b.allocatedMinor); put("notes", b.notes ?: JSONObject.NULL)
                        put("created_at", b.createdAt); put("updated_at", b.updatedAt)
                    })
                }
            })
            put("life_event_vendors", JSONArray().apply {
                snapshot.lifeEventVendors.forEach { v ->
                    put(JSONObject().apply {
                        put("id", v.id); put("event_id", v.eventId); put("name", v.name)
                        put("category_id", v.categoryId ?: JSONObject.NULL); put("contact_number", v.contactNumber ?: JSONObject.NULL)
                        put("location", v.location ?: JSONObject.NULL); put("quoted_minor", v.quotedMinor); put("agreed_minor", v.agreedMinor)
                        put("due_date", v.dueDate ?: JSONObject.NULL); put("agreement_notes", v.agreementNotes ?: JSONObject.NULL)
                        put("rating", v.rating ?: JSONObject.NULL)
                        put("created_at", v.createdAt); put("updated_at", v.updatedAt); put("deleted_at", v.deletedAt ?: JSONObject.NULL)
                    })
                }
            })
            put("life_event_expenses", JSONArray().apply {
                snapshot.lifeEventExpenses.forEach { e ->
                    put(JSONObject().apply {
                        put("id", e.id); put("event_id", e.eventId); put("category_id", e.categoryId)
                        put("vendor_id", e.vendorId ?: JSONObject.NULL); put("title", e.title)
                        put("estimated_minor", e.estimatedMinor); put("agreed_minor", e.agreedMinor); put("status", e.status)
                        put("expense_date", e.expenseDate ?: JSONObject.NULL); put("due_date", e.dueDate ?: JSONObject.NULL)
                        put("payment_method", e.paymentMethod ?: JSONObject.NULL); put("payment_account_id", e.paymentAccountId ?: JSONObject.NULL)
                        put("invoice_number", e.invoiceNumber ?: JSONObject.NULL); put("notes", e.notes ?: JSONObject.NULL)
                        put("is_actual", e.isActual)
                        put("created_at", e.createdAt); put("updated_at", e.updatedAt); put("deleted_at", e.deletedAt ?: JSONObject.NULL)
                    })
                }
            })
            put("life_event_payments", JSONArray().apply {
                snapshot.lifeEventPayments.forEach { p ->
                    put(JSONObject().apply {
                        put("id", p.id); put("event_id", p.eventId); put("expense_id", p.expenseId)
                        put("txn_id", p.txnId ?: JSONObject.NULL); put("payment_kind", p.paymentKind)
                        put("amount_minor", p.amountMinor); put("payment_date", p.paymentDate)
                        put("payment_method", p.paymentMethod ?: JSONObject.NULL); put("account_id", p.accountId ?: JSONObject.NULL)
                        put("reference_note", p.referenceNote ?: JSONObject.NULL)
                        put("created_at", p.createdAt); put("updated_at", p.updatedAt); put("deleted_at", p.deletedAt ?: JSONObject.NULL)
                    })
                }
            })
            put("life_event_contributions", JSONArray().apply {
                snapshot.lifeEventContributions.forEach { c ->
                    put(JSONObject().apply {
                        put("id", c.id); put("event_id", c.eventId); put("contributor_name", c.contributorName)
                        put("relationship_label", c.relationshipLabel ?: JSONObject.NULL)
                        put("expected_minor", c.expectedMinor); put("received_minor", c.receivedMinor)
                        put("contribution_date", c.contributionDate ?: JSONObject.NULL); put("method", c.method ?: JSONObject.NULL)
                        put("account_id", c.accountId ?: JSONObject.NULL); put("txn_id", c.txnId ?: JSONObject.NULL)
                        put("status", c.status); put("notes", c.notes ?: JSONObject.NULL)
                        put("created_at", c.createdAt); put("updated_at", c.updatedAt); put("deleted_at", c.deletedAt ?: JSONObject.NULL)
                    })
                }
            })
            put("life_event_savings_allocations", JSONArray().apply {
                snapshot.lifeEventSavingsAllocations.forEach { s ->
                    put(JSONObject().apply {
                        put("id", s.id); put("event_id", s.eventId); put("month", s.month)
                        put("planned_minor", s.plannedMinor); put("actual_saved_minor", s.actualSavedMinor)
                        put("from_account_id", s.fromAccountId ?: JSONObject.NULL); put("to_account_id", s.toAccountId ?: JSONObject.NULL)
                        put("goal_id", s.goalId ?: JSONObject.NULL); put("txn_id", s.txnId ?: JSONObject.NULL)
                        put("allocation_date", s.allocationDate ?: JSONObject.NULL); put("notes", s.notes ?: JSONObject.NULL)
                        put("created_at", s.createdAt); put("updated_at", s.updatedAt); put("deleted_at", s.deletedAt ?: JSONObject.NULL)
                    })
                }
            })
            put("life_event_funding_scenarios", JSONArray().apply {
                snapshot.lifeEventFundingScenarios.forEach { f ->
                    put(JSONObject().apply {
                        put("id", f.id); put("event_id", f.eventId); put("name", f.name)
                        put("personal_savings_minor", f.personalSavingsMinor); put("monthly_savings_minor", f.monthlySavingsMinor)
                        put("saving_months", f.savingMonths); put("confirmed_contributions_minor", f.confirmedContributionsMinor)
                        put("eligible_cash_minor", f.eligibleCashMinor); put("loan_principal_minor", f.loanPrincipalMinor)
                        put("other_funding_minor", f.otherFundingMinor); put("other_funding_label", f.otherFundingLabel ?: JSONObject.NULL)
                        put("notes", f.notes ?: JSONObject.NULL); put("is_selected", f.isSelected)
                        put("created_at", f.createdAt); put("updated_at", f.updatedAt); put("deleted_at", f.deletedAt ?: JSONObject.NULL)
                    })
                }
            })
            put("life_event_loan_offers", JSONArray().apply {
                snapshot.lifeEventLoanOffers.forEach { o ->
                    put(JSONObject().apply {
                        put("id", o.id); put("event_id", o.eventId); put("lender_label", o.lenderLabel)
                        put("principal_minor", o.principalMinor); put("annual_rate_bps", o.annualRateBps)
                        put("tenure_months", o.tenureMonths); put("processing_fee_minor", o.processingFeeMinor)
                        put("gst_on_fee_bps", o.gstOnFeeBps); put("additional_charges_minor", o.additionalChargesMinor)
                        put("repayment_method", o.repaymentMethod); put("first_payment_date", o.firstPaymentDate ?: JSONObject.NULL)
                        put("notes", o.notes ?: JSONObject.NULL)
                        put("created_at", o.createdAt); put("updated_at", o.updatedAt); put("deleted_at", o.deletedAt ?: JSONObject.NULL)
                    })
                }
            })
        }

        val rawJsonBytes = rootJson.toString().toByteArray(Charsets.UTF_8)
        val checksum = sha256(rawJsonBytes)

        val metadata = BackupMetadata(
            version = currentVersion,
            appVersion = "0.2.1",
            timestamp = System.currentTimeMillis(),
            accountCount = accounts.size,
            txnCount = txns.size,
            goalCount = goals.size,
            debtCount = debts.size,
            chitFundCount = chits.size,
            recurringCount = recurring.size,
            checksumSha256 = checksum,
        )

        val metadataBytes = metadata.toJson().toString().toByteArray(Charsets.UTF_8)

        // Generate salt & IV
        val salt = ByteArray(16).also { SecureRandom().nextBytes(it) }
        val iv = ByteArray(12).also { SecureRandom().nextBytes(it) }

        // PBKDF2 derivation with explicit password clearing
        val factory = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
        val pinChars = effectivePin.toCharArray()
        val pbeSpec = PBEKeySpec(pinChars, salt, 100_000, 256)
        val secretKeyBytes = factory.generateSecret(pbeSpec).encoded
        pbeSpec.clearPassword()
        java.util.Arrays.fill(pinChars, '\u0000')

        val secretKey = SecretKeySpec(secretKeyBytes, "AES")

        // Encrypt with AEAD AAD (Associated Authenticated Data) binding metadataBytes
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, secretKey, GCMParameterSpec(128, iv))
        cipher.updateAAD(metadataBytes)
        val ciphertext = try {
            cipher.doFinal(rawJsonBytes)
        } finally {
            java.util.Arrays.fill(secretKeyBytes, 0.toByte())
            java.util.Arrays.fill(rawJsonBytes, 0.toByte())
        }

        // Assemble envelope
        val buffer = ByteBuffer.allocate(
            4 + 4 + 4 + metadataBytes.size + salt.size + iv.size + ciphertext.size
        )
        buffer.put(magic)
        buffer.putInt(currentVersion)
        buffer.putInt(metadataBytes.size)
        buffer.put(metadataBytes)
        buffer.put(salt)
        buffer.put(iv)
        buffer.put(ciphertext)

        buffer.array()
    }

    /**
     * Uploads the encrypted backup to Supabase Storage and secures a copy in local vault.
     * Operates seamlessly without forcing manual user PIN entry or blocking on missing cloud key.
     */
    suspend fun backupToCloud(userPin: String = ""): BackupMetadata = withContext(Dispatchers.IO) {
        val trimmedPin = userPin.trim()
        val effectivePin = if (trimmedPin.isBlank()) settings.autoVaultKey else trimmedPin
        val anonKey = settings.supabaseAnonKey.ifBlank { SUPABASE_ANON_KEY }
        val url = settings.supabaseUrl.ifBlank { SUPABASE_URL }

        val envelope = createBackupEnvelope(effectivePin)
        val metadata = readEnvelopeMetadata(envelope)

        // Atomically persist snapshot to local vault
        try {
            val backupDir = File(context.filesDir, "backups").apply { mkdirs() }
            val localVaultFile = File(backupDir, "wealthos_latest_backup.wosenc")
            val tmpFile = File(backupDir, "wealthos_latest_backup.wosenc.tmp")
            tmpFile.writeBytes(envelope)
            if (!tmpFile.renameTo(localVaultFile)) {
                localVaultFile.writeBytes(envelope)
                tmpFile.delete()
            }
        } catch (_: Exception) {}

        val userId = settings.supabaseUserId?.ifBlank { null }
        val token = settings.supabaseAccessToken
        if (anonKey.isNotBlank() && !userId.isNullOrBlank() && !token.isNullOrBlank()) {
            try {
                val fileName = "backup_${metadata.timestamp}.wosenc"
                uploadToSupabaseStorageHttp(url, anonKey, token, userId, fileName, envelope)
            } catch (e: Exception) {
                val userMsg = when {
                    e.message?.contains("code 0") == true || e.message?.contains("401") == true || e.message?.contains("unauthenticated") == true ->
                        "Cloud session expired. Sign in again to upload. Saved locally."
                    e.message?.contains("bucket") == true || e.message?.contains("not found") == true ->
                        "Storage bucket 'backups' not found. Saved locally."
                    else -> "Cloud upload notice: ${e.message}. Saved to local vault."
                }
                settings.lastBackupTimestamp = metadata.timestamp
                settings.lastBackupStatus = "LOCAL_ONLY"
                settings.lastBackupError = userMsg
                return@withContext metadata
            }
        } else {
            settings.lastBackupTimestamp = metadata.timestamp
            settings.lastBackupStatus = "LOCAL_ONLY"
            settings.lastBackupError = "Cloud account not signed in. Encrypted snapshot saved only on this device."
            return@withContext metadata
        }

        settings.lastBackupTimestamp = metadata.timestamp
        settings.lastBackupStatus = "SUCCESS"
        settings.lastBackupError = null
        metadata
    }

    private fun uploadToSupabaseStorageHttp(
        baseUrl: String,
        anonKey: String,
        token: String,
        userId: String,
        fileName: String,
        data: ByteArray,
    ) {
        val cleanUrl = baseUrl.trimEnd('/')
        val targetUrl = java.net.URL("$cleanUrl/storage/v1/object/backups/$userId/$fileName")
        val conn = (targetUrl.openConnection() as java.net.HttpURLConnection).apply {
            requestMethod = "POST"
            doOutput = true
            setRequestProperty("apikey", anonKey)
            setRequestProperty("Authorization", "Bearer $token")
            setRequestProperty("Content-Type", "application/octet-stream")
            setRequestProperty("x-upsert", "true")
            connectTimeout = 15000
            readTimeout = 30000
        }
        try {
            conn.outputStream.use { it.write(data) }
            val code = conn.responseCode
            if (code !in 200..299) {
                val err = conn.errorStream?.bufferedReader()?.use { it.readText() } ?: "HTTP $code"
                throw IllegalStateException("Storage upload failed ($code): $err")
            }
        } finally {
            conn.disconnect()
        }
    }

    /**
     * Returns the latest encrypted backup file stored on device, if available.
     */
    fun getLatestLocalBackupFile(): File? {
        val file = File(context.filesDir, "backups/wealthos_latest_backup.wosenc")
        return if (file.exists() && file.length() > 0) file else null
    }

    /**
     * Reads metadata and decrypts payload in memory without writing to database.
     * Validates integrity checksum before showing the preview.
     */
    suspend fun previewBackup(envelope: ByteArray, userPin: String = ""): RestorePreview = withContext(Dispatchers.IO) {
        val (metadata, decryptedJson) = decryptEnvelope(envelope, userPin)
        val txnsArray = decryptedJson.optJSONArray("txns") ?: JSONArray()
        val accountsArray = decryptedJson.optJSONArray("accounts") ?: JSONArray()
        val goalsArray = decryptedJson.optJSONArray("goals") ?: JSONArray()
        val debtsArray = decryptedJson.optJSONArray("debts") ?: JSONArray()

        val existingTxns = db.ledgerDao().getAllForBackup().map { it.id }.toSet()
        var toRestoreTxns = 0
        var toSkipTxns = 0

        for (i in 0 until txnsArray.length()) {
            val obj = txnsArray.getJSONObject(i)
            val id = obj.getString("id")
            if (existingTxns.contains(id)) {
                toSkipTxns++
            } else {
                toRestoreTxns++
            }
        }

        RestorePreview(
            metadata = metadata,
            accountsToRestore = accountsArray.length(),
            txnsToRestore = toRestoreTxns,
            existingTxnsToSkip = toSkipTxns,
            goalsToRestore = goalsArray.length(),
            debtsToRestore = debtsArray.length(),
        )
    }

    /**
     * Restores entities safely and idempotently into Room database.
     * Never duplicates existing transactions or overwrites newer state.
     */
    suspend fun executeRestore(envelope: ByteArray, userPin: String = ""): RestorePreview = withContext(Dispatchers.IO) {
        val (metadata, decryptedJson) = decryptEnvelope(envelope, userPin)

        val categoriesArray = decryptedJson.optJSONArray("categories") ?: JSONArray()
        val accountsArray = decryptedJson.optJSONArray("accounts") ?: JSONArray()
        val txnsArray = decryptedJson.optJSONArray("txns") ?: JSONArray()
        val entriesArray = decryptedJson.optJSONArray("journal_entries") ?: JSONArray()
        val goalsArray = decryptedJson.optJSONArray("goals") ?: JSONArray()
        val debtsArray = decryptedJson.optJSONArray("debts") ?: JSONArray()
        val chitsArray = decryptedJson.optJSONArray("chits") ?: JSONArray()
        val recurringArray = decryptedJson.optJSONArray("recurring") ?: JSONArray()

        val categoryEntities = mutableListOf<CategoryEntity>()
        for (i in 0 until categoriesArray.length()) {
            val o = categoriesArray.getJSONObject(i)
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

        val accountEntities = mutableListOf<AccountEntity>()
        for (i in 0 until accountsArray.length()) {
            val o = accountsArray.getJSONObject(i)
            accountEntities.add(
                AccountEntity(
                    id = o.optStringLenient("id", "id"),
                    name = o.optStringLenient("name", "name"),
                    type = o.optStringLenient("type", "type", "CHECKING"),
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

        val txnEntities = mutableListOf<TxnEntity>()
        for (i in 0 until txnsArray.length()) {
            val o = txnsArray.getJSONObject(i)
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
                    source = o.optStringLenient("source", "source", "RESTORE"),
                    createdAt = o.optLongLenient("createdAt", "created_at", System.currentTimeMillis()),
                    updatedAt = o.optLongLenient("updatedAt", "updated_at", System.currentTimeMillis()),
                    deletedAt = null,
                )
            )
        }

        val journalEntities = mutableListOf<JournalEntryEntity>()
        for (i in 0 until entriesArray.length()) {
            val o = entriesArray.getJSONObject(i)
            journalEntities.add(
                JournalEntryEntity(
                    txnId = o.optStringLenient("txnId", "txn_id"),
                    accountId = o.optNullableStringLenient("accountId", "account_id"),
                    categoryId = o.optNullableStringLenient("categoryId", "category_id"),
                    amountMinor = o.optLongLenient("amountMinor", "amount_minor", 0L),
                )
            )
        }

        val goalEntities = mutableListOf<GoalEntity>()
        for (i in 0 until goalsArray.length()) {
            val o = goalsArray.getJSONObject(i)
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

        val debtEntities = mutableListOf<DebtEntity>()
        for (i in 0 until debtsArray.length()) {
            val o = debtsArray.getJSONObject(i)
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

        val chitEntities = mutableListOf<ChitFundEntity>()
        for (i in 0 until chitsArray.length()) {
            val o = chitsArray.getJSONObject(i)
            chitEntities.add(
                ChitFundEntity(
                    id = o.optStringLenient("id", "id"),
                    name = o.optStringLenient("name", "name"),
                    totalMonths = o.optIntLenient("totalMonths", "total_months", 0),
                    startMonth = o.optStringLenient("startMonth", "start_month"),
                    monthlyContributionMinor = o.optLongLenient("monthlyContributionMinor", "monthly_contribution_minor", 0L),
                    currency = o.optStringLenient("currency", "currency", "INR"),
                    active = o.optBooleanLenient("active", "active", true),
                    createdAt = o.optLongLenient("createdAt", "created_at", System.currentTimeMillis()),
                    updatedAt = o.optLongLenient("updatedAt", "updated_at", System.currentTimeMillis()),
                )
            )
        }

        val recurringEntities = mutableListOf<RecurringTxnEntity>()
        for (i in 0 until recurringArray.length()) {
            val o = recurringArray.getJSONObject(i)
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
                    nextRunDate = o.optStringLenient("nextRunDate", "next_run_date"),
                    active = o.optBooleanLenient("active", "active", true),
                    createdAt = o.optLongLenient("createdAt", "created_at", System.currentTimeMillis()),
                    updatedAt = o.optLongLenient("updatedAt", "updated_at", System.currentTimeMillis()),
                    autoPost = o.optBooleanLenient("autoPost", "auto_post", false),
                )
            )
        }

        val entriesByTxn = journalEntities.groupBy { it.txnId }

        val (toSkip, toRestore) = db.withTransaction {
            val existingTxns = db.ledgerDao().getAllIncludingDeletedForBackup().map { it.id }.toSet()
            val skipped = txnEntities.count { existingTxns.contains(it.id) }
            val candidates = txnEntities.filter { it.id.isNotBlank() && !existingTxns.contains(it.id) }
            val balancedNewTxns = candidates.filter { txn ->
                val legs = entriesByTxn[txn.id].orEmpty()
                legs.isNotEmpty() && legs.sumOf { it.amountMinor } == 0L
            }
            val newIds = balancedNewTxns.map { it.id }.toSet()
            val newEntries = journalEntities.filter { newIds.contains(it.txnId) }

            if (categoryEntities.isNotEmpty()) {
                db.categoryDao().insertAll(categoryEntities)
            }
            db.accountDao().restoreAccounts(accountEntities)
            db.ledgerDao().restoreTxns(balancedNewTxns)
            db.ledgerDao().restoreEntries(newEntries)
            db.goalDao().restoreGoals(goalEntities)
            db.debtDao().restoreDebts(debtEntities)
            db.chitFundDao().restoreChitFunds(chitEntities)
            db.recurringTxnDao().restoreRecurringTxns(recurringEntities)
            restoreLifeEventsFromJson(decryptedJson)
            skipped to balancedNewTxns.size
        }

        RestorePreview(
            metadata = metadata,
            accountsToRestore = accountEntities.size,
            txnsToRestore = toRestore,
            existingTxnsToSkip = toSkip,
            goalsToRestore = goalEntities.size,
            debtsToRestore = debtEntities.size,
        )
    }

    private suspend fun restoreLifeEventsFromJson(root: JSONObject) {
        val leDao = db.lifeEventDao()
        val now = System.currentTimeMillis()
        fun arr(snake: String, camel: String) = root.optJSONArray(snake) ?: root.optJSONArray(camel) ?: JSONArray()

        val eventsArr = arr("life_events", "lifeEvents")
        val events = (0 until eventsArr.length()).map { eventsArr.getJSONObject(it) }.map { o ->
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
                deletedAt = if (o.isNull("deleted_at") && o.isNull("deletedAt")) null else o.optLongLenient("deletedAt", "deleted_at", 0L).takeIf { it > 0L },
            )
        }
        if (events.isNotEmpty()) leDao.restoreEvents(events)

        val catsArr = arr("life_event_categories", "lifeEventCategories")
        val cats = (0 until catsArr.length()).map { catsArr.getJSONObject(it) }.map { o ->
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

        val budgetsArr = arr("life_event_category_budgets", "lifeEventCategoryBudgets")
        val budgets = (0 until budgetsArr.length()).map { budgetsArr.getJSONObject(it) }.map { o ->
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

        val vendorsArr = arr("life_event_vendors", "lifeEventVendors")
        val vendors = (0 until vendorsArr.length()).map { vendorsArr.getJSONObject(it) }.map { o ->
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

        val expArr = arr("life_event_expenses", "lifeEventExpenses")
        val expenses = (0 until expArr.length()).map { expArr.getJSONObject(it) }.map { o ->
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

        val payArr = arr("life_event_payments", "lifeEventPayments")
        val payments = (0 until payArr.length()).map { payArr.getJSONObject(it) }.map { o ->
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

        val conArr = arr("life_event_contributions", "lifeEventContributions")
        val contribs = (0 until conArr.length()).map { conArr.getJSONObject(it) }.map { o ->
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

        val savArr = arr("life_event_savings_allocations", "lifeEventSavingsAllocations")
        val savings = (0 until savArr.length()).map { savArr.getJSONObject(it) }.map { o ->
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

        val offerArr = arr("life_event_loan_offers", "lifeEventLoanOffers")
        val offers = (0 until offerArr.length()).map { offerArr.getJSONObject(it) }.map { o ->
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

    fun readEnvelopeMetadata(envelope: ByteArray): BackupMetadata {
        if (envelope.size < MIN_ENVELOPE_SIZE) {
            throw IllegalArgumentException("Invalid backup format: envelope truncated (${envelope.size} bytes).")
        }
        if (envelope.size > MAX_ENVELOPE_SIZE) {
            throw IllegalArgumentException("Invalid backup format: envelope exceeds maximum size ($MAX_ENVELOPE_SIZE bytes).")
        }
        val buffer = ByteBuffer.wrap(envelope)
        val fileMagic = ByteArray(4)
        buffer.get(fileMagic)
        if (!fileMagic.contentEquals(magic)) {
            throw IllegalArgumentException("Invalid backup format: unrecognized signature.")
        }
        val version = buffer.int
        if (version > currentVersion) {
            throw IllegalArgumentException("Backup was created with newer app version ($version). Please update WealthOS.")
        }
        if (version < 1) {
            throw IllegalArgumentException("Invalid backup format: unsupported version ($version).")
        }
        val metadataLen = buffer.int
        if (metadataLen <= 0 || metadataLen > MAX_METADATA_SIZE) {
            throw IllegalArgumentException("Invalid backup metadata size: $metadataLen bytes.")
        }
        if (buffer.remaining() < metadataLen + 16 + 12 + 16) {
            throw IllegalArgumentException("Invalid backup format: payload truncated for specified metadata length.")
        }
        val metadataBytes = ByteArray(metadataLen)
        buffer.get(metadataBytes)
        val json = JSONObject(String(metadataBytes, Charsets.UTF_8))
        return BackupMetadata.fromJson(json)
    }

    private fun decryptEnvelope(envelope: ByteArray, userPin: String): Pair<BackupMetadata, JSONObject> {
        if (envelope.size < MIN_ENVELOPE_SIZE) {
            throw IllegalArgumentException("Invalid backup format: envelope truncated (${envelope.size} bytes).")
        }
        if (envelope.size > MAX_ENVELOPE_SIZE) {
            throw IllegalArgumentException("Invalid backup format: envelope exceeds maximum size ($MAX_ENVELOPE_SIZE bytes).")
        }
        val buffer = ByteBuffer.wrap(envelope)
        val fileMagic = ByteArray(4)
        buffer.get(fileMagic)
        if (!fileMagic.contentEquals(magic)) {
            throw IllegalArgumentException("Invalid backup format: unrecognized signature.")
        }
        val version = buffer.int
        if (version > currentVersion) {
            throw IllegalArgumentException("Incompatible backup version ($version). Please update WealthOS.")
        }
        if (version < 1) {
            throw IllegalArgumentException("Invalid backup format: unsupported version ($version).")
        }
        val metadataLen = buffer.int
        if (metadataLen <= 0 || metadataLen > MAX_METADATA_SIZE) {
            throw IllegalArgumentException("Invalid backup metadata size: $metadataLen bytes.")
        }
        if (buffer.remaining() < metadataLen + 16 + 12 + 16) {
            throw IllegalArgumentException("Invalid backup format: payload truncated.")
        }
        val metadataBytes = ByteArray(metadataLen)
        buffer.get(metadataBytes)
        val metadata = BackupMetadata.fromJson(JSONObject(String(metadataBytes, Charsets.UTF_8)))

        val salt = ByteArray(16)
        buffer.get(salt)
        val iv = ByteArray(12)
        buffer.get(iv)

        val ciphertext = ByteArray(buffer.remaining())
        buffer.get(ciphertext)

        // Decrypt with derived key and verify AEAD AAD
        val factory = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
        val trimmedUserPin = userPin.trim()
        val candidates = buildList {
            if (trimmedUserPin.isNotBlank()) add(trimmedUserPin)
            if (userPin.isNotBlank() && userPin != trimmedUserPin) add(userPin)
            if (trimmedUserPin.isBlank()) add(settings.autoVaultKey)
        }

        var decryptedBytes: ByteArray? = null
        for (candidate in candidates) {
            if (candidate.isBlank()) continue
            val pinChars = candidate.toCharArray()
            var secretKeyBytes: ByteArray? = null
            try {
                val pbeSpec = PBEKeySpec(pinChars, salt, 100_000, 256)
                secretKeyBytes = factory.generateSecret(pbeSpec).encoded
                pbeSpec.clearPassword()
                val secretKey = SecretKeySpec(secretKeyBytes, "AES")

                val cipher = Cipher.getInstance("AES/GCM/NoPadding")
                cipher.init(Cipher.DECRYPT_MODE, secretKey, GCMParameterSpec(128, iv))
                cipher.updateAAD(metadataBytes)
                decryptedBytes = cipher.doFinal(ciphertext)
                break
            } catch (_: Exception) {
                // Try next candidate or fail
            } finally {
                secretKeyBytes?.let { java.util.Arrays.fill(it, 0.toByte()) }
                java.util.Arrays.fill(pinChars, '\u0000')
            }
        }

        if (decryptedBytes == null) {
            throw SecurityException("Incorrect PIN / password or corrupted backup payload.")
        }

        return try {
            // Secondary data integrity verification (strict check matching Web)
            val calculatedHash = sha256(decryptedBytes)
            if (metadata.checksumSha256.isBlank() || metadata.checksumSha256 != calculatedHash) {
                throw SecurityException("Backup integrity verification failed: data hash mismatch.")
            }

            val json = JSONObject(String(decryptedBytes, Charsets.UTF_8))
            metadata to json
        } finally {
            java.util.Arrays.fill(decryptedBytes, 0.toByte())
        }
    }

    private fun sha256(bytes: ByteArray): String =
        MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

    private fun JSONObject.optNullableString(name: String): String? =
        if (has(name) && !isNull(name)) {
            val v = optString(name)
            if (v == "null") null else v
        } else null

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
            if (v is String) return v.toLongOrNull() ?: parseTimestampOrNull(v) ?: default
        }
        if (has(snake) && !isNull(snake)) {
            val v = opt(snake)
            if (v is Number) return v.toLong()
            if (v is String) return v.toLongOrNull() ?: parseTimestampOrNull(v) ?: default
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

    private fun parseTimestampOrNull(str: String): Long? {
        return try {
            java.time.Instant.parse(str).toEpochMilli()
        } catch (_: Exception) {
            try {
                java.time.LocalDate.parse(str).atStartOfDay(java.time.ZoneOffset.UTC).toInstant().toEpochMilli()
            } catch (_: Exception) {
                null
            }
        }
    }

    companion object {
        const val SUPABASE_URL = "https://zahzagnindkkttdpmqii.supabase.co"
        const val SUPABASE_ANON_KEY = ""
        const val MIN_ENVELOPE_SIZE = 58
        const val MAX_ENVELOPE_SIZE = 50 * 1024 * 1024 // 50 MB
        const val MAX_METADATA_SIZE = 64 * 1024 // 64 KB
    }
}
