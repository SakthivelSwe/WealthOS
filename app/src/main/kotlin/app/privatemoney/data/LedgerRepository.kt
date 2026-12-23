package app.privatemoney.data

import androidx.paging.PagingSource
import androidx.room.withTransaction
import app.privatemoney.data.local.AppDatabase
import app.privatemoney.data.local.JournalEntryEntity
import app.privatemoney.data.local.LaneTotalRow
import app.privatemoney.data.local.TxnEntity
import app.privatemoney.domain.ledger.JournalPosting
import app.privatemoney.domain.ledger.TransactionDraft
import app.privatemoney.domain.ledger.TransactionType
import kotlinx.coroutines.flow.Flow

/** Extra descriptive fields stored alongside the draft. None of these affect balances. */
data class TransactionDetails(
    val localDate: String,
    val localTime: String,
    val merchant: String? = null,
    val description: String? = null,
    val notes: String? = null,
    val paymentMethod: String? = null,
    val needWant: String? = null,
    val imported: Boolean = false,
    val source: String = "MANUAL",
    val jarBucket: String? = null,
    val spendEmotionTag: String? = null,
    val paymentRail: String? = null,
    val rrn: String? = null,
    val counterpartyName: String? = null,
    val vpa: String? = null,
    val importBatchId: String? = null,
    val userOverridden: Boolean = false,
    val isRecurringMandate: Boolean = false,
)

class LedgerRepository(private val db: AppDatabase, private val clock: () -> Long = System::currentTimeMillis) {

    /**
     * Posts a transaction atomically: the domain engine builds balanced journal legs, then the
     * transaction row and every leg are written in one database transaction. Any failure rolls back.
     */
    suspend fun record(draft: TransactionDraft, details: TransactionDetails) {
        val legs = JournalPosting.post(draft)
        check(JournalPosting.isBalanced(legs)) { "Unbalanced journal" }
        val now = clock()
        db.withTransaction {
            val acctDao = db.accountDao()
            val src = acctDao.get(draft.accountId)
            if (src != null) {
                require(src.currency.equals(draft.currency.code, ignoreCase = true)) {
                    "Currency mismatch: account '${src.name}' is ${src.currency}, transaction is ${draft.currency.code}"
                }
            }
            if (draft.toAccountId != null) {
                val dst = acctDao.get(draft.toAccountId!!)
                if (dst != null) {
                    require(dst.currency.equals(draft.currency.code, ignoreCase = true)) {
                        "Currency mismatch: destination account '${dst.name}' is ${dst.currency}, transaction is ${draft.currency.code}"
                    }
                }
            }
            val dao = db.ledgerDao()
            dao.insertTxn(
                TxnEntity(
                    id = draft.id,
                    type = draft.type.name,
                    amountMinor = draft.amountMinor,
                    currency = draft.currency.code,
                    localDate = details.localDate,
                    localTime = details.localTime,
                    accountId = draft.accountId,
                    toAccountId = draft.toAccountId,
                    categoryId = draft.categoryId,
                    merchant = details.merchant,
                    description = details.description,
                    notes = details.notes,
                    paymentMethod = details.paymentMethod,
                    needWant = details.needWant,
                    imported = details.imported,
                    source = details.source,
                    createdAt = now,
                    updatedAt = now,
                    deletedAt = null,
                    jarBucket = details.jarBucket,
                    spendEmotionTag = details.spendEmotionTag,
                    paymentRail = details.paymentRail,
                    rrn = details.rrn,
                    counterpartyName = details.counterpartyName,
                    vpa = details.vpa,
                    importBatchId = details.importBatchId,
                    userOverridden = details.userOverridden,
                    isRecurringMandate = details.isRecurringMandate,
                ),
            )
            dao.insertEntries(legs.map { JournalEntryEntity(txnId = it.txnId, accountId = it.accountId, categoryId = it.categoryId, amountMinor = it.amountMinor) })
        }
    }

    suspend fun getTxn(id: String): TxnEntity? = db.ledgerDao().getTxn(id)

    /**
     * Safely replaces an existing transaction:
     * 1. Validates the new draft and builds balanced journal legs.
     * 2. Soft-deletes the old transaction to preserve audit history.
     * 3. Inserts the new transaction and legs atomically within a DB transaction.
     */
    suspend fun replace(oldId: String, newDraft: TransactionDraft, newDetails: TransactionDetails) {
        val legs = JournalPosting.post(newDraft)
        check(JournalPosting.isBalanced(legs)) { "Unbalanced journal" }
        val now = clock()
        db.withTransaction {
            val acctDao = db.accountDao()
            val src = acctDao.get(newDraft.accountId)
            if (src != null) {
                require(src.currency.equals(newDraft.currency.code, ignoreCase = true)) {
                    "Currency mismatch: account '${src.name}' is ${src.currency}, transaction is ${newDraft.currency.code}"
                }
            }
            if (newDraft.toAccountId != null) {
                val dst = acctDao.get(newDraft.toAccountId!!)
                if (dst != null) {
                    require(dst.currency.equals(newDraft.currency.code, ignoreCase = true)) {
                        "Currency mismatch: destination account '${dst.name}' is ${dst.currency}, transaction is ${newDraft.currency.code}"
                    }
                }
            }
            val dao = db.ledgerDao()
            val deleted = dao.softDelete(oldId, now)
            check(deleted > 0) { "Transaction $oldId not found or already deleted" }
            dao.insertTxn(
                TxnEntity(
                    id = newDraft.id,
                    type = newDraft.type.name,
                    amountMinor = newDraft.amountMinor,
                    currency = newDraft.currency.code,
                    localDate = newDetails.localDate,
                    localTime = newDetails.localTime,
                    accountId = newDraft.accountId,
                    toAccountId = newDraft.toAccountId,
                    categoryId = newDraft.categoryId,
                    merchant = newDetails.merchant,
                    description = newDetails.description,
                    notes = newDetails.notes,
                    paymentMethod = newDetails.paymentMethod,
                    needWant = newDetails.needWant,
                    imported = newDetails.imported,
                    source = newDetails.source,
                    createdAt = now,
                    updatedAt = now,
                    deletedAt = null,
                    jarBucket = newDetails.jarBucket,
                    spendEmotionTag = newDetails.spendEmotionTag,
                    paymentRail = newDetails.paymentRail,
                    rrn = newDetails.rrn,
                    counterpartyName = newDetails.counterpartyName,
                    vpa = newDetails.vpa,
                    importBatchId = newDetails.importBatchId,
                    userOverridden = newDetails.userOverridden,
                    isRecurringMandate = newDetails.isRecurringMandate,
                ),
            )
            dao.insertEntries(legs.map { JournalEntryEntity(txnId = it.txnId, accountId = it.accountId, categoryId = it.categoryId, amountMinor = it.amountMinor) })
        }
    }

    /** Soft delete keeps the record for audit; balances ignore deleted transactions. */
    suspend fun get(id: String): TxnEntity? = db.ledgerDao().getTxn(id)

    suspend fun delete(id: String): Boolean = db.ledgerDao().softDelete(id, clock()) > 0

    suspend fun updateDetails(id: String, merchant: String?, description: String?, notes: String?): Boolean =
        db.ledgerDao().updateDetails(id, merchant, description, notes, clock()) > 0

    fun observeRecent(limit: Int): Flow<List<TxnEntity>> = db.ledgerDao().observeRecent(limit)

    fun pagingSource(query: String = ""): PagingSource<Int, TxnEntity> = 
        if (query.isBlank()) db.ledgerDao().pagingSource() else db.ledgerDao().pagingSourceFiltered(query)

    fun observeLiquidBalance(currency: String? = null): Flow<Long> = db.ledgerDao().observeLiquidBalance(currency)

    /** Total of [type] transactions with localDate in [fromDate, toDate) (ISO yyyy-MM-dd strings). */
    fun observeTotal(type: TransactionType, fromDate: String, toDate: String, currency: String? = null): Flow<Long> =
        db.ledgerDao().observeTotal(type.name, fromDate, toDate, currency)

    fun observeLaneTotals(fromDate: String, toDate: String, currency: String? = null): Flow<List<LaneTotalRow>> =
        db.ledgerDao().observeLaneTotals(fromDate, toDate, currency)

    fun observeMonthlyTotals(fromDate: String, currency: String? = null): Flow<List<app.privatemoney.data.local.MonthlyTotalRow>> =
        db.ledgerDao().observeMonthlyTotals(fromDate, currency)

    fun observeTopCategories(fromDate: String, toDate: String, limit: Int, currency: String? = null): Flow<List<app.privatemoney.data.local.CategorySpendRow>> =
        db.ledgerDao().observeTopCategories(fromDate, toDate, limit, currency)
}
