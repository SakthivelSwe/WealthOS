package app.privatemoney.ui.v21

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.privatemoney.data.AccountRepository
import app.privatemoney.data.AppSettings
import app.privatemoney.data.LedgerRepository
import app.privatemoney.data.LifeEventRepository
import app.privatemoney.data.PlanningRepository
import app.privatemoney.data.TransactionDetails
import app.privatemoney.data.local.AccountWithBalance
import app.privatemoney.data.local.AppDatabase
import app.privatemoney.data.local.NetWorthValuationEntity
import app.privatemoney.data.local.ReconciliationSessionEntity
import app.privatemoney.data.local.RecurringTxnEntity
import app.privatemoney.domain.imports.BankReconciliationEngine
import app.privatemoney.domain.imports.BankReconciliationResult
import app.privatemoney.domain.imports.Classifier
import app.privatemoney.domain.imports.ReconLedgerTxn
import app.privatemoney.domain.imports.ReconRowState
import app.privatemoney.domain.imports.StatementParser
import app.privatemoney.domain.ledger.TransactionDraft
import app.privatemoney.domain.ledger.TransactionType
import app.privatemoney.domain.model.AccountType
import app.privatemoney.domain.model.Currency
import app.privatemoney.domain.planning.CashFlowForecastEngine
import app.privatemoney.domain.planning.CashFlowForecastInput
import app.privatemoney.domain.planning.CashFlowForecastResult
import app.privatemoney.domain.planning.CurrencyNetWorthBreakdown
import app.privatemoney.domain.planning.ForecastDebtRule
import app.privatemoney.domain.planning.ForecastEventObligation
import app.privatemoney.domain.planning.ForecastRecurringRule
import app.privatemoney.domain.planning.ForecastSavingsRule
import app.privatemoney.domain.planning.ForecastScenario
import app.privatemoney.domain.planning.LifeEventStatus
import app.privatemoney.domain.planning.NetWorthAccountInput
import app.privatemoney.domain.planning.NetWorthDebtInput
import app.privatemoney.domain.planning.NetWorthEngine
import app.privatemoney.domain.planning.NetWorthValuationInput
import app.privatemoney.domain.planning.RecurringBillRecord
import app.privatemoney.domain.planning.SubscriptionsEngine
import app.privatemoney.domain.planning.SubscriptionsOverview
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.util.UUID

data class CashFlowControls(
    val scenario: ForecastScenario = ForecastScenario.EXPECTED,
    val horizonDays: Int = 90,
    val selectedAccountId: String? = null,
    val excludeUncertain: Boolean = false,
    val excludePlannedEvents: Boolean = false,
)

data class ReconUiState(
    val selectedAccountId: String? = null,
    val statementText: String = "",
    val result: BankReconciliationResult? = null,
    val selectedMissingIndices: Set<Int> = emptySet(),
    val statusMessage: String? = null,
    val isWorking: Boolean = false,
)

data class V21UiState(
    val currency: Currency = Currency.INR,
    val accounts: List<AccountWithBalance> = emptyList(),
    val cashFlowControls: CashFlowControls = CashFlowControls(),
    val cashFlowResult: CashFlowForecastResult? = null,
    val subscriptionsOverview: SubscriptionsOverview? = null,
    val recurringEntities: List<RecurringTxnEntity> = emptyList(),
    val netWorthBreakdowns: List<CurrencyNetWorthBreakdown> = emptyList(),
    val netWorthValuations: List<NetWorthValuationEntity> = emptyList(),
    val reconSessions: List<ReconciliationSessionEntity> = emptyList(),
    val reconUi: ReconUiState = ReconUiState(),
)

class V21ViewModel(
    private val db: AppDatabase,
    private val accountsRepo: AccountRepository,
    private val ledger: LedgerRepository,
    private val planning: PlanningRepository,
    private val lifeEvents: LifeEventRepository,
    private val settings: AppSettings,
    private val clock: () -> Long = System::currentTimeMillis,
) : ViewModel() {

    private val cfControls = MutableStateFlow(CashFlowControls())
    private val reconState = MutableStateFlow(ReconUiState())
    private val refreshTick = MutableStateFlow(0)

    private val lifeEventObsFlow = combine(
        lifeEvents.observeEvents(),
        lifeEvents.observeExpenses(),
        lifeEvents.observePayments(),
    ) { evs, exps, pays -> Triple(evs, exps, pays) }

    private val baseDataFlow = combine(
        accountsRepo.observeActiveWithBalances(),
        planning.observeAllRecurringTxns(),
        planning.observeDebts(),
        planning.observeGoals(),
        planning.observeNetWorthValuations(),
    ) { accts, recs, debts, goals, vals ->
        listOf(accts, recs, debts, goals, vals)
    }

    val uiState: StateFlow<V21UiState> = combine(
        baseDataFlow,
        planning.observeReconciliationSessions(),
        lifeEventObsFlow,
        cfControls,
        reconState,
    ) { base, reconSessions, leData, cfCtrl, rUi ->
        @Suppress("UNCHECKED_CAST")
        val accts = base[0] as List<AccountWithBalance>
        @Suppress("UNCHECKED_CAST")
        val recs = base[1] as List<RecurringTxnEntity>
        @Suppress("UNCHECKED_CAST")
        val debts = base[2] as List<app.privatemoney.data.local.DebtEntity>
        @Suppress("UNCHECKED_CAST")
        val goals = base[3] as List<app.privatemoney.data.local.GoalEntity>
        @Suppress("UNCHECKED_CAST")
        val vals = base[4] as List<NetWorthValuationEntity>

        val currency = settings.currency
        val curCode = currency.code
        val todayStr = LocalDate.now().toString()

        // 1. Cash Flow Forecast
        val matchingAccts = accts.filter { it.account.currency.equals(curCode, ignoreCase = true) }
        val liquidTypes = setOf(AccountType.BANK.name, AccountType.CASH.name, AccountType.UPI_WALLET.name, AccountType.SAVINGS.name)
        val scopedAccount = cfCtrl.selectedAccountId?.let { id -> matchingAccts.find { it.account.id == id } }
        val openingMinor = if (scopedAccount != null) {
            scopedAccount.currentBalanceMinor
        } else {
            matchingAccts.filter { it.account.type in liquidTypes }.sumOf { it.currentBalanceMinor }
        }

        val eventObligations = buildList {
            val activeEvents = leData.first.filter {
                it.deletedAt == null &&
                    it.status == LifeEventStatus.ACTIVE.name &&
                    it.currency.equals(curCode, ignoreCase = true)
            }
            for (ev in activeEvents) {
                val evExps = leData.second.filter { it.eventId == ev.id && it.deletedAt == null && !it.dueDate.isNullOrBlank() }
                for (ex in evExps) {
                    val pays = leData.third.filter { it.expenseId == ex.id && it.deletedAt == null }
                    val paidNet = pays.sumOf {
                        when (it.paymentKind) {
                            "REFUND" -> -it.amountMinor
                            else -> it.amountMinor
                        }
                    }
                    val target = if (ex.agreedMinor > 0L) ex.agreedMinor else ex.estimatedMinor
                    val rem = maxOf(0L, target - paidNet)
                    if (rem > 0L && ex.status != "CANCELLED" && ex.status != "REFUNDED") {
                        add(
                            ForecastEventObligation(
                                id = ex.id,
                                title = "${ev.name}: ${ex.title}",
                                remainingPayableMinor = rem,
                                currency = ev.currency,
                                dueDate = ex.dueDate!!,
                                isPlannedOnly = !ex.isActual && ex.agreedMinor <= 0L,
                            )
                        )
                    }
                }
            }
        }

        val cfResult = CashFlowForecastEngine.forecast(
            CashFlowForecastInput(
                todayYmd = todayStr,
                horizonDays = cfCtrl.horizonDays,
                currency = curCode,
                openingLiquidBalanceMinor = openingMinor,
                expectedSalaryMonthlyMinor = settings.basisIncomeMinor,
                salaryDayOfMonth = settings.paydayWindowStartDay.coerceIn(1, 28),
                salaryIsUncertain = settings.incomeScheduleType == "IRREGULAR",
                recurringRules = recs.map { r ->
                    ForecastRecurringRule(
                        id = r.id,
                        title = r.description ?: "Scheduled Bill",
                        type = r.type,
                        amountMinor = r.amountMinor,
                        currency = r.currency,
                        accountId = r.accountId,
                        frequency = r.frequency,
                        nextRunDate = r.nextRunDate,
                        active = r.active,
                        archived = r.archived,
                        affectsLiquidPool = true,
                    )
                },
                debts = debts.map { d ->
                    ForecastDebtRule(
                        id = d.id,
                        name = d.name,
                        monthlyEmiMinor = d.expectedMonthlyPaymentMinor,
                        currency = d.currency,
                        dueDayOfMonth = 5,
                        archived = d.archived,
                    )
                },
                savingsRules = goals.map { g ->
                    ForecastSavingsRule(
                        id = g.id,
                        name = g.name,
                        monthlyContributionMinor = g.plannedMonthlyContributionMinor,
                        currency = g.currency,
                        dayOfMonth = 10,
                        archived = g.archived,
                        affectsSelectedPool = scopedAccount != null,
                    )
                },
                eventObligations = eventObligations,
                scenario = cfCtrl.scenario,
                excludeUncertainForecasts = cfCtrl.excludeUncertain,
                excludePlannedOnlyEvents = cfCtrl.excludePlannedEvents,
                accountScopeId = scopedAccount?.account?.id,
            )
        )

        // 2. Subscriptions Overview
        val subOverview = SubscriptionsEngine.summarizeBills(
            bills = recs.map { r ->
                RecurringBillRecord(
                    id = r.id,
                    title = r.description ?: "Recurring Item",
                    type = r.type,
                    amountMinor = r.amountMinor,
                    currency = r.currency,
                    frequency = r.frequency,
                    nextRunDate = r.nextRunDate,
                    renewalDate = r.renewalDate,
                    active = r.active,
                    archived = r.archived,
                    reminderDaysBefore = r.reminderDaysBefore,
                    cancellationNotes = r.cancellationNotes,
                )
            },
            paidOccurrenceKeysOrIds = emptySet(),
            todayYmd = todayStr,
            currency = curCode,
        )

        // 3. Net Worth by Currency
        val nwBreakdowns = NetWorthEngine.computeByCurrency(
            accounts = accts.map { awb ->
                NetWorthAccountInput(
                    id = awb.account.id,
                    name = awb.account.name,
                    type = awb.account.type,
                    currency = awb.account.currency,
                    balanceMinor = awb.currentBalanceMinor,
                    includeInNetWorth = awb.account.includeInNetWorth,
                    archived = awb.account.archived,
                )
            },
            debts = debts.map { d ->
                NetWorthDebtInput(
                    id = d.id,
                    name = d.name,
                    currency = d.currency,
                    currentBalanceMinor = d.currentBalanceMinor,
                    archived = d.archived,
                )
            },
            valuations = vals.map { v ->
                NetWorthValuationInput(
                    id = v.id,
                    accountId = v.accountId,
                    assetLabel = v.assetLabel,
                    assetKind = v.assetKind,
                    valuationMinor = v.valuationMinor,
                    currency = v.currency,
                    valuationDate = v.valuationDate,
                    deletedAt = v.deletedAt,
                )
            },
        )

        V21UiState(
            currency = currency,
            accounts = accts,
            cashFlowControls = cfCtrl,
            cashFlowResult = cfResult,
            subscriptionsOverview = subOverview,
            recurringEntities = recs,
            netWorthBreakdowns = nwBreakdowns,
            netWorthValuations = vals,
            reconSessions = reconSessions,
            reconUi = rUi.copy(selectedAccountId = rUi.selectedAccountId ?: accts.firstOrNull()?.account?.id),
        )
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), V21UiState(currency = settings.currency))

    // --- Cash Flow Controls ---
    fun updateCashFlowControls(transform: (CashFlowControls) -> CashFlowControls) {
        cfControls.update(transform)
    }

    // --- Subscriptions CRUD ---
    fun createSubscription(
        title: String,
        amountMinor: Long,
        frequency: String,
        nextRunDate: String,
        accountId: String,
        renewalDate: String?,
        cancellationNotes: String?,
    ) {
        viewModelScope.launch(Dispatchers.IO) {
            val cur = uiState.value.accounts.find { it.account.id == accountId }?.account?.currency ?: settings.currency.code
            planning.createRecurringTxn(
                type = "EXPENSE",
                amountMinor = amountMinor,
                currency = cur,
                accountId = accountId,
                categoryId = "cat_utilities",
                description = title.trim(),
                frequency = frequency,
                nextRunDate = nextRunDate,
                autoPost = false,
                renewalDate = renewalDate?.takeIf { it.isNotBlank() },
                cancellationNotes = cancellationNotes?.takeIf { it.isNotBlank() },
            )
        }
    }

    fun updateSubscriptionAmount(id: String, newAmountMinor: Long) {
        viewModelScope.launch(Dispatchers.IO) {
            planning.updateRecurringAmount(id, newAmountMinor, LocalDate.now().toString())
        }
    }

    fun toggleSubscriptionActive(id: String, active: Boolean) {
        viewModelScope.launch(Dispatchers.IO) {
            planning.setRecurringTxnActive(id, active)
        }
    }

    fun setSubscriptionArchived(id: String, archived: Boolean) {
        viewModelScope.launch(Dispatchers.IO) {
            planning.setRecurringTxnArchived(id, archived)
        }
    }

    fun deleteSubscription(id: String) {
        viewModelScope.launch(Dispatchers.IO) {
            planning.deleteRecurringTxn(id)
        }
    }

    // --- Net Worth Valuations CRUD ---
    fun saveValuation(
        assetLabel: String,
        assetKind: String,
        valuationMinor: Long,
        valuationDate: String,
        accountId: String?,
        notes: String?,
    ) {
        viewModelScope.launch(Dispatchers.IO) {
            val now = clock()
            val acctCurrency = accountId?.let { id -> uiState.value.accounts.find { it.account.id == id }?.account?.currency }
            planning.upsertNetWorthValuation(
                NetWorthValuationEntity(
                    id = "nwv_" + UUID.randomUUID().toString().replace("-", "").take(16),
                    accountId = accountId?.takeIf { it.isNotBlank() },
                    assetLabel = assetLabel.trim(),
                    assetKind = assetKind,
                    valuationMinor = valuationMinor,
                    currency = acctCurrency ?: settings.currency.code,
                    valuationDate = valuationDate,
                    fxRateBps = null,
                    notes = notes?.takeIf { it.isNotBlank() },
                    createdAt = now,
                    updatedAt = now,
                )
            )
        }
    }

    fun deleteValuation(id: String) {
        viewModelScope.launch(Dispatchers.IO) {
            planning.deleteNetWorthValuation(id)
        }
    }

    // --- Bank Reconciliation ---
    fun selectReconAccount(accountId: String) {
        reconState.update { it.copy(selectedAccountId = accountId, result = null, selectedMissingIndices = emptySet()) }
    }

    fun updateReconStatementText(text: String) {
        reconState.update { it.copy(statementText = text) }
    }

    fun analyzeReconciliation() {
        val current = reconState.value
        val accountId = current.selectedAccountId ?: uiState.value.accounts.firstOrNull()?.account?.id ?: return
        val text = current.statementText
        if (text.isBlank()) {
            reconState.update { it.copy(statusMessage = "Paste CSV or TSV statement rows to reconcile.") }
            return
        }
        reconState.update { it.copy(isWorking = true, statusMessage = null) }
        viewModelScope.launch(Dispatchers.IO) {
            runCatching {
                val acctWithBal = db.accountDao().get(accountId) ?: throw IllegalStateException("Account not found")
                val cur = Currency.fromCode(acctWithBal.currency) ?: settings.currency
                val parseResult = StatementParser.parseCsv(text, minorUnit = cur.minorUnit)
                val existingTxns = db.ledgerDao().getAllIncludingDeletedForBackup().map { t ->
                    ReconLedgerTxn(
                        id = t.id,
                        accountId = t.accountId,
                        dateYmd = t.localDate,
                        amountMinor = t.amountMinor,
                        type = runCatching { TransactionType.valueOf(t.type) }.getOrDefault(TransactionType.EXPENSE),
                        merchant = t.merchant,
                        description = t.description,
                        reference = t.rrn,
                        deletedAt = t.deletedAt,
                    )
                }
                val res = BankReconciliationEngine.reconcile(
                    accountId = accountId,
                    ledgerOpeningBalanceMinor = acctWithBal.openingBalanceMinor,
                    existingTxns = existingTxns,
                    parseResult = parseResult,
                )
                val defaultSelected = res.rows.mapIndexedNotNull { idx, row ->
                    if (row.state == ReconRowState.UNMATCHED) idx else null
                }.toSet()
                val now = clock()
                val dates = parseResult.rows.map { it.date.toString() }.sorted()
                planning.upsertReconciliationSession(
                    ReconciliationSessionEntity(
                        id = "recs_" + UUID.randomUUID().toString().replace("-", "").take(14),
                        accountId = accountId,
                        currency = cur.code,
                        statementStartDate = dates.firstOrNull() ?: LocalDate.now().toString(),
                        statementEndDate = dates.lastOrNull() ?: LocalDate.now().toString(),
                        openingBalanceMinor = res.statementOpeningMinor ?: acctWithBal.openingBalanceMinor,
                        statementClosingMinor = res.statementClosingMinor ?: (res.ledgerExpectedClosingMinor ?: acctWithBal.openingBalanceMinor),
                        ledgerClosingMinor = res.ledgerExpectedClosingMinor ?: acctWithBal.openingBalanceMinor,
                        status = res.status.name,
                        matchedCount = res.matchedCount,
                        unmatchedCount = res.unmatchedCount,
                        duplicateCount = res.duplicateCount,
                        importBatchId = null,
                        notes = res.explanation,
                        createdAt = now,
                        updatedAt = now,
                    )
                )
                reconState.update {
                    it.copy(
                        isWorking = false,
                        result = res,
                        selectedMissingIndices = defaultSelected,
                        statusMessage = res.explanation,
                    )
                }
            }.onFailure { err ->
                reconState.update {
                    it.copy(isWorking = false, statusMessage = "Reconciliation error: ${err.message}")
                }
            }
        }
    }

    fun toggleMissingRow(index: Int) {
        reconState.update { s ->
            val next = s.selectedMissingIndices.toMutableSet()
            if (!next.add(index)) next.remove(index)
            s.copy(selectedMissingIndices = next)
        }
    }

    fun commitMissingReconciledRows() {
        val current = reconState.value
        val result = current.result ?: return
        val accountId = result.accountId
        if (current.selectedMissingIndices.isEmpty()) return

        reconState.update { it.copy(isWorking = true) }
        viewModelScope.launch(Dispatchers.IO) {
            var created = 0
            val acct = db.accountDao().get(accountId)
            val cur = Currency.fromCode(acct?.currency) ?: settings.currency
            val allCats = db.categoryDao().getAllForBackup()
            for (idx in current.selectedMissingIndices) {
                val r = result.rows.getOrNull(idx)?.statementRow ?: continue
                val normType = if (r.type == TransactionType.TRANSFER) TransactionType.EXPENSE else r.type
                val cls = Classifier.classify("${r.merchant.orEmpty()} ${r.description}", r.amountMinor, r.paymentRail, normType == TransactionType.INCOME)
                val matchedCat = allCats.firstOrNull { it.id == cls.categoryId }
                val fallbackCat = if (normType == TransactionType.INCOME) "cat_income_other" else "cat_other"
                val draft = TransactionDraft(
                    id = "rec_${UUID.randomUUID().toString().replace("-", "").take(16)}",
                    type = normType,
                    amountMinor = r.amountMinor,
                    currency = cur,
                    accountId = accountId,
                    categoryId = matchedCat?.id ?: fallbackCat,
                    toAccountId = null,
                )
                ledger.record(
                    draft,
                    TransactionDetails(
                        localDate = r.date.toString(),
                        localTime = "12:00:00",
                        merchant = r.merchant,
                        description = r.description,
                        source = "BANK_RECONCILIATION",
                        imported = true,
                        needWant = matchedCat?.needWant,
                        jarBucket = cls.jarBucket,
                        spendEmotionTag = cls.emotionTag.name,
                        paymentRail = r.paymentRail.name,
                        rrn = r.reference,
                        counterpartyName = r.merchant,
                        isRecurringMandate = cls.isRecurringMandate,
                    )
                )
                created++
            }
            reconState.update {
                it.copy(
                    isWorking = false,
                    selectedMissingIndices = emptySet(),
                    statusMessage = "Recorded $created missing transaction(s) safely after confirmation.",
                )
            }
        }
    }
}
