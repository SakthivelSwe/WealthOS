package app.privatemoney.ui.lifeevents

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.privatemoney.data.AccountRepository
import app.privatemoney.data.AppSettings
import app.privatemoney.data.LifeEventRepository
import app.privatemoney.data.PlanningRepository
import app.privatemoney.data.local.*
import app.privatemoney.data.toDomain
import app.privatemoney.domain.model.Currency
import app.privatemoney.domain.planning.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.util.UUID

data class EnrichedExpenseItem(
    val entity: LifeEventExpenseEntity,
    val summary: ExpenseSummary,
    val category: LifeEventCategoryEntity?,
    val vendor: LifeEventVendorEntity?,
    val payments: List<LifeEventPaymentEntity>,
)

data class EnrichedVendorItem(
    val entity: LifeEventVendorEntity,
    val summary: VendorFinancialSummary,
    val category: LifeEventCategoryEntity?,
)

data class LifeEventsUiState(
    val events: List<LifeEventEntity> = emptyList(),
    val selectedEvent: LifeEventEntity? = null,
    val dates: List<LifeEventDateEntity> = emptyList(),
    val categories: List<LifeEventCategoryEntity> = emptyList(),
    val categoryBudgets: List<LifeEventCategoryBudgetEntity> = emptyList(),
    val vendors: List<EnrichedVendorItem> = emptyList(),
    val expenses: List<EnrichedExpenseItem> = emptyList(),
    val payments: List<LifeEventPaymentEntity> = emptyList(),
    val contributions: List<LifeEventContributionEntity> = emptyList(),
    val savingsAllocations: List<LifeEventSavingsAllocationEntity> = emptyList(),
    val fundingScenarios: List<LifeEventFundingScenarioEntity> = emptyList(),
    val loanOffers: List<LifeEventLoanOfferEntity> = emptyList(),
    val loanComparison: LoanComparisonResult = LoanComparisonResult(EmiSimulatorEngine.DISCLAIMER, null, null, emptyList()),
    val dashboard: MarriageDashboardSummary? = null,
    val categoryReport: List<CategoryBudgetReportRow> = emptyList(),
    val accounts: List<AccountEntity> = emptyList(),
    val goals: List<GoalEntity> = emptyList(),
    val currency: Currency = Currency.INR,
    val errorMessage: String? = null,
    val statusMessage: String? = null,
)

private data class LeCoreBundle(
    val events: List<LifeEventEntity>,
    val dates: List<LifeEventDateEntity>,
    val categories: List<LifeEventCategoryEntity>,
    val budgets: List<LifeEventCategoryBudgetEntity>,
    val vendors: List<LifeEventVendorEntity>,
)

private data class LeTxBundle(
    val expenses: List<LifeEventExpenseEntity>,
    val payments: List<LifeEventPaymentEntity>,
    val contributions: List<LifeEventContributionEntity>,
    val savings: List<LifeEventSavingsAllocationEntity>,
    val offers: List<LifeEventLoanOfferEntity>,
)

class LifeEventsViewModel(
    private val repo: LifeEventRepository,
    private val accountsRepo: AccountRepository,
    private val planningRepo: PlanningRepository,
    private val settings: AppSettings,
    private val clock: () -> LocalDate = LocalDate::now,
) : ViewModel() {

    private val selectedEventId = MutableStateFlow<String?>(null)
    private val errorState = MutableStateFlow<String?>(null)
    private val statusState = MutableStateFlow<String?>(null)

    init {
        viewModelScope.launch {
            runCatching { repo.seedDefaultCategoriesIfEmpty() }
        }
    }

    private val coreFlow = combine(
        repo.observeEvents(),
        repo.observeDates(),
        repo.observeCategories(),
        repo.observeCategoryBudgets(),
        repo.observeVendors(),
    ) { events, dates, cats, budgets, vendors ->
        LeCoreBundle(events, dates, cats, budgets, vendors)
    }

    private val txFlow = combine(
        repo.observeExpenses(),
        repo.observePayments(),
        repo.observeContributions(),
        repo.observeSavingsAllocations(),
        repo.observeLoanOffers(),
    ) { expenses, payments, contribs, savings, offers ->
        LeTxBundle(expenses, payments, contribs, savings, offers)
    }

    private val metaFlow = combine(
        selectedEventId,
        accountsRepo.observeActive(),
        planningRepo.observeGoals(),
        planningRepo.observeDebts(),
        repo.observeFundingScenarios(),
    ) { selId, accts, goals, debts, scenarios ->
        listOf(selId, accts, goals, debts, scenarios)
    }

    @Suppress("UNCHECKED_CAST")
    val uiState: StateFlow<LifeEventsUiState> = combine(
        coreFlow,
        txFlow,
        metaFlow,
        errorState,
        statusState,
    ) { core, tx, meta, err, status ->
        val selId = meta[0] as String?
        val accts = meta[1] as List<AccountEntity>
        val goals = meta[2] as List<GoalEntity>
        val debts = meta[3] as List<DebtEntity>
        val scenarios = meta[4] as List<LifeEventFundingScenarioEntity>

        val activeEvents = core.events.filter { it.status != LifeEventStatus.ARCHIVED.name }
        val currentEvent = activeEvents.firstOrNull { it.id == selId } ?: activeEvents.firstOrNull()

        if (currentEvent == null) {
            return@combine LifeEventsUiState(
                events = activeEvents,
                categories = core.categories,
                accounts = accts,
                goals = goals,
                currency = settings.currency,
                errorMessage = err,
                statusMessage = status,
            )
        }

        val evDates = core.dates.filter { it.eventId == currentEvent.id }
        val evBudgets = core.budgets.filter { it.eventId == currentEvent.id }
        val evVendors = core.vendors.filter { it.eventId == currentEvent.id }
        val evExpenses = tx.expenses.filter { it.eventId == currentEvent.id }
        val evPayments = tx.payments.filter { it.eventId == currentEvent.id }
        val evContribs = tx.contributions.filter { it.eventId == currentEvent.id }
        val evSavings = tx.savings.filter { it.eventId == currentEvent.id }
        val evOffers = tx.offers.filter { it.eventId == currentEvent.id }
        val evScenarios = scenarios.filter { it.eventId == currentEvent.id }

        val domainExp = evExpenses.map { it.toDomain() }
        val domainPay = evPayments.map { it.toDomain() }
        val domainBudgets = evBudgets.map { EventCategoryBudgetRecord(it.categoryId, it.allocatedMinor) }

        val enrichedExpenses = evExpenses.map { exp ->
            val sum = LifeEventsEngine.computeExpenseSummary(exp.toDomain(), domainPay)
            EnrichedExpenseItem(
                entity = exp,
                summary = sum,
                category = core.categories.firstOrNull { it.id == exp.categoryId },
                vendor = evVendors.firstOrNull { it.id == exp.vendorId },
                payments = evPayments.filter { it.expenseId == exp.id },
            )
        }

        val enrichedVendors = evVendors.map { v ->
            val vs = LifeEventsEngine.computeVendorSummary(v.toDomain(), domainExp, domainPay)
            EnrichedVendorItem(
                entity = v,
                summary = vs,
                category = core.categories.firstOrNull { it.id == v.categoryId },
            )
        }

        val dashboard = LifeEventsEngine.computeMarriageDashboard(
            estimatedBudgetMinor = currentEvent.estimatedBudgetMinor,
            personalSavingsMinor = currentEvent.personalSavingsMinor,
            targetDateYmd = currentEvent.primaryDate,
            todayYmd = clock().toString(),
            categoryBudgets = domainBudgets,
            expenses = domainExp,
            payments = domainPay,
            contributions = evContribs.map { it.toDomain() },
            savingsAllocations = evSavings.map { it.toDomain() },
        )

        val categoryReport = LifeEventsEngine.buildCategoryBudgetReport(
            categoryBudgets = domainBudgets,
            expenses = domainExp,
            payments = domainPay,
        )

        val existingEmis = debts.sumOf { it.expectedMonthlyPaymentMinor }
        val loanCmp = EmiSimulatorEngine.compareLoanOffers(
            offers = evOffers.map { o ->
                LoanOfferInput(
                    id = o.id,
                    lenderLabel = o.lenderLabel,
                    principalMinor = o.principalMinor,
                    annualRateBps = o.annualRateBps,
                    tenureMonths = o.tenureMonths,
                    processingFeeMinor = o.processingFeeMinor,
                    gstOnFeeBps = o.gstOnFeeBps,
                    additionalChargesMinor = o.additionalChargesMinor,
                    repaymentMethod = runCatching { LoanRepaymentMethod.valueOf(o.repaymentMethod) }
                        .getOrDefault(LoanRepaymentMethod.REDUCING_BALANCE),
                    firstPaymentDate = o.firstPaymentDate ?: clock().toString(),
                )
            },
            budgetContext = LoanBudgetContext(
                monthlyIncomeMinor = settings.basisIncomeMinor,
                existingEmisMinor = existingEmis,
                regularMonthlyExpensesMinor = settings.fixedBaselinePaise ?: 0L,
                declaredRepaymentBudgetMinor = currentEvent.monthlySavingCapacityMinor,
            ),
        )

        val cur = Currency.fromCode(currentEvent.currency) ?: settings.currency

        LifeEventsUiState(
            events = activeEvents,
            selectedEvent = currentEvent,
            dates = evDates,
            categories = core.categories,
            categoryBudgets = evBudgets,
            vendors = enrichedVendors,
            expenses = enrichedExpenses,
            payments = evPayments,
            contributions = evContribs,
            savingsAllocations = evSavings,
            fundingScenarios = evScenarios,
            loanOffers = evOffers,
            loanComparison = loanCmp,
            dashboard = dashboard,
            categoryReport = categoryReport,
            accounts = accts,
            goals = goals,
            currency = cur,
            errorMessage = err,
            statusMessage = status,
        )
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), LifeEventsUiState(currency = settings.currency))

    fun clearMessages() {
        errorState.value = null
        statusState.value = null
    }

    fun selectEvent(eventId: String) {
        selectedEventId.value = eventId
    }

    fun savePlan(
        existing: LifeEventEntity?,
        eventType: LifeEventType,
        name: String,
        primaryDate: String?,
        engagementDate: String?,
        receptionDate: String?,
        city: String?,
        venue: String?,
        currency: String,
        estimatedBudgetMinor: Long,
        personalSavingsMinor: Long,
        monthlySavingCapacityMinor: Long,
        familyExpectationMinor: Long,
        additionalFundingMinor: Long,
        notes: String?,
    ) {
        if (name.isBlank()) {
            errorState.value = "Plan name is required."
            return
        }
        viewModelScope.launch {
            runCatching {
                val now = System.currentTimeMillis()
                val id = existing?.id ?: ("le_" + UUID.randomUUID().toString().replace("-", "").take(16))
                val entity = LifeEventEntity(
                    id = id,
                    eventType = eventType.name,
                    name = name.trim(),
                    primaryDate = primaryDate?.takeIf { it.isNotBlank() },
                    city = city?.trim()?.takeIf { it.isNotBlank() },
                    venue = venue?.trim()?.takeIf { it.isNotBlank() },
                    currency = currency,
                    estimatedBudgetMinor = maxOf(0L, estimatedBudgetMinor),
                    personalSavingsMinor = maxOf(0L, personalSavingsMinor),
                    monthlySavingCapacityMinor = maxOf(0L, monthlySavingCapacityMinor),
                    familyContributionExpectationMinor = maxOf(0L, familyExpectationMinor),
                    additionalFundingReqMinor = maxOf(0L, additionalFundingMinor),
                    notes = notes?.trim()?.takeIf { it.isNotBlank() },
                    status = existing?.status ?: LifeEventStatus.ACTIVE.name,
                    createdAt = existing?.createdAt ?: now,
                    updatedAt = now,
                )
                repo.upsertEvent(entity)

                if (!engagementDate.isNullOrBlank()) {
                    repo.upsertDate(
                        LifeEventDateEntity(
                            id = "led_${id}_engagement",
                            eventId = id,
                            label = "Engagement",
                            eventDate = engagementDate.trim(),
                            sortOrder = 1,
                            createdAt = now,
                            updatedAt = now,
                        )
                    )
                }
                if (!receptionDate.isNullOrBlank()) {
                    repo.upsertDate(
                        LifeEventDateEntity(
                            id = "led_${id}_reception",
                            eventId = id,
                            label = "Reception",
                            eventDate = receptionDate.trim(),
                            sortOrder = 3,
                            createdAt = now,
                            updatedAt = now,
                        )
                    )
                }
                selectedEventId.value = id
                statusState.value = "Saved plan \"${entity.name}\"."
            }.onFailure { errorState.value = it.message }
        }
    }

    fun archiveSelectedEvent() {
        val ev = uiState.value.selectedEvent ?: return
        viewModelScope.launch {
            repo.archiveEvent(ev.id)
            selectedEventId.value = null
            statusState.value = "Archived \"${ev.name}\"."
        }
    }

    fun saveCategoryBudget(categoryId: String, allocatedMinor: Long) {
        val ev = uiState.value.selectedEvent ?: return
        viewModelScope.launch {
            runCatching {
                repo.upsertCategoryBudget(ev.id, categoryId, maxOf(0L, allocatedMinor))
                statusState.value = "Updated category budget."
            }.onFailure { errorState.value = it.message }
        }
    }

    fun addCustomCategory(groupCode: EventCategoryGroup, name: String) {
        viewModelScope.launch {
            runCatching {
                repo.upsertCustomCategory(groupCode, name)
                statusState.value = "Added category \"$name\"."
            }.onFailure { errorState.value = it.message }
        }
    }

    fun saveVendor(
        existing: LifeEventVendorEntity?,
        name: String,
        categoryId: String?,
        contact: String?,
        location: String?,
        quotedMinor: Long,
        agreedMinor: Long,
        dueDate: String?,
        notes: String?,
        rating: Int?,
    ) {
        val ev = uiState.value.selectedEvent ?: return
        if (name.isBlank()) {
            errorState.value = "Vendor name is required."
            return
        }
        viewModelScope.launch {
            val now = System.currentTimeMillis()
            repo.upsertVendor(
                LifeEventVendorEntity(
                    id = existing?.id ?: ("lev_" + UUID.randomUUID().toString().replace("-", "").take(16)),
                    eventId = ev.id,
                    name = name.trim(),
                    categoryId = categoryId?.takeIf { it.isNotBlank() },
                    contactNumber = contact?.trim()?.takeIf { it.isNotBlank() },
                    location = location?.trim()?.takeIf { it.isNotBlank() },
                    quotedMinor = maxOf(0L, quotedMinor),
                    agreedMinor = if (agreedMinor > 0L) agreedMinor else maxOf(0L, quotedMinor),
                    dueDate = dueDate?.takeIf { it.isNotBlank() },
                    agreementNotes = notes?.trim()?.takeIf { it.isNotBlank() },
                    rating = rating?.coerceIn(1, 5),
                    createdAt = existing?.createdAt ?: now,
                    updatedAt = now,
                )
            )
            statusState.value = "Saved vendor \"$name\"."
        }
    }

    fun deleteVendor(id: String) {
        viewModelScope.launch { repo.deleteVendor(id) }
    }

    fun saveExpense(
        existing: LifeEventExpenseEntity?,
        title: String,
        categoryId: String,
        vendorId: String?,
        estimatedMinor: Long,
        agreedMinor: Long,
        status: EventExpenseStatus,
        dueDate: String?,
        invoiceNumber: String?,
        notes: String?,
    ) {
        val ev = uiState.value.selectedEvent ?: return
        if (title.isBlank()) {
            errorState.value = "Expense title is required."
            return
        }
        viewModelScope.launch {
            val now = System.currentTimeMillis()
            val effAgreed = if (agreedMinor > 0L) agreedMinor else maxOf(0L, estimatedMinor)
            repo.upsertExpense(
                LifeEventExpenseEntity(
                    id = existing?.id ?: ("lexp_" + UUID.randomUUID().toString().replace("-", "").take(16)),
                    eventId = ev.id,
                    categoryId = categoryId,
                    vendorId = vendorId?.takeIf { it.isNotBlank() },
                    title = title.trim(),
                    estimatedMinor = maxOf(0L, estimatedMinor),
                    agreedMinor = effAgreed,
                    status = status.name,
                    expenseDate = existing?.expenseDate ?: clock().toString(),
                    dueDate = dueDate?.takeIf { it.isNotBlank() },
                    invoiceNumber = invoiceNumber?.trim()?.takeIf { it.isNotBlank() },
                    notes = notes?.trim()?.takeIf { it.isNotBlank() },
                    isActual = existing?.isActual ?: false,
                    createdAt = existing?.createdAt ?: now,
                    updatedAt = now,
                )
            )
            statusState.value = "Saved expense \"$title\"."
        }
    }

    fun duplicateExpense(expense: LifeEventExpenseEntity) {
        viewModelScope.launch {
            repo.duplicateExpense(expense)
            statusState.value = "Duplicated \"${expense.title}\"."
        }
    }

    fun deleteExpense(expenseId: String) {
        viewModelScope.launch {
            repo.deleteExpense(expenseId)
            statusState.value = "Deleted expense and reconciled linked payments."
        }
    }

    fun recordPayment(
        expense: LifeEventExpenseEntity,
        kind: EventPaymentKind,
        amountMinor: Long,
        paymentDate: String,
        method: String?,
        accountId: String?,
        note: String?,
    ) {
        val ev = uiState.value.selectedEvent ?: return
        viewModelScope.launch {
            runCatching {
                repo.recordExpensePayment(
                    event = ev,
                    expense = expense,
                    kind = kind,
                    amountMinor = amountMinor,
                    paymentDate = paymentDate,
                    paymentMethod = method,
                    accountId = accountId?.takeIf { it.isNotBlank() },
                    referenceNote = note,
                )
                statusState.value = "Recorded ${kind.name.lowercase()} payment."
            }.onFailure { errorState.value = it.message ?: "Failed to record payment." }
        }
    }

    fun saveContribution(
        existing: LifeEventContributionEntity?,
        contributorName: String,
        relationship: String?,
        expectedMinor: Long,
        receivedMinor: Long,
        status: ContributionStatus,
        date: String?,
        method: String?,
        depositAccountId: String?,
        notes: String?,
    ) {
        val ev = uiState.value.selectedEvent ?: return
        if (contributorName.isBlank()) {
            errorState.value = "Contributor name is required."
            return
        }
        viewModelScope.launch {
            val now = System.currentTimeMillis()
            val effStatus = when {
                receivedMinor > 0L && expectedMinor > 0L && receivedMinor >= expectedMinor -> ContributionStatus.RECEIVED
                receivedMinor > 0L && status == ContributionStatus.EXPECTED -> ContributionStatus.PARTIAL
                else -> status
            }
            repo.upsertContribution(
                event = ev,
                contribution = LifeEventContributionEntity(
                    id = existing?.id ?: ("lec_" + UUID.randomUUID().toString().replace("-", "").take(16)),
                    eventId = ev.id,
                    contributorName = contributorName.trim(),
                    relationshipLabel = relationship?.trim()?.takeIf { it.isNotBlank() },
                    expectedMinor = maxOf(0L, expectedMinor),
                    receivedMinor = maxOf(0L, receivedMinor),
                    contributionDate = date?.takeIf { it.isNotBlank() } ?: clock().toString(),
                    method = method,
                    accountId = depositAccountId?.takeIf { it.isNotBlank() },
                    txnId = existing?.txnId,
                    status = effStatus.name,
                    notes = notes?.trim()?.takeIf { it.isNotBlank() },
                    createdAt = existing?.createdAt ?: now,
                    updatedAt = now,
                ),
                depositToAccountId = if (receivedMinor > 0L) depositAccountId?.takeIf { it.isNotBlank() } else null,
            )
            statusState.value = "Saved contribution from $contributorName."
        }
    }

    fun deleteContribution(id: String) {
        viewModelScope.launch { repo.deleteContribution(id) }
    }

    fun recordSavingsAllocation(
        month: String,
        plannedMinor: Long,
        actualSavedMinor: Long,
        fromAccountId: String?,
        toAccountId: String?,
        goalId: String?,
        notes: String?,
    ) {
        val ev = uiState.value.selectedEvent ?: return
        if (!fromAccountId.isNullOrBlank() && fromAccountId == toAccountId) {
            errorState.value = "Source and destination accounts must be different."
            return
        }
        viewModelScope.launch {
            val now = System.currentTimeMillis()
            repo.recordSavingsAllocation(
                event = ev,
                allocation = LifeEventSavingsAllocationEntity(
                    id = "les_" + UUID.randomUUID().toString().replace("-", "").take(16),
                    eventId = ev.id,
                    month = month,
                    plannedMinor = maxOf(0L, plannedMinor),
                    actualSavedMinor = maxOf(0L, actualSavedMinor),
                    fromAccountId = fromAccountId?.takeIf { it.isNotBlank() },
                    toAccountId = toAccountId?.takeIf { it.isNotBlank() },
                    goalId = goalId?.takeIf { it.isNotBlank() },
                    allocationDate = clock().toString(),
                    notes = notes?.trim()?.takeIf { it.isNotBlank() },
                    createdAt = now,
                    updatedAt = now,
                ),
            )
            statusState.value = "Saved monthly savings entry for $month."
        }
    }

    fun deleteSavingsAllocation(id: String) {
        viewModelScope.launch {
            repo.deleteSavingsAllocation(id)
            statusState.value = "Removed savings allocation."
        }
    }

    fun addLoanOffer(
        lenderLabel: String,
        principalMinor: Long,
        annualRateBps: Int,
        tenureMonths: Int,
        processingFeeMinor: Long,
        gstOnFeeBps: Int,
        additionalChargesMinor: Long,
        method: LoanRepaymentMethod,
    ) {
        val ev = uiState.value.selectedEvent ?: return
        if (principalMinor <= 0L || tenureMonths <= 0) {
            errorState.value = "Enter positive principal and tenure."
            return
        }
        viewModelScope.launch {
            val now = System.currentTimeMillis()
            repo.upsertLoanOffer(
                LifeEventLoanOfferEntity(
                    id = "lelo_" + UUID.randomUUID().toString().replace("-", "").take(16),
                    eventId = ev.id,
                    lenderLabel = lenderLabel.trim().ifBlank { "Loan Offer" },
                    principalMinor = principalMinor,
                    annualRateBps = maxOf(0, annualRateBps),
                    tenureMonths = tenureMonths,
                    processingFeeMinor = maxOf(0L, processingFeeMinor),
                    gstOnFeeBps = maxOf(0, gstOnFeeBps),
                    additionalChargesMinor = maxOf(0L, additionalChargesMinor),
                    repaymentMethod = method.name,
                    firstPaymentDate = clock().plusMonths(1).toString(),
                    createdAt = now,
                    updatedAt = now,
                )
            )
            statusState.value = "Added loan offer for comparison."
        }
    }

    fun deleteLoanOffer(id: String) {
        viewModelScope.launch { repo.deleteLoanOffer(id) }
    }
}
