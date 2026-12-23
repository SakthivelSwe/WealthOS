package app.privatemoney.domain.imports

import app.privatemoney.domain.ledger.TransactionType
import java.time.LocalDate
import java.time.temporal.ChronoUnit
import kotlin.math.abs

enum class ReconRowState {
    MATCHED,
    SUGGESTED_MATCH,
    DUPLICATE,
    UNMATCHED,
}

enum class ReconSessionStatus {
    FULLY_RECONCILED,
    PARTIALLY_RECONCILED,
    UNRECONCILED,
}

data class ReconLedgerTxn(
    val id: String,
    val accountId: String,
    val dateYmd: String,
    val amountMinor: Long,
    val type: TransactionType,
    val merchant: String? = null,
    val description: String? = null,
    val reference: String? = null,
    val deletedAt: Long? = null,
)

data class ReconciledStatementRow(
    val statementRow: ParsedStatementRow,
    val state: ReconRowState,
    val matchedLedgerTxnId: String?,
    val matchConfidencePct: Int,
    val matchReason: String,
    val createConfirmed: Boolean,
)

data class BankReconciliationResult(
    val accountId: String,
    val status: ReconSessionStatus,
    val statementOpeningMinor: Long?,
    val statementClosingMinor: Long?,
    val ledgerExpectedClosingMinor: Long?,
    val closingDifferenceMinor: Long?,
    val explanation: String,
    val matchedCount: Int,
    val suggestedCount: Int,
    val duplicateCount: Int,
    val unmatchedCount: Int,
    val rows: List<ReconciledStatementRow>,
)

/**
 * Guided Bank Reconciliation Engine.
 * Matches parsed statement rows against existing non-deleted ledger entries using
 * RRN/UTR, date window (+/-3 days), amount, account, and type (never narration alone).
 */
object BankReconciliationEngine {

    fun reconcile(
        accountId: String,
        ledgerOpeningBalanceMinor: Long,
        existingTxns: List<ReconLedgerTxn>,
        parseResult: StatementParseResult,
    ): BankReconciliationResult {
        val activeLedger = existingTxns.filter { it.deletedAt == null && it.accountId == accountId }
        val usedLedgerIds = mutableSetOf<String>()
        val seenInFileKeys = mutableSetOf<String>()
        val seenInFileRrns = mutableSetOf<String>()

        val reconciled = mutableListOf<ReconciledStatementRow>()

        for (row in parseResult.rows) {
            val ref = row.reference?.trim()?.takeIf { it.isNotEmpty() }
            val fileKey = "${row.date}|${row.amountMinor}|${row.type}|${row.description.trim().lowercase()}"

            // 0. Check in-file duplicate first
            if ((ref != null && !seenInFileRrns.add(ref)) || !seenInFileKeys.add(fileKey)) {
                reconciled.add(
                    ReconciledStatementRow(
                        statementRow = row,
                        state = ReconRowState.DUPLICATE,
                        matchedLedgerTxnId = null,
                        matchConfidencePct = 100,
                        matchReason = "Duplicate entry inside imported statement",
                        createConfirmed = false,
                    )
                )
                continue
            }

            // 1. Exact RRN + amount match against ledger
            val rrnMatch = if (ref != null) {
                activeLedger.firstOrNull {
                    it.id !in usedLedgerIds &&
                        it.reference?.trim()?.equals(ref, ignoreCase = true) == true &&
                        it.amountMinor == row.amountMinor
                }
            } else null

            if (rrnMatch != null) {
                usedLedgerIds.add(rrnMatch.id)
                reconciled.add(
                    ReconciledStatementRow(
                        statementRow = row,
                        state = ReconRowState.MATCHED,
                        matchedLedgerTxnId = rrnMatch.id,
                        matchConfidencePct = 100,
                        matchReason = "Exact RRN/UTR ($ref) & amount match",
                        createConfirmed = false,
                    )
                )
                continue
            }

            // 2. Exact date + amount + type match
            val exactMatch = activeLedger.firstOrNull {
                it.id !in usedLedgerIds &&
                    it.dateYmd == row.date.toString() &&
                    it.amountMinor == row.amountMinor &&
                    it.type == row.type
            }
            if (exactMatch != null) {
                usedLedgerIds.add(exactMatch.id)
                reconciled.add(
                    ReconciledStatementRow(
                        statementRow = row,
                        state = ReconRowState.MATCHED,
                        matchedLedgerTxnId = exactMatch.id,
                        matchConfidencePct = 95,
                        matchReason = "Exact date, amount & type match",
                        createConfirmed = false,
                    )
                )
                continue
            }

            // 3. Suggested multi-signal match (+/- 3 calendar days, same amount & type, narration overlap)
            val suggested = activeLedger.firstOrNull { txn ->
                if (txn.id in usedLedgerIds || txn.amountMinor != row.amountMinor || txn.type != row.type) return@firstOrNull false
                val txnDate = runCatching { LocalDate.parse(txn.dateYmd) }.getOrNull() ?: return@firstOrNull false
                val daysDiff = abs(ChronoUnit.DAYS.between(txnDate, row.date))
                if (daysDiff > 3L) return@firstOrNull false
                hasNarrationTokenOverlap(row.merchant ?: row.description, txn.merchant ?: txn.description)
            }

            if (suggested != null) {
                usedLedgerIds.add(suggested.id)
                reconciled.add(
                    ReconciledStatementRow(
                        statementRow = row,
                        state = ReconRowState.SUGGESTED_MATCH,
                        matchedLedgerTxnId = suggested.id,
                        matchConfidencePct = 80,
                        matchReason = "Same amount/type within 3 days of ${suggested.dateYmd}",
                        createConfirmed = false,
                    )
                )
                continue
            }

            // 4. Unmatched missing transaction (user must confirm before creating!)
            reconciled.add(
                ReconciledStatementRow(
                    statementRow = row,
                    state = ReconRowState.UNMATCHED,
                    matchedLedgerTxnId = null,
                    matchConfidencePct = 0,
                    matchReason = "Not found in WealthOS ledger for this account",
                    createConfirmed = false,
                )
            )
        }

        val matchedCount = reconciled.count { it.state == ReconRowState.MATCHED }
        val suggestedCount = reconciled.count { it.state == ReconRowState.SUGGESTED_MATCH }
        val duplicateCount = reconciled.count { it.state == ReconRowState.DUPLICATE }
        val unmatchedCount = reconciled.count { it.state == ReconRowState.UNMATCHED }

        val stmtOpen = parseResult.openingBalanceMinor
        val stmtClose = parseResult.closingBalanceMinor

        val ledgerPeriodNet = reconciled.sumOf { r ->
            if (r.state == ReconRowState.MATCHED || r.state == ReconRowState.SUGGESTED_MATCH) {
                if (r.statementRow.type == TransactionType.INCOME) r.statementRow.amountMinor else -r.statementRow.amountMinor
            } else 0L
        }
        val expectedLedgerClosing = stmtOpen?.let { it + ledgerPeriodNet } ?: ledgerOpeningBalanceMinor
        val closingDiff = if (stmtClose != null) expectedLedgerClosing - stmtClose else null

        val status = when {
            reconciled.isEmpty() -> ReconSessionStatus.UNRECONCILED
            unmatchedCount == 0 && suggestedCount == 0 && (closingDiff == null || closingDiff == 0L) ->
                ReconSessionStatus.FULLY_RECONCILED
            matchedCount > 0 -> ReconSessionStatus.PARTIALLY_RECONCILED
            else -> ReconSessionStatus.UNRECONCILED
        }

        val explanation = when {
            reconciled.isEmpty() -> "No transactions parsed from statement."
            status == ReconSessionStatus.FULLY_RECONCILED ->
                "All statement entries matched and balances reconcile with zero discrepancy."
            closingDiff != null && closingDiff != 0L ->
                "Opening/closing balance differs by ${abs(closingDiff)} minor units ($unmatchedCount missing, $suggestedCount suggested matches)."
            else ->
                "$matchedCount matched, $suggestedCount suggested, $unmatchedCount missing entries awaiting confirmation."
        }

        return BankReconciliationResult(
            accountId = accountId,
            status = status,
            statementOpeningMinor = stmtOpen,
            statementClosingMinor = stmtClose,
            ledgerExpectedClosingMinor = expectedLedgerClosing,
            closingDifferenceMinor = closingDiff,
            explanation = explanation,
            matchedCount = matchedCount,
            suggestedCount = suggestedCount,
            duplicateCount = duplicateCount,
            unmatchedCount = unmatchedCount,
            rows = reconciled,
        )
    }

    private fun hasNarrationTokenOverlap(a: String?, b: String?): Boolean {
        val ta = a.orEmpty().lowercase().split(Regex("[^a-z0-9]+")).filter { it.length >= 3 }.toSet()
        val tb = b.orEmpty().lowercase().split(Regex("[^a-z0-9]+")).filter { it.length >= 3 }.toSet()
        if (ta.isEmpty() || tb.isEmpty()) return true // weak fallback when merchant is omitted
        return ta.intersect(tb).isNotEmpty()
    }
}
