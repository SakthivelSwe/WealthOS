package app.privatemoney.ui.plans

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.privatemoney.data.AccountRepository
import app.privatemoney.data.AppSettings
import app.privatemoney.data.LedgerRepository
import app.privatemoney.data.PlanningRepository
import app.privatemoney.data.local.AccountEntity
import app.privatemoney.data.local.ChitFundEntity
import app.privatemoney.data.local.DebtEntity
import app.privatemoney.data.local.GoalEntity
import app.privatemoney.data.local.RecurringTxnEntity
import app.privatemoney.domain.model.Currency
import app.privatemoney.domain.planning.BudgetSplit
import app.privatemoney.domain.planning.Lane
import app.privatemoney.domain.planning.LaneStatus
import app.privatemoney.domain.planning.PlanReport
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.LocalDate
import app.privatemoney.data.local.SalaryCycleEntity
import app.privatemoney.domain.planning.AllocationEngine
import app.privatemoney.domain.planning.AllocationResult
import app.privatemoney.domain.planning.FrameworkDefinition
import app.privatemoney.domain.planning.FrameworkType
import java.time.YearMonth

data class PlansUiState(
    val basisIncomeMinor: Long,
    val actualIncomeMinor: Long = 0L,
    val split: BudgetSplit,
    val currency: Currency,
    val isConfigured: Boolean,
    val lanes: List<LaneStatus> = emptyList(),
    val unclassifiedSpendMinor: Long = 0L,
    val goals: List<GoalEntity> = emptyList(),
    val debts: List<DebtEntity> = emptyList(),
    val chitFunds: List<ChitFundEntity> = emptyList(),
    val recurringTxns: List<RecurringTxnEntity> = emptyList(),
    val activeCycle: SalaryCycleEntity? = null,
    val allocationResult: AllocationResult? = null,
    val accounts: List<AccountEntity> = emptyList(),
)

data class PlanningData(
    val goals: List<GoalEntity>,
    val debts: List<DebtEntity>,
    val chitFunds: List<ChitFundEntity>,
    val recurringTxns: List<RecurringTxnEntity>,
    val cycles: List<SalaryCycleEntity> = emptyList(),
    val accounts: List<AccountEntity> = emptyList(),
)

class PlansViewModel(
    private val ledger: LedgerRepository,
    private val settings: AppSettings,
    private val planning: PlanningRepository,
    private val accountsRepo: AccountRepository? = null,
    private val clock: () -> LocalDate = LocalDate::now,
) : ViewModel() {

    private val forceRefresh = MutableStateFlow(0)

    private val planningDataFlow = combine(
        planning.observeGoals(),
        planning.observeDebts(),
        planning.observeChitFunds(),
        planning.observeRecurringTxns(),
        planning.observeSalaryCycles(),
    ) { goals, debts, chitFunds, recurringTxns, cycles ->
        PlanningData(goals, debts, chitFunds, recurringTxns, cycles)
    }

    private val combinedPlanningFlow = combine(
        planningDataFlow,
        accountsRepo?.observeActive() ?: kotlinx.coroutines.flow.flowOf(emptyList()),
    ) { pData, accounts -> pData.copy(accounts = accounts) }

    val uiState: StateFlow<PlansUiState> = combine(
        forceRefresh,
        ledger.observeLaneTotals(
            fromDate = YearMonth.from(clock()).atDay(1).toString(),
            toDate = YearMonth.from(clock()).plusMonths(1).atDay(1).toString(),
            currency = settings.currency.code,
        ),
        ledger.observeTotal(
            type = app.privatemoney.domain.ledger.TransactionType.INCOME,
            fromDate = YearMonth.from(clock()).atDay(1).toString(),
            toDate = YearMonth.from(clock()).plusMonths(1).atDay(1).toString(),
            currency = settings.currency.code,
        ),
        combinedPlanningFlow
    ) { _, rows, actualIncome, pData ->
        val income = settings.basisIncomeMinor
        val split = BudgetSplit(settings.needsPct, settings.wantsPct, settings.savingsPct)
        
        val spentByLane = rows.mapNotNull { row -> 
            Lane.fromName(row.needWant)?.let { it to row.total }
        }.toMap()
        val unclassifiedSpend = rows.filter { Lane.fromName(it.needWant) == null }.sumOf { it.total }

        val today = clock()
        val yearMonth = YearMonth.from(today)
        val elapsedDays = today.dayOfMonth
        val totalDays = yearMonth.lengthOfMonth()

        val lanes = if (income > 0) {
            PlanReport.build(
                basisIncomeMinor = income,
                split = split,
                spentByLane = spentByLane,
                elapsedDays = elapsedDays,
                totalDays = totalDays,
            )
        } else emptyList()

        val curCode = settings.currency.code
        val matchingGoals = pData.goals.filter { it.currency.equals(curCode, ignoreCase = true) }
        val matchingDebts = pData.debts.filter { it.currency.equals(curCode, ignoreCase = true) }
        val matchingChits = pData.chitFunds.filter { it.currency.equals(curCode, ignoreCase = true) }
        val matchingRecurring = pData.recurringTxns.filter { it.currency.equals(curCode, ignoreCase = true) }

        val latestCycle = pData.cycles.maxByOrNull { it.cycleStartDate }
        val effectiveSalary = latestCycle?.salaryPaise ?: (if (actualIncome > 0) actualIncome else income)
        val allocResult = if (effectiveSalary > 0) {
            val fwType = runCatching {
                FrameworkType.valueOf(settings.allocationFramework)
            }.getOrDefault(FrameworkType.SIX_JAR)
            val fw = FrameworkDefinition.fromType(fwType)

            runCatching {
                AllocationEngine.allocate(
                    salaryPaise = effectiveSalary,
                    framework = fw,
                    baselinePaise = settings.fixedBaselinePaise ?: (income * 55 / 100),
                    emiPaise = matchingDebts.sumOf { it.expectedMonthlyPaymentMinor },
                    creepLock = settings.lifestyleCreepLock,
                    shiftPlayToLongTerm = settings.playToLongTermShift,
                    daysInCycle = latestCycle?.daysInCycle ?: 30,
                )
            }.getOrNull()
        } else null

        PlansUiState(
            basisIncomeMinor = income,
            actualIncomeMinor = actualIncome,
            split = split,
            currency = settings.currency,
            isConfigured = income > 0,
            lanes = lanes,
            unclassifiedSpendMinor = unclassifiedSpend,
            goals = matchingGoals,
            debts = matchingDebts,
            chitFunds = matchingChits,
            recurringTxns = matchingRecurring,
            activeCycle = latestCycle,
            allocationResult = allocResult,
            accounts = pData.accounts,
        )
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), PlansUiState(0L, 0L, BudgetSplit.DEFAULT, settings.currency, false))

    fun updateConfig(incomeMinor: Long, split: BudgetSplit) {
        settings.basisIncomeMinor = incomeMinor
        settings.needsPct = split.needsPct
        settings.wantsPct = split.wantsPct
        settings.savingsPct = split.savingsPct
        forceRefresh.update { it + 1 }
    }

    fun createGoal(name: String, targetMinor: Long, currentMinor: Long, monthlyMinor: Long, currency: String, date: String) {
        viewModelScope.launch {
            planning.createGoal(name, targetMinor, currentMinor, monthlyMinor, currency, date)
        }
    }

    fun createDebt(name: String, principalMinor: Long, balanceMinor: Long, apr: String, expectedMonthlyMinor: Long, currency: String) {
        viewModelScope.launch {
            planning.createDebt(name, principalMinor, balanceMinor, apr, expectedMonthlyMinor, currency)
        }
    }

    fun createChitFund(name: String, months: Int, startMonth: String, monthlyMinor: Long, currency: String) {
        viewModelScope.launch {
            planning.createChitFund(name, months, startMonth, monthlyMinor, currency)
        }
    }

    fun createRecurringTxn(
        type: String,
        amountMinor: Long,
        currency: String,
        accountId: String,
        categoryId: String?,
        desc: String?,
        freq: String,
        nextRun: String,
        autoPost: Boolean = false,
    ) {
        viewModelScope.launch {
            planning.createRecurringTxn(type, amountMinor, currency, accountId, categoryId, desc, freq, nextRun, autoPost)
            forceRefresh.update { it + 1 }
        }
    }

    fun toggleRecurringActive(id: String, active: Boolean) {
        viewModelScope.launch {
            planning.setRecurringTxnActive(id, active)
            forceRefresh.update { it + 1 }
        }
    }

    fun skipRecurringOnce(id: String) {
        viewModelScope.launch {
            planning.skipRecurringTxnOnce(id)
            forceRefresh.update { it + 1 }
        }
    }

    fun cancelRecurring(id: String) {
        viewModelScope.launch {
            planning.deleteRecurringTxn(id)
            forceRefresh.update { it + 1 }
        }
    }

    fun contributeToGoal(id: String, amountMinor: Long) {
        viewModelScope.launch {
            planning.contributeToGoal(id, amountMinor)
            forceRefresh.update { it + 1 }
        }
    }

    fun toggleChitFundStatus(id: String, active: Boolean) {
        viewModelScope.launch {
            planning.updateChitFundStatus(id, active)
            forceRefresh.update { it + 1 }
        }
    }
}
