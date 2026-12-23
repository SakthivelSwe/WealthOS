package app.privatemoney.data

import androidx.room.withTransaction
import app.privatemoney.data.local.*
import app.privatemoney.domain.ledger.JournalPosting
import app.privatemoney.domain.ledger.TransactionDraft
import app.privatemoney.domain.ledger.TransactionType
import app.privatemoney.domain.model.Currency
import app.privatemoney.domain.planning.*
import kotlinx.coroutines.flow.Flow
import java.util.UUID

/**
 * Coordinates all Life Events & Marriage Planner persistence and ensures atomic double-entry
 * ledger synchronization for real money movements (payments, refunds, received contributions,
 * and internal savings transfers).
 */
class LifeEventRepository(
    private val db: AppDatabase,
    private val clock: () -> Long = System::currentTimeMillis,
) {
    private val dao = db.lifeEventDao()

    fun observeEvents(): Flow<List<LifeEventEntity>> = dao.observeEvents()
    fun observeDates(): Flow<List<LifeEventDateEntity>> = dao.observeDates()
    fun observeCategories(): Flow<List<LifeEventCategoryEntity>> = dao.observeCategories()
    fun observeCategoryBudgets(): Flow<List<LifeEventCategoryBudgetEntity>> = dao.observeCategoryBudgets()
    fun observeVendors(): Flow<List<LifeEventVendorEntity>> = dao.observeVendors()
    fun observeExpenses(): Flow<List<LifeEventExpenseEntity>> = dao.observeExpenses()
    fun observePayments(): Flow<List<LifeEventPaymentEntity>> = dao.observePayments()
    fun observeContributions(): Flow<List<LifeEventContributionEntity>> = dao.observeContributions()
    fun observeSavingsAllocations(): Flow<List<LifeEventSavingsAllocationEntity>> = dao.observeSavingsAllocations()
    fun observeFundingScenarios(): Flow<List<LifeEventFundingScenarioEntity>> = dao.observeFundingScenarios()
    fun observeLoanOffers(): Flow<List<LifeEventLoanOfferEntity>> = dao.observeLoanOffers()
    fun observeAttachments(): Flow<List<LifeEventAttachmentEntity>> = dao.observeAttachments()

    suspend fun seedDefaultCategoriesIfEmpty() {
        val now = clock()
        db.withTransaction {
            val existing = dao.getAllCategoriesForBackup()
            val seen = existing.map { "${it.groupCode}::${it.name.trim().lowercase()}" }.toMutableSet()
            val toInsert = LifeEventsEngine.DEFAULT_MARRIAGE_CATEGORIES.filter { tmpl ->
                seen.add("${tmpl.groupCode.name}::${tmpl.name.trim().lowercase()}")
            }.map { tmpl ->
                LifeEventCategoryEntity(
                    id = tmpl.id,
                    groupCode = tmpl.groupCode.name,
                    name = tmpl.name,
                    isCustom = false,
                    sortOrder = tmpl.sortOrder,
                    archived = false,
                    createdAt = now,
                    updatedAt = now,
                )
            }
            if (toInsert.isNotEmpty()) {
                dao.insertCategoriesIgnore(toInsert)
            }
        }
    }

    suspend fun upsertCustomCategory(groupCode: EventCategoryGroup, name: String): LifeEventCategoryEntity {
        val trimmed = name.trim()
        require(trimmed.isNotBlank()) { "Category name cannot be blank" }
        val existing = dao.getAllCategoriesForBackup().firstOrNull {
            it.groupCode == groupCode.name && it.name.trim().equals(trimmed, ignoreCase = true)
        }
        if (existing != null) return existing
        val now = clock()
        val entity = LifeEventCategoryEntity(
            id = "lec_custom_" + UUID.randomUUID().toString().replace("-", "").take(16),
            groupCode = groupCode.name,
            name = trimmed,
            isCustom = true,
            sortOrder = 999,
            archived = false,
            createdAt = now,
            updatedAt = now,
        )
        dao.upsertCategory(entity)
        return entity
    }

    suspend fun upsertEvent(event: LifeEventEntity) {
        seedDefaultCategoriesIfEmpty()
        dao.upsertEvent(event.copy(updatedAt = clock()))
    }

    suspend fun archiveEvent(eventId: String) {
        dao.updateEventStatus(eventId, LifeEventStatus.ARCHIVED.name, clock())
    }

    suspend fun upsertDate(date: LifeEventDateEntity) = dao.upsertDate(date.copy(updatedAt = clock()))
    suspend fun deleteDate(id: String) = dao.softDeleteDate(id, clock())

    suspend fun upsertCategoryBudget(eventId: String, categoryId: String, allocatedMinor: Long, notes: String? = null) {
        require(allocatedMinor >= 0L) { "Allocated budget cannot be negative" }
        val now = clock()
        val existing = dao.getAllCategoryBudgetsForBackup().firstOrNull { it.eventId == eventId && it.categoryId == categoryId }
        dao.upsertCategoryBudget(
            LifeEventCategoryBudgetEntity(
                id = existing?.id ?: "lecb_${eventId}_${categoryId}",
                eventId = eventId,
                categoryId = categoryId,
                allocatedMinor = allocatedMinor,
                notes = notes,
                createdAt = existing?.createdAt ?: now,
                updatedAt = now,
            )
        )
    }

    suspend fun upsertVendor(vendor: LifeEventVendorEntity) = dao.upsertVendor(vendor.copy(updatedAt = clock()))
    suspend fun deleteVendor(id: String) = dao.softDeleteVendor(id, clock())

    suspend fun upsertExpense(expense: LifeEventExpenseEntity) = dao.upsertExpense(expense.copy(updatedAt = clock()))

    suspend fun duplicateExpense(expense: LifeEventExpenseEntity): LifeEventExpenseEntity {
        val now = clock()
        val copy = expense.copy(
            id = "lexp_" + UUID.randomUUID().toString().replace("-", "").take(16),
            title = "${expense.title} (Copy)",
            status = EventExpenseStatus.PLANNED.name,
            isActual = false,
            createdAt = now,
            updatedAt = now,
            deletedAt = null,
        )
        dao.upsertExpense(copy)
        return copy
    }

    /**
     * Soft-deletes an expense AND soft-deletes all its payments and linked ledger transactions
     * atomically so ledger balances and summaries never drift.
     */
    suspend fun deleteExpense(expenseId: String) {
        val now = clock()
        db.withTransaction {
            val payments = dao.getPaymentsForExpense(expenseId)
            for (p in payments) {
                dao.softDeletePayment(p.id, now)
                if (!p.txnId.isNullOrBlank()) {
                    db.ledgerDao().softDelete(p.txnId, now)
                }
            }
            dao.softDeleteExpense(expenseId, now)
        }
    }

    /**
     * Records an expense payment or refund atomically, validating balances against
     * existing payment history and optionally posting a balanced double-entry ledger transaction.
     */
    suspend fun recordExpensePayment(
        event: LifeEventEntity,
        expense: LifeEventExpenseEntity,
        kind: EventPaymentKind,
        amountMinor: Long,
        paymentDate: String,
        paymentMethod: String?,
        accountId: String?,
        referenceNote: String?,
        ledgerCategoryId: String? = null,
    ): LifeEventPaymentEntity {
        val existing = dao.getPaymentsForExpense(expense.id)
        val expDomain = expense.toDomain()
        val payDomain = existing.map { it.toDomain() }
        val validation = LifeEventsEngine.validateExpensePayment(expDomain, payDomain, kind, amountMinor)
        require(validation.valid) { validation.error ?: "Invalid payment" }

        val now = clock()
        val paymentId = "lepay_" + UUID.randomUUID().toString().replace("-", "").take(16)
        var linkedTxnId: String? = null

        db.withTransaction {
            if (!accountId.isNullOrBlank()) {
                val acct = db.accountDao().get(accountId)
                if (acct != null) {
                    require(acct.currency.equals(event.currency, ignoreCase = true)) {
                        "Currency mismatch: account '${acct.name}' is ${acct.currency}, event '${event.name}' is ${event.currency}"
                    }
                    val txnId = "txn_le_" + UUID.randomUUID().toString().replace("-", "").take(16)
                    val cur = Currency.fromCode(acct.currency) ?: Currency.INR
                    val txnType = if (kind == EventPaymentKind.REFUND) TransactionType.INCOME else TransactionType.EXPENSE
                    val fallbackCat = if (txnType == TransactionType.INCOME) "cat_income_other" else "cat_other"
                    val draft = TransactionDraft(
                        id = txnId,
                        type = txnType,
                        amountMinor = amountMinor,
                        currency = cur,
                        accountId = acct.id,
                        toAccountId = null,
                        categoryId = ledgerCategoryId ?: fallbackCat,
                    )
                    val legs = JournalPosting.post(draft)
                    check(JournalPosting.isBalanced(legs)) { "Unbalanced journal for life event payment" }

                    db.ledgerDao().insertTxn(
                        TxnEntity(
                            id = txnId,
                            type = txnType.name,
                            amountMinor = amountMinor,
                            currency = cur.code,
                            localDate = paymentDate,
                            localTime = "12:00",
                            accountId = acct.id,
                            toAccountId = null,
                            categoryId = draft.categoryId,
                            merchant = expense.title,
                            description = "${event.name}: ${expense.title} (${kind.name})",
                            notes = referenceNote,
                            paymentMethod = paymentMethod,
                            needWant = "SAVING",
                            imported = false,
                            source = "LIFE_EVENT",
                            createdAt = now,
                            updatedAt = now,
                            deletedAt = null,
                        )
                    )
                    db.ledgerDao().insertEntries(
                        legs.map {
                            JournalEntryEntity(
                                txnId = it.txnId,
                                accountId = it.accountId,
                                categoryId = it.categoryId,
                                amountMinor = it.amountMinor,
                            )
                        }
                    )
                    linkedTxnId = txnId
                }
            }

            val paymentEntity = LifeEventPaymentEntity(
                id = paymentId,
                eventId = event.id,
                expenseId = expense.id,
                txnId = linkedTxnId,
                paymentKind = kind.name,
                amountMinor = amountMinor,
                paymentDate = paymentDate,
                paymentMethod = paymentMethod,
                accountId = accountId,
                referenceNote = referenceNote,
                createdAt = now,
                updatedAt = now,
                deletedAt = null,
            )
            dao.upsertPayment(paymentEntity)

            val updatedSummary = LifeEventsEngine.computeExpenseSummary(
                expDomain,
                payDomain + paymentEntity.toDomain(),
            )
            dao.upsertExpense(
                expense.copy(
                    status = updatedSummary.derivedStatus.name,
                    isActual = updatedSummary.netPaidMinor > 0L,
                    paymentAccountId = accountId ?: expense.paymentAccountId,
                    paymentMethod = paymentMethod ?: expense.paymentMethod,
                    updatedAt = now,
                )
            )
            return@withTransaction paymentEntity
        }.let { return it }
    }

    /**
     * Records or updates a family contribution. Only RECEIVED / PARTIAL amounts deposited into
     * an account create an INCOME ledger entry; EXPECTED contributions never touch the ledger.
     */
    suspend fun upsertContribution(
        event: LifeEventEntity,
        contribution: LifeEventContributionEntity,
        depositToAccountId: String? = null,
    ) {
        val now = clock()
        db.withTransaction {
            val prev = dao.getContribution(contribution.id)
            var txnId = contribution.txnId
            if (prev != null && !prev.txnId.isNullOrBlank() && prev.receivedMinor != contribution.receivedMinor) {
                // Reconcile if received amount changed
                db.ledgerDao().softDelete(prev.txnId, now)
                txnId = null
            }
            val targetAcctId = depositToAccountId ?: contribution.accountId
            if (!targetAcctId.isNullOrBlank() && contribution.receivedMinor > 0L && txnId.isNullOrBlank()) {
                val acct = db.accountDao().get(targetAcctId)
                if (acct != null) {
                    require(acct.currency.equals(event.currency, ignoreCase = true)) {
                        "Currency mismatch: account '${acct.name}' is ${acct.currency}, event '${event.name}' is ${event.currency}"
                    }
                    val newTxnId = "txn_lec_" + UUID.randomUUID().toString().replace("-", "").take(16)
                    val cur = Currency.fromCode(acct.currency) ?: Currency.INR
                    val draft = TransactionDraft(
                        id = newTxnId,
                        type = TransactionType.INCOME,
                        amountMinor = contribution.receivedMinor,
                        currency = cur,
                        accountId = acct.id,
                        toAccountId = null,
                        categoryId = "cat_income_other",
                    )
                    val legs = JournalPosting.post(draft)
                    check(JournalPosting.isBalanced(legs))
                    db.ledgerDao().insertTxn(
                        TxnEntity(
                            id = newTxnId,
                            type = TransactionType.INCOME.name,
                            amountMinor = contribution.receivedMinor,
                            currency = cur.code,
                            localDate = contribution.contributionDate ?: java.time.LocalDate.now().toString(),
                            localTime = "12:00",
                            accountId = acct.id,
                            toAccountId = null,
                            categoryId = draft.categoryId,
                            merchant = contribution.contributorName,
                            description = "${event.name} Contribution: ${contribution.contributorName}",
                            notes = contribution.notes,
                            paymentMethod = contribution.method,
                            needWant = null,
                            imported = false,
                            source = "LIFE_EVENT",
                            createdAt = now,
                            updatedAt = now,
                            deletedAt = null,
                        )
                    )
                    db.ledgerDao().insertEntries(
                        legs.map { JournalEntryEntity(txnId = it.txnId, accountId = it.accountId, categoryId = it.categoryId, amountMinor = it.amountMinor) }
                    )
                    txnId = newTxnId
                }
            }

            dao.upsertContribution(contribution.copy(txnId = txnId, accountId = targetAcctId, updatedAt = now))
        }
    }

    suspend fun deleteContribution(id: String) {
        val now = clock()
        db.withTransaction {
            val prev = dao.getContribution(id)
            if (prev != null && !prev.txnId.isNullOrBlank()) {
                db.ledgerDao().softDelete(prev.txnId, now)
            }
            dao.softDeleteContribution(id, now)
        }
    }

    /**
     * Records a monthly savings allocation. When both distinct source & destination accounts are
     * provided, records an internal TRANSFER (never income or expense) in the double-entry ledger.
     */
    suspend fun recordSavingsAllocation(
        event: LifeEventEntity,
        allocation: LifeEventSavingsAllocationEntity,
    ) {
        val now = clock()
        db.withTransaction {
            var txnId = allocation.txnId
            if (allocation.actualSavedMinor > 0L &&
                !allocation.fromAccountId.isNullOrBlank() &&
                !allocation.toAccountId.isNullOrBlank() &&
                allocation.fromAccountId != allocation.toAccountId &&
                txnId.isNullOrBlank()
            ) {
                val src = db.accountDao().get(allocation.fromAccountId)
                val dst = db.accountDao().get(allocation.toAccountId)
                if (src != null && dst != null) {
                    require(src.currency.equals(dst.currency, ignoreCase = true) && src.currency.equals(event.currency, ignoreCase = true)) {
                        "Currency mismatch: internal savings transfer accounts (${src.currency}/${dst.currency}) must match event (${event.currency})"
                    }
                    val newTxnId = "txn_les_" + UUID.randomUUID().toString().replace("-", "").take(16)
                    val cur = Currency.fromCode(src.currency) ?: Currency.INR
                    val draft = TransactionDraft(
                        id = newTxnId,
                        type = TransactionType.TRANSFER,
                        amountMinor = allocation.actualSavedMinor,
                        currency = cur,
                        accountId = src.id,
                        toAccountId = dst.id,
                        categoryId = null,
                    )
                    val legs = JournalPosting.post(draft)
                    check(JournalPosting.isBalanced(legs))
                    db.ledgerDao().insertTxn(
                        TxnEntity(
                            id = newTxnId,
                            type = TransactionType.TRANSFER.name,
                            amountMinor = allocation.actualSavedMinor,
                            currency = cur.code,
                            localDate = allocation.allocationDate ?: java.time.LocalDate.now().toString(),
                            localTime = "12:00",
                            accountId = src.id,
                            toAccountId = dst.id,
                            categoryId = null,
                            merchant = event.name,
                            description = "${event.name} Savings Transfer (${allocation.month})",
                            notes = allocation.notes,
                            paymentMethod = "TRANSFER",
                            needWant = "SAVING",
                            imported = false,
                            source = "LIFE_EVENT",
                            createdAt = now,
                            updatedAt = now,
                            deletedAt = null,
                        )
                    )
                    db.ledgerDao().insertEntries(
                        legs.map { JournalEntryEntity(txnId = it.txnId, accountId = it.accountId, categoryId = it.categoryId, amountMinor = it.amountMinor) }
                    )
                    txnId = newTxnId
                }
            }
            if (!allocation.goalId.isNullOrBlank() && allocation.actualSavedMinor > 0L && allocation.txnId.isNullOrBlank()) {
                db.goalDao().addContribution(allocation.goalId, allocation.actualSavedMinor, now)
            }
            dao.upsertSavingsAllocation(allocation.copy(txnId = txnId, updatedAt = now))
        }
    }

    suspend fun deleteSavingsAllocation(id: String) {
        val now = clock()
        db.withTransaction {
            val prev = dao.getAllSavingsAllocationsForBackup().firstOrNull { it.id == id && it.deletedAt == null }
            if (prev != null) {
                if (!prev.txnId.isNullOrBlank()) {
                    db.ledgerDao().softDelete(prev.txnId, now)
                }
                if (!prev.goalId.isNullOrBlank() && prev.actualSavedMinor > 0L) {
                    db.goalDao().addContribution(prev.goalId, -prev.actualSavedMinor, now)
                }
            }
            dao.softDeleteSavingsAllocation(id, now)
        }
    }
    suspend fun upsertFundingScenario(scenario: LifeEventFundingScenarioEntity) = dao.upsertFundingScenario(scenario.copy(updatedAt = clock()))
    suspend fun deleteFundingScenario(id: String) = dao.softDeleteFundingScenario(id, clock())
    suspend fun upsertLoanOffer(offer: LifeEventLoanOfferEntity) = dao.upsertLoanOffer(offer.copy(updatedAt = clock()))
    suspend fun deleteLoanOffer(id: String) = dao.softDeleteLoanOffer(id, clock())
    suspend fun upsertAttachment(attachment: LifeEventAttachmentEntity) = dao.upsertAttachment(attachment)
    suspend fun deleteAttachment(id: String) = dao.softDeleteAttachment(id, clock())
}

fun LifeEventExpenseEntity.toDomain(): EventExpenseRecord = EventExpenseRecord(
    id = id,
    categoryId = categoryId,
    vendorId = vendorId,
    title = title,
    estimatedMinor = estimatedMinor,
    agreedMinor = agreedMinor,
    status = runCatching { EventExpenseStatus.valueOf(status) }.getOrDefault(EventExpenseStatus.PLANNED),
    dueDate = dueDate,
    isActual = isActual,
    deletedAt = deletedAt,
)

fun LifeEventPaymentEntity.toDomain(): EventPaymentRecord = EventPaymentRecord(
    id = id,
    expenseId = expenseId,
    paymentKind = runCatching { EventPaymentKind.valueOf(paymentKind) }.getOrDefault(EventPaymentKind.INSTALLMENT),
    amountMinor = amountMinor,
    paymentDate = paymentDate,
    deletedAt = deletedAt,
)

fun LifeEventVendorEntity.toDomain(): EventVendorRecord = EventVendorRecord(
    id = id,
    name = name,
    categoryId = categoryId,
    quotedMinor = quotedMinor,
    agreedMinor = agreedMinor,
    dueDate = dueDate,
    deletedAt = deletedAt,
)

fun LifeEventContributionEntity.toDomain(): EventContributionRecord = EventContributionRecord(
    id = id,
    contributorName = contributorName,
    expectedMinor = expectedMinor,
    receivedMinor = receivedMinor,
    status = runCatching { ContributionStatus.valueOf(status) }.getOrDefault(ContributionStatus.EXPECTED),
    deletedAt = deletedAt,
)

fun LifeEventSavingsAllocationEntity.toDomain(): EventSavingsAllocationRecord = EventSavingsAllocationRecord(
    id = id,
    month = month,
    plannedMinor = plannedMinor,
    actualSavedMinor = actualSavedMinor,
    deletedAt = deletedAt,
)
