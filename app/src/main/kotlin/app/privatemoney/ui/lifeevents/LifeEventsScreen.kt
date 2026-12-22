package app.privatemoney.ui.lifeevents

import android.content.Intent
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Label
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.privatemoney.data.local.*
import app.privatemoney.data.toDomain
import app.privatemoney.domain.imports.CsvFormat
import app.privatemoney.domain.model.Currency
import app.privatemoney.domain.model.Money
import app.privatemoney.domain.planning.*
import app.privatemoney.ui.MoneyFormat
import app.privatemoney.ui.components.GlassCard
import app.privatemoney.ui.components.Hairline
import app.privatemoney.ui.components.LinearProgressModern
import app.privatemoney.ui.components.SectionLabel
import app.privatemoney.ui.theme.LocalFinanceColors
import app.privatemoney.ui.theme.MoneyStyles
import java.time.LocalDate
import kotlin.math.abs

private enum class LifeEventSection(val label: String) {
    DASHBOARD("Dashboard"),
    EXPENSES("Expenses"),
    VENDORS("Vendors"),
    CONTRIBUTIONS("Contributions"),
    SAVINGS("Savings"),
    LOANS("Loan Sim"),
    REPORTS("Reports"),
}

/**
 * Pure integer converter from minor units (e.g. paise) to an editable decimal string
 * respecting the currency's exact minor-unit exponent (no hardcoded / 100 or floats).
 */
internal fun minorToInputString(minor: Long, currency: Currency): String {
    if (minor == 0L) return ""
    val neg = minor < 0L
    val absVal = abs(minor)
    val scale = currency.minorUnit
    if (scale == 0) return if (neg) "-$absVal" else "$absVal"
    var factor = 1L
    repeat(scale) { factor *= 10L }
    val whole = absVal / factor
    val frac = (absVal % factor).toString().padStart(scale, '0').trimEnd('0')
    val prefix = if (neg) "-" else ""
    return if (frac.isEmpty()) "$prefix$whole" else "$prefix$whole.$frac"
}

private fun sanitizeAndFormatCsvAmount(minor: Long, currency: Currency): String {
    val neg = minor < 0L
    val absVal = abs(minor)
    val scale = currency.minorUnit
    if (scale == 0) return if (neg) "-$absVal" else "$absVal"
    var factor = 1L
    repeat(scale) { factor *= 10L }
    val whole = absVal / factor
    val frac = (absVal % factor).toString().padStart(scale, '0')
    return "${if (neg) "-" else ""}$whole.$frac"
}

@Composable
fun LifeEventsRoute(
    viewModel: LifeEventsViewModel,
    onClose: () -> Unit,
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    LifeEventsScreen(
        state = state,
        onClose = onClose,
        onClearMessages = viewModel::clearMessages,
        onSelectEvent = viewModel::selectEvent,
        onSavePlan = viewModel::savePlan,
        onArchiveSelected = viewModel::archiveSelectedEvent,
        onSaveCategoryBudget = viewModel::saveCategoryBudget,
        onAddCustomCategory = viewModel::addCustomCategory,
        onSaveVendor = viewModel::saveVendor,
        onDeleteVendor = viewModel::deleteVendor,
        onSaveExpense = viewModel::saveExpense,
        onDuplicateExpense = viewModel::duplicateExpense,
        onDeleteExpense = viewModel::deleteExpense,
        onRecordPayment = viewModel::recordPayment,
        onSaveContribution = viewModel::saveContribution,
        onDeleteContribution = viewModel::deleteContribution,
        onRecordSavings = viewModel::recordSavingsAllocation,
        onDeleteSavings = viewModel::deleteSavingsAllocation,
        onAddLoanOffer = viewModel::addLoanOffer,
        onDeleteLoanOffer = viewModel::deleteLoanOffer,
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun LifeEventsScreen(
    state: LifeEventsUiState,
    onClose: () -> Unit,
    onClearMessages: () -> Unit,
    onSelectEvent: (String) -> Unit,
    onSavePlan: (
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
    ) -> Unit,
    onArchiveSelected: () -> Unit,
    onSaveCategoryBudget: (categoryId: String, allocatedMinor: Long) -> Unit,
    onAddCustomCategory: (groupCode: EventCategoryGroup, name: String) -> Unit,
    onSaveVendor: (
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
    ) -> Unit,
    onDeleteVendor: (String) -> Unit,
    onSaveExpense: (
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
    ) -> Unit,
    onDuplicateExpense: (LifeEventExpenseEntity) -> Unit,
    onDeleteExpense: (String) -> Unit,
    onRecordPayment: (
        expense: LifeEventExpenseEntity,
        kind: EventPaymentKind,
        amountMinor: Long,
        paymentDate: String,
        method: String?,
        accountId: String?,
        note: String?,
    ) -> Unit,
    onSaveContribution: (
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
    ) -> Unit,
    onDeleteContribution: (String) -> Unit,
    onRecordSavings: (
        month: String,
        plannedMinor: Long,
        actualSavedMinor: Long,
        fromAccountId: String?,
        toAccountId: String?,
        goalId: String?,
        notes: String?,
    ) -> Unit,
    onDeleteSavings: (String) -> Unit,
    onAddLoanOffer: (
        lenderLabel: String,
        principalMinor: Long,
        annualRateBps: Int,
        tenureMonths: Int,
        processingFeeMinor: Long,
        gstOnFeeBps: Int,
        additionalChargesMinor: Long,
        method: LoanRepaymentMethod,
    ) -> Unit,
    onDeleteLoanOffer: (String) -> Unit,
) {
    val finance = LocalFinanceColors.current
    var section by remember { mutableStateOf(LifeEventSection.DASHBOARD) }
    var showPlanDialog by remember { mutableStateOf(false) }
    var editingPlan by remember { mutableStateOf<LifeEventEntity?>(null) }
    var confirmArchive by remember { mutableStateOf(false) }
    var quickOpenAddExpense by remember { mutableStateOf(false) }

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            TopAppBar(
                title = {
                    Column {
                        Text("Life Events & Marriage", fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        state.selectedEvent?.let {
                            Text(
                                it.name,
                                style = MaterialTheme.typography.bodySmall,
                                color = finance.muted,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                },
                navigationIcon = {
                    IconButton(onClick = onClose) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
                actions = {
                    if (state.selectedEvent != null) {
                        IconButton(onClick = {
                            editingPlan = state.selectedEvent
                            showPlanDialog = true
                        }) {
                            Icon(Icons.Default.Edit, contentDescription = "Edit plan")
                        }
                    }
                    IconButton(onClick = {
                        editingPlan = null
                        showPlanDialog = true
                    }) {
                        Icon(Icons.Default.Add, contentDescription = "New life event plan")
                    }
                },
            )
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
        ) {
            state.errorMessage?.let { err ->
                GlassCard(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp),
                    borderColor = MaterialTheme.colorScheme.error,
                ) {
                    Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Default.ErrorOutline, contentDescription = null, tint = MaterialTheme.colorScheme.error, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Text(err, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f))
                        TextButton(onClick = onClearMessages) { Text("Dismiss") }
                    }
                }
            }

            state.statusMessage?.let { msg ->
                GlassCard(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp),
                    borderColor = finance.positive,
                ) {
                    Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Default.CheckCircle, contentDescription = null, tint = finance.positive, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Text(msg, color = finance.positive, style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f))
                        TextButton(onClick = onClearMessages) { Text("OK") }
                    }
                }
            }

            val selectedEvent = state.selectedEvent
            val dashboard = state.dashboard

            if (selectedEvent == null || dashboard == null) {
                EmptyLifeEventsState(
                    onCreateMarriage = {
                        editingPlan = null
                        showPlanDialog = true
                    },
                )
            } else {
                if (state.events.size > 1) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .horizontalScroll(rememberScrollState())
                            .padding(horizontal = 16.dp, vertical = 4.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        state.events.forEach { ev ->
                            FilterChip(
                                selected = ev.id == selectedEvent.id,
                                onClick = { onSelectEvent(ev.id) },
                                label = { Text(ev.name, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                            )
                        }
                    }
                }

                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState())
                        .padding(horizontal = 16.dp, vertical = 6.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    LifeEventSection.entries.forEach { tab ->
                        FilterChip(
                            selected = section == tab,
                            onClick = { section = tab },
                            label = { Text(tab.label) },
                            modifier = Modifier.testTag("le_tab_${tab.name.lowercase()}"),
                        )
                    }
                }

                when (section) {
                    LifeEventSection.DASHBOARD -> MarriageDashboardContent(
                        event = selectedEvent,
                        dates = state.dates,
                        dashboard = dashboard,
                        currency = state.currency,
                        onQuickAddExpense = {
                            quickOpenAddExpense = true
                            section = LifeEventSection.EXPENSES
                        },
                        onArchiveClick = { confirmArchive = true },
                    )
                    LifeEventSection.EXPENSES -> ExpensesSectionContent(
                        state = state,
                        autoOpenAdd = quickOpenAddExpense,
                        onAutoOpenConsumed = { quickOpenAddExpense = false },
                        onSaveExpense = onSaveExpense,
                        onDuplicateExpense = onDuplicateExpense,
                        onDeleteExpense = onDeleteExpense,
                        onRecordPayment = onRecordPayment,
                        onSaveCategoryBudget = onSaveCategoryBudget,
                        onAddCustomCategory = onAddCustomCategory,
                    )
                    LifeEventSection.VENDORS -> VendorsSectionContent(
                        state = state,
                        onSaveVendor = onSaveVendor,
                        onDeleteVendor = onDeleteVendor,
                    )
                    LifeEventSection.CONTRIBUTIONS -> ContributionsSectionContent(
                        state = state,
                        onSaveContribution = onSaveContribution,
                        onDeleteContribution = onDeleteContribution,
                    )
                    LifeEventSection.SAVINGS -> SavingsSectionContent(
                        state = state,
                        onRecordSavings = onRecordSavings,
                        onDeleteSavings = onDeleteSavings,
                    )
                    LifeEventSection.LOANS -> LoanSimulatorSectionContent(
                        state = state,
                        onAddLoanOffer = onAddLoanOffer,
                        onDeleteLoanOffer = onDeleteLoanOffer,
                    )
                    LifeEventSection.REPORTS -> ReportsSectionContent(state)
                }
            }
        }
    }

    if (confirmArchive && state.selectedEvent != null) {
        AlertDialog(
            onDismissRequest = { confirmArchive = false },
            title = { Text("Archive Plan?") },
            text = { Text("Archive \"${state.selectedEvent.name}\"? Your linked ledger transactions and account balances remain intact.") },
            confirmButton = {
                Button(onClick = {
                    confirmArchive = false
                    onArchiveSelected()
                }) { Text("Archive") }
            },
            dismissButton = {
                TextButton(onClick = { confirmArchive = false }) { Text("Cancel") }
            },
        )
    }

    if (showPlanDialog) {
        val evDates = editingPlan?.let { ep -> state.dates.filter { it.eventId == ep.id } } ?: emptyList()
        val initialEng = evDates.firstOrNull { it.label.equals("Engagement", ignoreCase = true) }?.eventDate ?: ""
        val initialRec = evDates.firstOrNull { it.label.equals("Reception", ignoreCase = true) }?.eventDate ?: ""

        CreateOrEditPlanDialog(
            existing = editingPlan,
            initialEngagementDate = initialEng,
            initialReceptionDate = initialRec,
            currency = state.currency,
            onDismiss = { showPlanDialog = false },
            onSave = { type, name, date, eng, rec, city, venue, budget, savings, monthlyCap, famExp, addReq, notes ->
                onSavePlan(
                    editingPlan,
                    type,
                    name,
                    date,
                    eng,
                    rec,
                    city,
                    venue,
                    state.currency.code,
                    budget,
                    savings,
                    monthlyCap,
                    famExp,
                    addReq,
                    notes,
                )
                showPlanDialog = false
            },
        )
    }
}

@Composable
private fun EmptyLifeEventsState(onCreateMarriage: () -> Unit) {
    val finance = LocalFinanceColors.current
    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(28.dp)
            .testTag("le_empty_state"),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Icon(Icons.Default.Favorite, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(56.dp))
        Spacer(Modifier.height(14.dp))
        Text(
            "Plan Your Marriage & Major Life Events",
            style = MaterialTheme.typography.titleLarge,
            fontWeight = FontWeight.Bold,
            textAlign = TextAlign.Center,
            modifier = Modifier.semantics { heading() },
        )
        Spacer(Modifier.height(8.dp))
        Text(
            "Track budgets, vendor quotes, advances, family contributions, monthly savings targets, and loan simulations offline in your encrypted vault.",
            style = MaterialTheme.typography.bodyMedium,
            color = finance.muted,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(20.dp))
        Button(onClick = onCreateMarriage, shape = RoundedCornerShape(14.dp)) {
            Icon(Icons.Default.Add, contentDescription = null)
            Spacer(Modifier.width(8.dp))
            Text("Create Marriage / Event Plan")
        }
    }
}

@Composable
private fun MarriageDashboardContent(
    event: LifeEventEntity,
    dates: List<LifeEventDateEntity>,
    dashboard: MarriageDashboardSummary,
    currency: Currency,
    onQuickAddExpense: () -> Unit,
    onArchiveClick: () -> Unit,
) {
    val finance = LocalFinanceColors.current
    LazyColumn(
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item {
            GlassCard(modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.Top) {
                        Column(Modifier.weight(1f)) {
                            Text(
                                event.eventType.replace("_", " "),
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.primary,
                                fontWeight = FontWeight.Bold,
                            )
                            Text(
                                event.name,
                                style = MaterialTheme.typography.titleLarge,
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier.semantics { heading() },
                            )
                        }
                        Spacer(Modifier.width(8.dp))
                        val countdown = dashboard.countdown
                        Surface(shape = RoundedCornerShape(12.dp), color = finance.primaryGlow) {
                            Text(
                                text = when {
                                    countdown.daysRemaining == null -> "No date set"
                                    countdown.isPastDue -> "${abs(countdown.daysRemaining!!)}d ago"
                                    countdown.isToday -> "Today!"
                                    else -> "${countdown.daysRemaining}d left"
                                },
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                                fontWeight = FontWeight.Bold,
                                color = MaterialTheme.colorScheme.primary,
                                style = MaterialTheme.typography.labelMedium,
                            )
                        }
                    }
                    if (!event.city.isNullOrBlank() || !event.venue.isNullOrBlank()) {
                        Text(listOfNotNull(event.venue, event.city).joinToString(", "), style = MaterialTheme.typography.bodySmall, color = finance.muted)
                    }
                    LinearProgressModern(
                        progress = (dashboard.budgetUtilizationPct.coerceIn(0, 100)) / 100f,
                    )
                    Text(
                        "${dashboard.budgetUtilizationPct}% paid (${MoneyFormat.format(dashboard.totalPaidMinor, currency)} of ${MoneyFormat.format(dashboard.estimatedBudgetMinor, currency)})",
                        style = MaterialTheme.typography.bodySmall,
                        color = finance.muted,
                    )
                    Button(
                        onClick = onQuickAddExpense,
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(12.dp),
                    ) {
                        Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Quick Add Expense")
                    }
                }
            }
        }

        item { SectionLabel("FINANCIAL BREAKDOWN (NO DOUBLE COUNTING)") }

        item {
            GlassCard(modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    MetricLine("Estimated Total Budget", MoneyFormat.format(dashboard.estimatedBudgetMinor, currency))
                    MetricLine("Category Budgets Sum", MoneyFormat.format(dashboard.sumCategoryBudgetsMinor, currency))
                    MetricLine("Amount Paid (Actual Cash)", MoneyFormat.format(dashboard.totalPaidMinor, currency))
                    MetricLine("Total Committed", MoneyFormat.format(dashboard.totalCommittedMinor, currency))
                    MetricLine("Unpaid Commitments", MoneyFormat.format(dashboard.outstandingVendorPayablesMinor, currency))
                    MetricLine("Projected Final Spend", MoneyFormat.format(dashboard.projectedFinalExpenditureMinor, currency))
                    Hairline()
                    MetricLine("Available Savings", MoneyFormat.format(dashboard.availableSavingsMinor, currency))
                    MetricLine("Received Contributions", MoneyFormat.format(dashboard.receivedContributionsMinor, currency))
                    MetricLine("Confirmed Funds Total", MoneyFormat.format(dashboard.confirmedFundingTotalMinor, currency))
                    MetricLine("Expected Pending (Excluded)", MoneyFormat.format(dashboard.expectedPendingContributionsMinor, currency))
                    Hairline()
                    MetricLine("Remaining Funding Gap", MoneyFormat.format(dashboard.remainingFundingGapMinor, currency))
                    MetricLine("Required Monthly Savings", MoneyFormat.format(dashboard.requiredMonthlySavingsMinor, currency))
                }
            }
        }

        if (dates.isNotEmpty() || !event.primaryDate.isNullOrBlank()) {
            item { SectionLabel("EVENT TIMELINE") }
            item {
                GlassCard(modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        event.primaryDate?.let { MetricLine("Primary Event Date", it) }
                        dates.forEach { d -> MetricLine(d.label, d.eventDate) }
                    }
                }
            }
        }

        item {
            OutlinedButton(
                onClick = onArchiveClick,
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(12.dp),
            ) {
                Icon(Icons.Default.Archive, contentDescription = null)
                Spacer(Modifier.width(8.dp))
                Text("Archive Plan (Keeps Ledger Intact)")
            }
            Spacer(Modifier.height(48.dp))
        }
    }
}

@Composable
private fun ExpensesSectionContent(
    state: LifeEventsUiState,
    autoOpenAdd: Boolean,
    onAutoOpenConsumed: () -> Unit,
    onSaveExpense: (LifeEventExpenseEntity?, String, String, String?, Long, Long, EventExpenseStatus, String?, String?, String?) -> Unit,
    onDuplicateExpense: (LifeEventExpenseEntity) -> Unit,
    onDeleteExpense: (String) -> Unit,
    onRecordPayment: (LifeEventExpenseEntity, EventPaymentKind, Long, String, String?, String?, String?) -> Unit,
    onSaveCategoryBudget: (String, Long) -> Unit,
    onAddCustomCategory: (EventCategoryGroup, String) -> Unit,
) {
    val finance = LocalFinanceColors.current
    var search by remember { mutableStateOf("") }
    var statusFilter by remember { mutableStateOf<EventExpenseStatus?>(null) }
    var showAddEditExpense by remember { mutableStateOf(false) }
    var editingExpense by remember { mutableStateOf<LifeEventExpenseEntity?>(null) }
    var detailsTarget by remember { mutableStateOf<EnrichedExpenseItem?>(null) }
    var paymentTarget by remember { mutableStateOf<Pair<EnrichedExpenseItem, EventPaymentKind>?>(null) }
    var deleteTarget by remember { mutableStateOf<LifeEventExpenseEntity?>(null) }
    var showBudgetEditor by remember { mutableStateOf(false) }
    var showCustomCatDialog by remember { mutableStateOf(false) }

    LaunchedEffect(autoOpenAdd) {
        if (autoOpenAdd) {
            editingExpense = null
            showAddEditExpense = true
            onAutoOpenConsumed()
        }
    }

    val filtered = remember(state.expenses, search, statusFilter) {
        val q = search.trim().lowercase()
        state.expenses.filter { item ->
            if (statusFilter != null && item.summary.derivedStatus != statusFilter) return@filter false
            if (q.isNotEmpty()) {
                val hay = "${item.entity.title} ${item.category?.name ?: ""} ${item.vendor?.name ?: ""} ${item.entity.invoiceNumber ?: ""}".lowercase()
                if (!hay.contains(q)) return@filter false
            }
            true
        }
    }

    LazyColumn(
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            OutlinedTextField(
                value = search,
                onValueChange = { search = it },
                label = { Text("Search expenses, vendors, invoices") },
                leadingIcon = { Icon(Icons.Default.Search, contentDescription = null) },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
        }

        item {
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                FilterChip(selected = statusFilter == null, onClick = { statusFilter = null }, label = { Text("All") })
                EventExpenseStatus.entries.forEach { st ->
                    FilterChip(
                        selected = statusFilter == st,
                        onClick = { statusFilter = if (statusFilter == st) null else st },
                        label = { Text(st.name.replace("_", " ")) },
                    )
                }
            }
        }

        item {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(
                    onClick = { editingExpense = null; showAddEditExpense = true },
                    modifier = Modifier.weight(1f),
                    shape = RoundedCornerShape(12.dp),
                ) {
                    Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Add Expense")
                }
                OutlinedButton(
                    onClick = { showBudgetEditor = true },
                    shape = RoundedCornerShape(12.dp),
                ) {
                    Text("Budgets")
                }
                OutlinedButton(
                    onClick = { showCustomCatDialog = true },
                    shape = RoundedCornerShape(12.dp),
                ) {
                    Icon(Icons.AutoMirrored.Filled.Label, contentDescription = "Add custom category", modifier = Modifier.size(16.dp))
                }
            }
        }

        if (filtered.isEmpty()) {
            item {
                GlassCard(modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(
                            if (state.expenses.isEmpty()) "No expenses added yet" else "No expenses match your filter",
                            fontWeight = FontWeight.Bold,
                        )
                        Spacer(Modifier.height(4.dp))
                        Text(
                            if (state.expenses.isEmpty()) "Record planned estimates, vendor quotes, or advances." else "Clear your search or status filter.",
                            style = MaterialTheme.typography.bodySmall,
                            color = finance.muted,
                            textAlign = TextAlign.Center,
                        )
                    }
                }
            }
        }

        items(filtered, key = { it.entity.id }) { item ->
            GlassCard(modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.Top) {
                        Column(Modifier.weight(1f)) {
                            Text(item.entity.title, fontWeight = FontWeight.Bold, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            Text(
                                "${item.category?.name ?: item.entity.categoryId} • ${item.summary.derivedStatus.name.replace("_", " ")}",
                                style = MaterialTheme.typography.bodySmall,
                                color = finance.muted,
                            )
                            item.vendor?.let {
                                Text("Vendor: ${it.name}", style = MaterialTheme.typography.bodySmall, color = finance.muted)
                            }
                        }
                        Spacer(Modifier.width(8.dp))
                        Text(
                            MoneyFormat.format(item.summary.effectiveCommitmentMinor, state.currency),
                            style = MoneyStyles.row,
                            fontWeight = FontWeight.Bold,
                        )
                    }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("Paid: ${MoneyFormat.format(item.summary.netPaidMinor, state.currency)}", style = MaterialTheme.typography.bodySmall, color = finance.positive)
                        Text("Remaining: ${MoneyFormat.format(item.summary.remainingPayableMinor, state.currency)}", style = MaterialTheme.typography.bodySmall, color = finance.warning)
                    }
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        if (item.summary.derivedStatus != EventExpenseStatus.CANCELLED && item.summary.remainingPayableMinor > 0L) {
                            OutlinedButton(
                                onClick = {
                                    val defKind = if (item.summary.netPaidMinor == 0L) EventPaymentKind.ADVANCE else EventPaymentKind.INSTALLMENT
                                    paymentTarget = item to defKind
                                },
                                shape = RoundedCornerShape(10.dp),
                                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                            ) { Text("Pay") }
                        }
                        TextButton(onClick = { detailsTarget = item }) { Text("Details") }
                        TextButton(onClick = { editingExpense = item.entity; showAddEditExpense = true }) { Text("Edit") }
                        TextButton(onClick = { onDuplicateExpense(item.entity) }) { Text("Copy") }
                        TextButton(onClick = { deleteTarget = item.entity }) {
                            Text("Delete", color = MaterialTheme.colorScheme.error)
                        }
                    }
                }
            }
        }
        item { Spacer(Modifier.height(48.dp)) }
    }

    if (showAddEditExpense) {
        AddOrEditExpenseDialog(
            existing = editingExpense,
            currency = state.currency,
            categories = state.categories,
            vendors = state.vendors.map { it.entity },
            onDismiss = { showAddEditExpense = false },
            onSave = { title, catId, vendorId, est, agreed, status, due, inv, notes ->
                onSaveExpense(editingExpense, title, catId, vendorId, est, agreed, status, due, inv, notes)
                showAddEditExpense = false
            },
        )
    }

    detailsTarget?.let { target ->
        val freshTarget = state.expenses.firstOrNull { it.entity.id == target.entity.id } ?: target
        ExpenseDetailsDialog(
            item = freshTarget,
            currency = state.currency,
            onDismiss = { detailsTarget = null },
            onAddPayment = {
                val defKind = if (freshTarget.summary.netPaidMinor == 0L) EventPaymentKind.ADVANCE else EventPaymentKind.INSTALLMENT
                paymentTarget = freshTarget to defKind
            },
            onRecordRefund = {
                paymentTarget = freshTarget to EventPaymentKind.REFUND
            },
        )
    }

    paymentTarget?.let { (target, defaultKind) ->
        RecordPaymentDialog(
            expense = target,
            initialKind = defaultKind,
            currency = state.currency,
            accounts = state.accounts,
            onDismiss = { paymentTarget = null },
            onSave = { kind, amt, date, method, acctId, note ->
                onRecordPayment(target.entity, kind, amt, date, method, acctId, note)
                paymentTarget = null
            },
        )
    }

    deleteTarget?.let { target ->
        AlertDialog(
            onDismissRequest = { deleteTarget = null },
            title = { Text("Delete Expense?") },
            text = { Text("Delete \"${target.title}\" and reverse any linked payment records and ledger transactions?") },
            confirmButton = {
                Button(
                    colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error),
                    onClick = {
                        onDeleteExpense(target.id)
                        if (detailsTarget?.entity?.id == target.id) detailsTarget = null
                        deleteTarget = null
                    },
                ) { Text("Delete") }
            },
            dismissButton = { TextButton(onClick = { deleteTarget = null }) { Text("Cancel") } },
        )
    }

    if (showBudgetEditor) {
        CategoryBudgetEditorDialog(
            categories = state.categories,
            existingBudgets = state.categoryBudgets,
            currency = state.currency,
            onDismiss = { showBudgetEditor = false },
            onSave = onSaveCategoryBudget,
        )
    }

    if (showCustomCatDialog) {
        AddCustomCategoryDialog(
            existingCategories = state.categories,
            onDismiss = { showCustomCatDialog = false },
            onSave = { grp, name ->
                onAddCustomCategory(grp, name)
                showCustomCatDialog = false
            },
        )
    }
}

@Composable
private fun VendorsSectionContent(
    state: LifeEventsUiState,
    onSaveVendor: (LifeEventVendorEntity?, String, String?, String?, String?, Long, Long, String?, String?, Int?) -> Unit,
    onDeleteVendor: (String) -> Unit,
) {
    val finance = LocalFinanceColors.current
    var search by remember { mutableStateOf("") }
    var showAddEdit by remember { mutableStateOf(false) }
    var editing by remember { mutableStateOf<LifeEventVendorEntity?>(null) }
    var deleteTarget by remember { mutableStateOf<LifeEventVendorEntity?>(null) }

    val filtered = remember(state.vendors, search) {
        val q = search.trim().lowercase()
        if (q.isEmpty()) state.vendors
        else state.vendors.filter {
            "${it.entity.name} ${it.entity.location ?: ""} ${it.entity.contactNumber ?: ""}".lowercase().contains(q)
        }
    }

    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (state.vendors.isNotEmpty()) {
            item {
                OutlinedTextField(
                    value = search,
                    onValueChange = { search = it },
                    label = { Text("Search vendors") },
                    leadingIcon = { Icon(Icons.Default.Search, contentDescription = null) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
        item {
            Button(
                onClick = { editing = null; showAddEdit = true },
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(12.dp),
            ) {
                Icon(Icons.Default.Add, contentDescription = null)
                Spacer(Modifier.width(8.dp))
                Text("Add Vendor")
            }
        }
        if (filtered.isEmpty()) {
            item {
                GlassCard(modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(if (state.vendors.isEmpty()) "No vendors added yet" else "No matching vendors", fontWeight = FontWeight.Bold)
                        Spacer(Modifier.height(4.dp))
                        Text("Compare quoted vs agreed pricing and track remaining vendor balances.", style = MaterialTheme.typography.bodySmall, color = finance.muted, textAlign = TextAlign.Center)
                    }
                }
            }
        }
        items(filtered, key = { it.entity.id }) { v ->
            GlassCard(modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(v.entity.name, fontWeight = FontWeight.Bold)
                            Text(
                                buildString {
                                    append(v.category?.name ?: "General Vendor")
                                    v.entity.rating?.let { append(" • $it/5 ★") }
                                },
                                style = MaterialTheme.typography.bodySmall,
                                color = finance.muted,
                            )
                        }
                        Row {
                            TextButton(onClick = { editing = v.entity; showAddEdit = true }) { Text("Edit") }
                            TextButton(onClick = { deleteTarget = v.entity }) {
                                Text("Remove", color = MaterialTheme.colorScheme.error)
                            }
                        }
                    }
                    MetricLine("Quoted", MoneyFormat.format(v.summary.quotedMinor, state.currency))
                    MetricLine("Agreed", MoneyFormat.format(v.summary.effectiveAgreedMinor, state.currency))
                    if (v.summary.quotationSavingsMinor > 0L) {
                        MetricLine("Quotation Savings", MoneyFormat.format(v.summary.quotationSavingsMinor, state.currency))
                    }
                    MetricLine("Paid (Linked Expenses)", MoneyFormat.format(v.summary.totalPaidMinor, state.currency))
                    MetricLine("Remaining Outstanding", MoneyFormat.format(v.summary.remainingOutstandingMinor, state.currency))
                    v.entity.contactNumber?.let { Text("Contact: $it", style = MaterialTheme.typography.bodySmall, color = finance.muted) }
                    v.entity.location?.let { Text("Location: $it", style = MaterialTheme.typography.bodySmall, color = finance.muted) }
                    v.entity.agreementNotes?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = finance.muted) }
                }
            }
        }
        item { Spacer(Modifier.height(48.dp)) }
    }

    if (showAddEdit) {
        AddOrEditVendorDialog(
            existing = editing,
            currency = state.currency,
            categories = state.categories,
            onDismiss = { showAddEdit = false },
            onSave = { name, catId, phone, loc, quoted, agreed, due, notes, rating ->
                onSaveVendor(editing, name, catId, phone, loc, quoted, agreed, due, notes, rating)
                showAddEdit = false
            },
        )
    }

    deleteTarget?.let { target ->
        AlertDialog(
            onDismissRequest = { deleteTarget = null },
            title = { Text("Remove Vendor?") },
            text = { Text("Remove \"${target.name}\"? Linked expense records remain intact.") },
            confirmButton = {
                Button(
                    colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error),
                    onClick = { onDeleteVendor(target.id); deleteTarget = null },
                ) { Text("Remove") }
            },
            dismissButton = { TextButton(onClick = { deleteTarget = null }) { Text("Cancel") } },
        )
    }
}

@Composable
private fun ContributionsSectionContent(
    state: LifeEventsUiState,
    onSaveContribution: (LifeEventContributionEntity?, String, String?, Long, Long, ContributionStatus, String?, String?, String?, String?) -> Unit,
    onDeleteContribution: (String) -> Unit,
) {
    val finance = LocalFinanceColors.current
    var showAddEdit by remember { mutableStateOf(false) }
    var editing by remember { mutableStateOf<LifeEventContributionEntity?>(null) }
    var deleteTarget by remember { mutableStateOf<LifeEventContributionEntity?>(null) }

    val totals = remember(state.contributions) {
        val exp = state.contributions.filter { it.status != ContributionStatus.WAIVED.name }.sumOf { it.expectedMinor }
        val rec = state.contributions.sumOf { it.receivedMinor }
        Triple(exp, rec, maxOf(0L, exp - rec))
    }

    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item {
            GlassCard(modifier = Modifier.fillMaxWidth(), borderColor = finance.primaryGlow) {
                Text(
                    "Expected contributions are never counted as available cash. Only received contributions reduce your funding gap.",
                    modifier = Modifier.padding(12.dp),
                    style = MaterialTheme.typography.bodySmall,
                    color = finance.muted,
                )
            }
        }
        item {
            GlassCard(modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    MetricLine("Received (Confirmed Cash)", MoneyFormat.format(totals.second, state.currency))
                    MetricLine("Pending Expected (Excluded)", MoneyFormat.format(totals.third, state.currency))
                    MetricLine("Total Pledged (Non-Waived)", MoneyFormat.format(totals.first, state.currency))
                }
            }
        }
        item {
            Button(
                onClick = { editing = null; showAddEdit = true },
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(12.dp),
            ) {
                Icon(Icons.Default.Add, contentDescription = null)
                Spacer(Modifier.width(8.dp))
                Text("Add Family Contribution")
            }
        }
        if (state.contributions.isEmpty()) {
            item {
                GlassCard(modifier = Modifier.fillMaxWidth()) {
                    Text(
                        "No family contributions recorded yet.",
                        modifier = Modifier.padding(24.dp).fillMaxWidth(),
                        textAlign = TextAlign.Center,
                        color = finance.muted,
                    )
                }
            }
        }
        items(state.contributions, key = { it.id }) { c ->
            GlassCard(modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text("${c.contributorName} (${c.status})", fontWeight = FontWeight.Bold)
                            c.relationshipLabel?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = finance.muted) }
                        }
                        Row {
                            TextButton(onClick = { editing = c; showAddEdit = true }) { Text("Edit") }
                            TextButton(onClick = { deleteTarget = c }) {
                                Text("Delete", color = MaterialTheme.colorScheme.error)
                            }
                        }
                    }
                    MetricLine("Expected", MoneyFormat.format(c.expectedMinor, state.currency))
                    MetricLine("Received", MoneyFormat.format(c.receivedMinor, state.currency))
                    c.contributionDate?.let { Text("Date: $it • ${c.method ?: "—"}", style = MaterialTheme.typography.bodySmall, color = finance.muted) }
                }
            }
        }
        item { Spacer(Modifier.height(48.dp)) }
    }

    if (showAddEdit) {
        AddOrEditContributionDialog(
            existing = editing,
            currency = state.currency,
            accounts = state.accounts,
            onDismiss = { showAddEdit = false },
            onSave = { name, rel, exp, rec, status, method, acctId, notes ->
                onSaveContribution(editing, name, rel, exp, rec, status, editing?.contributionDate ?: LocalDate.now().toString(), method, acctId, notes)
                showAddEdit = false
            },
        )
    }

    deleteTarget?.let { target ->
        AlertDialog(
            onDismissRequest = { deleteTarget = null },
            title = { Text("Delete Contribution?") },
            text = { Text("Remove contribution from \"${target.contributorName}\"? Any linked ledger income entry will also be reversed.") },
            confirmButton = {
                Button(
                    colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error),
                    onClick = { onDeleteContribution(target.id); deleteTarget = null },
                ) { Text("Delete") }
            },
            dismissButton = { TextButton(onClick = { deleteTarget = null }) { Text("Cancel") } },
        )
    }
}

@Composable
private fun SavingsSectionContent(
    state: LifeEventsUiState,
    onRecordSavings: (String, Long, Long, String?, String?, String?, String?) -> Unit,
    onDeleteSavings: (String) -> Unit,
) {
    val finance = LocalFinanceColors.current
    val dash = state.dashboard ?: return
    var showAdd by remember { mutableStateOf(false) }
    var deleteTarget by remember { mutableStateOf<LifeEventSavingsAllocationEntity?>(null) }

    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item {
            GlassCard(modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    MetricLine("Remaining Funding Gap", MoneyFormat.format(dash.remainingFundingGapMinor, state.currency))
                    MetricLine("Remaining Months", "${dash.countdown.remainingSavingMonths}")
                    MetricLine("Required Monthly Savings", MoneyFormat.format(dash.requiredMonthlySavingsMinor, state.currency))
                }
            }
        }
        item {
            GlassCard(modifier = Modifier.fillMaxWidth()) {
                Text(
                    "Internal transfers between your own accounts are recorded as TRANSFER ledger entries and are never counted as income or expense.",
                    modifier = Modifier.padding(12.dp),
                    style = MaterialTheme.typography.bodySmall,
                    color = finance.muted,
                )
            }
        }
        item {
            Button(onClick = { showAdd = true }, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp)) {
                Icon(Icons.Default.Add, contentDescription = null)
                Spacer(Modifier.width(8.dp))
                Text("Log Savings Target / Internal Transfer")
            }
        }
        if (state.savingsAllocations.isEmpty()) {
            item {
                GlassCard(modifier = Modifier.fillMaxWidth()) {
                    Text(
                        "No monthly savings allocations logged yet.",
                        modifier = Modifier.padding(24.dp).fillMaxWidth(),
                        textAlign = TextAlign.Center,
                        color = finance.muted,
                    )
                }
            }
        }
        items(state.savingsAllocations, key = { it.id }) { s ->
            val pct = if (s.plannedMinor > 0L) ((s.actualSavedMinor * 100L) / s.plannedMinor).coerceIn(0L, 100L).toFloat() / 100f
            else if (s.actualSavedMinor > 0L) 1f else 0f
            GlassCard(modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text(s.month, fontWeight = FontWeight.Bold)
                        TextButton(onClick = { deleteTarget = s }) {
                            Text("Remove", color = MaterialTheme.colorScheme.error)
                        }
                    }
                    MetricLine("Planned", MoneyFormat.format(s.plannedMinor, state.currency))
                    MetricLine("Actual Saved", MoneyFormat.format(s.actualSavedMinor, state.currency))
                    LinearProgressModern(progress = pct)
                    Text(
                        if (!s.txnId.isNullOrBlank()) "Internal Account Transfer" else "Planner Log",
                        style = MaterialTheme.typography.bodySmall,
                        color = finance.muted,
                    )
                    s.notes?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = finance.muted) }
                }
            }
        }
        item { Spacer(Modifier.height(48.dp)) }
    }

    if (showAdd) {
        AddSavingsAllocationDialog(
            currency = state.currency,
            accounts = state.accounts,
            goals = state.goals,
            onDismiss = { showAdd = false },
            onSave = { month, planned, actual, fromId, toId, goalId, notes ->
                onRecordSavings(month, planned, actual, fromId, toId, goalId, notes)
                showAdd = false
            },
        )
    }

    deleteTarget?.let { target ->
        AlertDialog(
            onDismissRequest = { deleteTarget = null },
            title = { Text("Remove Allocation?") },
            text = { Text("Remove the monthly savings allocation for ${target.month}?") },
            confirmButton = {
                Button(
                    colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error),
                    onClick = { onDeleteSavings(target.id); deleteTarget = null },
                ) { Text("Remove") }
            },
            dismissButton = { TextButton(onClick = { deleteTarget = null }) { Text("Cancel") } },
        )
    }
}

@Composable
private fun LoanSimulatorSectionContent(
    state: LifeEventsUiState,
    onAddLoanOffer: (String, Long, Int, Int, Long, Int, Long, LoanRepaymentMethod) -> Unit,
    onDeleteLoanOffer: (String) -> Unit,
) {
    val finance = LocalFinanceColors.current
    var showAdd by remember { mutableStateOf(false) }
    var expandedId by remember { mutableStateOf<String?>(null) }
    var deleteOffer by remember { mutableStateOf<Pair<String, String>?>(null) }

    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item {
            GlassCard(modifier = Modifier.fillMaxWidth(), borderColor = finance.warning) {
                Text(
                    EmiSimulatorEngine.DISCLAIMER,
                    modifier = Modifier.padding(12.dp).testTag("le_loan_disclaimer"),
                    style = MaterialTheme.typography.bodySmall,
                    color = finance.warning,
                    fontWeight = FontWeight.SemiBold,
                )
            }
        }
        item {
            Button(onClick = { showAdd = true }, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp)) {
                Icon(Icons.Default.Add, contentDescription = null)
                Spacer(Modifier.width(8.dp))
                Text("Add Loan Offer to Compare")
            }
        }
        if (state.loanComparison.items.isEmpty()) {
            item {
                GlassCard(modifier = Modifier.fillMaxWidth()) {
                    Text(
                        "No manual loan offers added yet. Compare total borrowing cost including processing fees and GST before making any borrowing decision.",
                        modifier = Modifier.padding(20.dp),
                        style = MaterialTheme.typography.bodySmall,
                        color = finance.muted,
                        textAlign = TextAlign.Center,
                    )
                }
            }
        }
        items(state.loanComparison.items, key = { it.offer.id }) { item ->
            val o = item.offer
            val isCheapest = o.id == state.loanComparison.cheapestOfferId
            val isLowestEmi = o.id == state.loanComparison.lowestEmiOfferId
            val scheduleExpanded = expandedId == o.id

            GlassCard(
                modifier = Modifier.fillMaxWidth(),
                borderColor = if (isCheapest) finance.positive else finance.glassBorder,
            ) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(o.lenderLabel, fontWeight = FontWeight.Bold)
                            if (isCheapest || isLowestEmi) {
                                Text(
                                    listOfNotNull(
                                        if (isCheapest) "Lowest Total Outflow" else null,
                                        if (isLowestEmi) "Lowest EMI" else null,
                                    ).joinToString(" • "),
                                    style = MaterialTheme.typography.labelSmall,
                                    color = finance.positive,
                                    fontWeight = FontWeight.Bold,
                                )
                            }
                        }
                        TextButton(onClick = { deleteOffer = o.id to o.lenderLabel }) {
                            Text("Remove", color = MaterialTheme.colorScheme.error)
                        }
                    }
                    MetricLine("Principal", MoneyFormat.format(o.principalMinor, state.currency))
                    MetricLine("Monthly EMI", MoneyFormat.format(o.monthlyEmiMinor, state.currency))
                    MetricLine("Final Installment", MoneyFormat.format(o.finalPaymentMinor, state.currency))
                    MetricLine("Total Interest", MoneyFormat.format(o.totalInterestMinor, state.currency))
                    MetricLine("Upfront Fees (Fee+GST+Other)", MoneyFormat.format(o.upfrontFeesMinor, state.currency))
                    MetricLine("Total Borrowing Cost", MoneyFormat.format(o.totalBorrowingCostMinor, state.currency))
                    MetricLine("Effective Total Outflow", MoneyFormat.format(o.effectiveTotalOutflowMinor, state.currency))
                    Text(
                        if (item.fitsDeclaredBudget) "Fits monthly repayment capacity" else "Exceeds declared monthly repayment budget",
                        style = MaterialTheme.typography.bodySmall,
                        color = if (item.fitsDeclaredBudget) finance.positive else MaterialTheme.colorScheme.error,
                    )
                    Text(
                        "Post-EMI disposable: ${MoneyFormat.format(item.postEmiDisposableMinor, state.currency)} (Debt/income: ${item.totalObligationRatioPctOneDecimal})",
                        style = MaterialTheme.typography.bodySmall,
                        color = finance.muted,
                    )

                    TextButton(onClick = { expandedId = if (scheduleExpanded) null else o.id }) {
                        Icon(if (scheduleExpanded) Icons.Default.ExpandLess else Icons.Default.ExpandMore, contentDescription = null)
                        Spacer(Modifier.width(4.dp))
                        Text(if (scheduleExpanded) "Hide Schedule" else "View Amortization Schedule (${o.schedule.size})")
                    }

                    if (scheduleExpanded) {
                        Hairline()
                        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            o.schedule.take(60).forEach { row ->
                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                    Text("#${row.installmentNumber} ${row.dueDate}", style = MaterialTheme.typography.labelSmall, color = finance.muted)
                                    Text(
                                        "P:${MoneyFormat.format(row.principalMinor, state.currency)} I:${MoneyFormat.format(row.interestMinor, state.currency)}",
                                        style = MaterialTheme.typography.labelSmall,
                                    )
                                }
                            }
                            if (o.schedule.size > 60) {
                                Text("Showing first 60 of ${o.schedule.size} installments.", style = MaterialTheme.typography.labelSmall, color = finance.muted)
                            }
                        }
                    }
                }
            }
        }
        item { Spacer(Modifier.height(48.dp)) }
    }

    if (showAdd) {
        AddLoanOfferDialog(
            currency = state.currency,
            onDismiss = { showAdd = false },
            onSave = { label, principal, rateBps, tenure, procFee, gstBps, addCharges, method ->
                onAddLoanOffer(label, principal, rateBps, tenure, procFee, gstBps, addCharges, method)
                showAdd = false
            },
        )
    }

    deleteOffer?.let { (id, label) ->
        AlertDialog(
            onDismissRequest = { deleteOffer = null },
            title = { Text("Remove Loan Offer?") },
            text = { Text("Remove simulated offer \"$label\"?") },
            confirmButton = {
                Button(
                    colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error),
                    onClick = { onDeleteLoanOffer(id); deleteOffer = null },
                ) { Text("Remove") }
            },
            dismissButton = { TextButton(onClick = { deleteOffer = null }) { Text("Cancel") } },
        )
    }
}

@Composable
private fun ReportsSectionContent(state: LifeEventsUiState) {
    val context = LocalContext.current
    val finance = LocalFinanceColors.current
    var monthFilter by remember { mutableStateOf<String?>(null) }

    val availableMonths = remember(state.expenses, state.payments) {
        val set = sortedSetOf<String>()
        state.expenses.forEach { e ->
            val dt = e.entity.expenseDate ?: e.entity.dueDate
            if (!dt.isNullOrBlank() && dt.length >= 7) set.add(dt.take(7))
        }
        state.payments.forEach { p ->
            if (p.paymentDate.length >= 7) set.add(p.paymentDate.take(7))
        }
        set.toList()
    }

    val reportRows = remember(state.categoryBudgets, state.expenses, state.payments, monthFilter) {
        val exp = state.expenses
            .filter { monthFilter == null || (it.entity.expenseDate ?: it.entity.dueDate ?: "").startsWith(monthFilter!!) }
            .map { it.entity.toDomain() }
        val pay = state.payments
            .filter { monthFilter == null || it.paymentDate.startsWith(monthFilter!!) }
            .map { it.toDomain() }
        val budgets = state.categoryBudgets.map { EventCategoryBudgetRecord(it.categoryId, it.allocatedMinor) }
        LifeEventsEngine.buildCategoryBudgetReport(budgets, exp, pay)
    }

    val totalBudget = reportRows.sumOf { it.budgetedMinor }
    val totalCommitted = reportRows.sumOf { it.committedMinor }
    val totalPaid = reportRows.sumOf { it.paidMinor }
    val totalVariance = reportRows.sumOf { it.varianceMinor }

    fun shareCsv() {
        val header = listOf("Event", "Month", "Category", "Budgeted", "Committed", "Paid", "Variance", "UtilizationPct", "Overspent")
            .joinToString(",") { CsvFormat.escapeText(it) }
        val lines = reportRows.map { row ->
            val catName = state.categories.firstOrNull { it.id == row.categoryId }?.name ?: row.categoryId
            listOf(
                state.selectedEvent?.name ?: "Event",
                monthFilter ?: "ALL",
                catName,
                sanitizeAndFormatCsvAmount(row.budgetedMinor, state.currency),
                sanitizeAndFormatCsvAmount(row.committedMinor, state.currency),
                sanitizeAndFormatCsvAmount(row.paidMinor, state.currency),
                sanitizeAndFormatCsvAmount(row.varianceMinor, state.currency),
                "${row.utilizationPct}%",
                if (row.isOverspent) "YES" else "NO",
            ).joinToString(",") { CsvFormat.escapeText(it) }
        }
        val csv = (listOf(header) + lines).joinToString("\r\n")
        val intent = Intent(Intent.ACTION_SEND).apply {
            type = "text/csv"
            putExtra(Intent.EXTRA_SUBJECT, "WealthOS Event Report - ${state.selectedEvent?.name ?: "Life Event"}")
            putExtra(Intent.EXTRA_TEXT, csv)
        }
        runCatching {
            context.startActivity(Intent.createChooser(intent, "Share Budget vs Actual CSV"))
        }
    }

    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                SectionLabel("CATEGORY BUDGET VS ACTUAL")
                OutlinedButton(
                    onClick = ::shareCsv,
                    enabled = reportRows.isNotEmpty(),
                    shape = RoundedCornerShape(10.dp),
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                ) {
                    Icon(Icons.Default.Share, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("CSV")
                }
            }
        }

        if (availableMonths.isNotEmpty()) {
            item {
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    FilterChip(selected = monthFilter == null, onClick = { monthFilter = null }, label = { Text("All Months") })
                    availableMonths.forEach { m ->
                        FilterChip(selected = monthFilter == m, onClick = { monthFilter = m }, label = { Text(m) })
                    }
                }
            }
        }

        if (reportRows.isNotEmpty()) {
            item {
                GlassCard(modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("Totals (${reportRows.size} categories)", fontWeight = FontWeight.Bold)
                        MetricLine("Total Budget", MoneyFormat.format(totalBudget, state.currency))
                        MetricLine("Total Committed", MoneyFormat.format(totalCommitted, state.currency))
                        MetricLine("Total Paid", MoneyFormat.format(totalPaid, state.currency))
                        MetricLine("Total Variance", MoneyFormat.format(totalVariance, state.currency))
                    }
                }
            }
        } else {
            item {
                GlassCard(modifier = Modifier.fillMaxWidth()) {
                    Text(
                        "Allocate category budgets or add expenses to see your Budget vs Actual report.",
                        modifier = Modifier.padding(24.dp),
                        style = MaterialTheme.typography.bodySmall,
                        color = finance.muted,
                        textAlign = TextAlign.Center,
                    )
                }
            }
        }

        items(reportRows, key = { it.categoryId }) { row ->
            val catName = state.categories.firstOrNull { it.id == row.categoryId }?.name ?: row.categoryId
            GlassCard(
                modifier = Modifier.fillMaxWidth(),
                borderColor = if (row.isOverspent || row.isUnbudgetedSpend) MaterialTheme.colorScheme.error else finance.glassBorder,
            ) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(catName, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                        Text(
                            when {
                                row.isUnbudgetedSpend -> "UNBUDGETED"
                                row.isOverspent -> "OVERSPENT (${row.utilizationPct}%)"
                                else -> "${row.utilizationPct}%"
                            },
                            color = if (row.isOverspent || row.isUnbudgetedSpend) MaterialTheme.colorScheme.error else finance.positive,
                            fontWeight = FontWeight.Bold,
                            style = MaterialTheme.typography.bodySmall,
                        )
                    }
                    MetricLine("Budget", MoneyFormat.format(row.budgetedMinor, state.currency))
                    MetricLine("Committed", MoneyFormat.format(row.committedMinor, state.currency))
                    MetricLine("Paid", MoneyFormat.format(row.paidMinor, state.currency))
                    MetricLine("Variance", MoneyFormat.format(row.varianceMinor, state.currency))
                }
            }
        }
        item { Spacer(Modifier.height(48.dp)) }
    }
}

@Composable
private fun MetricLine(label: String, value: String) {
    val finance = LocalFinanceColors.current
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
        Text(label, style = MaterialTheme.typography.bodySmall, color = finance.muted, modifier = Modifier.weight(1f))
        Spacer(Modifier.width(8.dp))
        Text(value, style = MoneyStyles.row, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
private fun CreateOrEditPlanDialog(
    existing: LifeEventEntity?,
    initialEngagementDate: String,
    initialReceptionDate: String,
    currency: Currency,
    onDismiss: () -> Unit,
    onSave: (
        type: LifeEventType,
        name: String,
        primaryDate: String?,
        engagementDate: String?,
        receptionDate: String?,
        city: String?,
        venue: String?,
        budgetMinor: Long,
        personalSavingsMinor: Long,
        monthlyCapMinor: Long,
        familyExpMinor: Long,
        addFundingMinor: Long,
        notes: String?,
    ) -> Unit,
) {
    var selectedType by remember {
        mutableStateOf(runCatching { LifeEventType.valueOf(existing?.eventType ?: "MARRIAGE") }.getOrDefault(LifeEventType.MARRIAGE))
    }
    var name by remember { mutableStateOf(existing?.name ?: "Wedding Financial Plan") }
    var primaryDate by remember { mutableStateOf(existing?.primaryDate ?: "") }
    var engagementDate by remember { mutableStateOf(initialEngagementDate) }
    var receptionDate by remember { mutableStateOf(initialReceptionDate) }
    var city by remember { mutableStateOf(existing?.city ?: "") }
    var venue by remember { mutableStateOf(existing?.venue ?: "") }
    var budgetStr by remember { mutableStateOf(existing?.let { minorToInputString(it.estimatedBudgetMinor, currency) } ?: "") }
    var savingsStr by remember { mutableStateOf(existing?.let { minorToInputString(it.personalSavingsMinor, currency).ifEmpty { "0" } } ?: "0") }
    var monthlyStr by remember { mutableStateOf(existing?.let { minorToInputString(it.monthlySavingCapacityMinor, currency).ifEmpty { "0" } } ?: "0") }
    var famStr by remember { mutableStateOf(existing?.let { minorToInputString(it.familyContributionExpectationMinor, currency).ifEmpty { "0" } } ?: "0") }
    var addStr by remember { mutableStateOf(existing?.let { minorToInputString(it.additionalFundingReqMinor, currency).ifEmpty { "0" } } ?: "0") }
    var notes by remember { mutableStateOf(existing?.notes ?: "") }
    var validationError by remember { mutableStateOf<String?>(null) }

    Dialog(onDismissRequest = onDismiss) {
        Surface(shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surface) {
            Column(Modifier.padding(20.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(if (existing == null) "Create Marriage / Event Plan" else "Edit Event Plan", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                validationError?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    LifeEventType.entries.forEach { t ->
                        FilterChip(selected = selectedType == t, onClick = { selectedType = t }, label = { Text(t.name.replace("_", " ")) })
                    }
                }
                OutlinedTextField(value = name, onValueChange = { name = it; validationError = null }, label = { Text("Plan Name *") }, isError = validationError != null && name.isBlank(), modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = primaryDate, onValueChange = { primaryDate = it }, label = { Text("Wedding / Event Date (YYYY-MM-DD)") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = engagementDate, onValueChange = { engagementDate = it }, label = { Text("Engagement Date (Optional)") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = receptionDate, onValueChange = { receptionDate = it }, label = { Text("Reception Date (Optional)") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = city, onValueChange = { city = it }, label = { Text("City") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = venue, onValueChange = { venue = it }, label = { Text("Venue") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = budgetStr, onValueChange = { budgetStr = it }, label = { Text("Estimated Total Budget (${currency.code})") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = savingsStr, onValueChange = { savingsStr = it }, label = { Text("Personal Savings Available") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = monthlyStr, onValueChange = { monthlyStr = it }, label = { Text("Monthly Saving Capacity") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = famStr, onValueChange = { famStr = it }, label = { Text("Family Contribution Expectation") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = addStr, onValueChange = { addStr = it }, label = { Text("Additional Funding Req.") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = notes, onValueChange = { notes = it }, label = { Text("Notes") }, modifier = Modifier.fillMaxWidth())

                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                    TextButton(onClick = onDismiss) { Text("Cancel") }
                    Spacer(Modifier.width(8.dp))
                    Button(onClick = {
                        if (name.isBlank()) {
                            validationError = "Plan name is required."
                            return@Button
                        }
                        val b = Money.parseIndian(budgetStr.ifBlank { "0" }, currency).amountMinor
                        val s = Money.parseIndian(savingsStr.ifBlank { "0" }, currency).amountMinor
                        val m = Money.parseIndian(monthlyStr.ifBlank { "0" }, currency).amountMinor
                        val f = Money.parseIndian(famStr.ifBlank { "0" }, currency).amountMinor
                        val a = Money.parseIndian(addStr.ifBlank { "0" }, currency).amountMinor
                        if (b < 0L || s < 0L || m < 0L || f < 0L || a < 0L) {
                            validationError = "Amounts cannot be negative."
                            return@Button
                        }
                        onSave(selectedType, name, primaryDate, engagementDate, receptionDate, city, venue, b, s, m, f, a, notes)
                    }) { Text("Save Plan") }
                }
            }
        }
    }
}

@Composable
private fun AddOrEditExpenseDialog(
    existing: LifeEventExpenseEntity?,
    currency: Currency,
    categories: List<LifeEventCategoryEntity>,
    vendors: List<LifeEventVendorEntity>,
    onDismiss: () -> Unit,
    onSave: (String, String, String?, Long, Long, EventExpenseStatus, String?, String?, String?) -> Unit,
) {
    var title by remember { mutableStateOf(existing?.title ?: "") }
    var catId by remember { mutableStateOf(existing?.categoryId ?: categories.firstOrNull()?.id ?: "lec_venue_hall") }
    var vendorId by remember { mutableStateOf(existing?.vendorId) }
    var estStr by remember { mutableStateOf(existing?.let { minorToInputString(it.estimatedMinor, currency) } ?: "") }
    var agreedStr by remember { mutableStateOf(existing?.let { minorToInputString(it.agreedMinor, currency) } ?: "") }
    var status by remember {
        mutableStateOf(runCatching { EventExpenseStatus.valueOf(existing?.status ?: "PLANNED") }.getOrDefault(EventExpenseStatus.PLANNED))
    }
    var dueStr by remember { mutableStateOf(existing?.dueDate ?: "") }
    var invoiceStr by remember { mutableStateOf(existing?.invoiceNumber ?: "") }
    var notesStr by remember { mutableStateOf(existing?.notes ?: "") }
    var errorText by remember { mutableStateOf<String?>(null) }

    Dialog(onDismissRequest = onDismiss) {
        Surface(shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surface) {
            Column(Modifier.padding(20.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(if (existing == null) "Add Event Expense" else "Edit Event Expense", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                errorText?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
                OutlinedTextField(value = title, onValueChange = { title = it; errorText = null }, label = { Text("Expense Title *") }, modifier = Modifier.fillMaxWidth())

                Text("Category", style = MaterialTheme.typography.labelSmall, color = LocalFinanceColors.current.muted)
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    categories.filter { !it.archived }.forEach { c ->
                        FilterChip(selected = catId == c.id, onClick = { catId = c.id }, label = { Text(c.name) })
                    }
                }
                if (vendors.isNotEmpty()) {
                    Text("Vendor (Optional)", style = MaterialTheme.typography.labelSmall, color = LocalFinanceColors.current.muted)
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        FilterChip(selected = vendorId == null, onClick = { vendorId = null }, label = { Text("None") })
                        vendors.forEach { v ->
                            FilterChip(selected = vendorId == v.id, onClick = { vendorId = v.id }, label = { Text(v.name) })
                        }
                    }
                }
                OutlinedTextField(value = estStr, onValueChange = { estStr = it; errorText = null }, label = { Text("Estimated Amount (${currency.code})") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = agreedStr, onValueChange = { agreedStr = it; errorText = null }, label = { Text("Agreed Amount (Optional)") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())

                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf(EventExpenseStatus.PLANNED, EventExpenseStatus.QUOTED, EventExpenseStatus.CANCELLED).forEach { st ->
                        FilterChip(selected = status == st, onClick = { status = st }, label = { Text(st.name) })
                    }
                }
                OutlinedTextField(value = dueStr, onValueChange = { dueStr = it }, label = { Text("Due Date (YYYY-MM-DD)") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = invoiceStr, onValueChange = { invoiceStr = it }, label = { Text("Invoice / Ref #") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = notesStr, onValueChange = { notesStr = it }, label = { Text("Notes") }, modifier = Modifier.fillMaxWidth())
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                    TextButton(onClick = onDismiss) { Text("Cancel") }
                    Button(onClick = {
                        if (title.isBlank()) {
                            errorText = "Expense title is required."
                            return@Button
                        }
                        val est = Money.parseIndian(estStr.ifBlank { "0" }, currency).amountMinor
                        val agr = if (agreedStr.isBlank()) est else Money.parseIndian(agreedStr, currency).amountMinor
                        if (est < 0L || agr < 0L) {
                            errorText = "Amounts cannot be negative."
                            return@Button
                        }
                        if (est == 0L && agr == 0L) {
                            errorText = "Enter an estimated or agreed amount greater than 0."
                            return@Button
                        }
                        onSave(title, catId, vendorId, est, agr, status, dueStr.ifBlank { null }, invoiceStr.ifBlank { null }, notesStr.ifBlank { null })
                    }) { Text("Save") }
                }
            }
        }
    }
}

@Composable
private fun ExpenseDetailsDialog(
    item: EnrichedExpenseItem,
    currency: Currency,
    onDismiss: () -> Unit,
    onAddPayment: () -> Unit,
    onRecordRefund: () -> Unit,
) {
    val finance = LocalFinanceColors.current
    Dialog(onDismissRequest = onDismiss) {
        Surface(shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surface) {
            Column(Modifier.padding(20.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(item.entity.title, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                Text("${item.category?.name ?: item.entity.categoryId} • ${item.summary.derivedStatus.name.replace("_", " ")}", style = MaterialTheme.typography.bodySmall, color = finance.muted)
                Hairline()
                MetricLine("Agreed / Est", MoneyFormat.format(item.summary.effectiveCommitmentMinor, currency))
                MetricLine("Net Paid", MoneyFormat.format(item.summary.netPaidMinor, currency))
                MetricLine("Remaining", MoneyFormat.format(item.summary.remainingPayableMinor, currency))
                item.entity.invoiceNumber?.let { MetricLine("Invoice #", it) }
                item.entity.dueDate?.let { MetricLine("Due Date", it) }
                item.entity.notes?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = finance.muted) }

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (item.summary.derivedStatus != EventExpenseStatus.CANCELLED && item.summary.remainingPayableMinor > 0L) {
                        Button(onClick = onAddPayment, shape = RoundedCornerShape(10.dp)) { Text("Add Payment") }
                    }
                    if (item.summary.netPaidMinor > 0L) {
                        OutlinedButton(onClick = onRecordRefund, shape = RoundedCornerShape(10.dp)) { Text("Refund") }
                    }
                }

                Hairline()
                Text("Payment & Refund History", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                if (item.payments.isEmpty()) {
                    Text("No payments recorded yet.", style = MaterialTheme.typography.bodySmall, color = finance.muted)
                } else {
                    item.payments.forEach { p ->
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Column(Modifier.weight(1f)) {
                                Text("${p.paymentKind} • ${p.paymentDate}", style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.SemiBold)
                                Text(if (!p.txnId.isNullOrBlank()) "Synced to Ledger" else "Planning Log", style = MaterialTheme.typography.labelSmall, color = finance.muted)
                            }
                            Text(
                                (if (p.paymentKind == EventPaymentKind.REFUND.name) "+" else "-") + MoneyFormat.format(p.amountMinor, currency),
                                style = MoneyStyles.row,
                                color = if (p.paymentKind == EventPaymentKind.REFUND.name) finance.info else finance.positive,
                            )
                        }
                    }
                }

                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                    TextButton(onClick = onDismiss) { Text("Close") }
                }
            }
        }
    }
}

@Composable
private fun CategoryBudgetEditorDialog(
    categories: List<LifeEventCategoryEntity>,
    existingBudgets: List<LifeEventCategoryBudgetEntity>,
    currency: Currency,
    onDismiss: () -> Unit,
    onSave: (String, Long) -> Unit,
) {
    val budgetMap = remember(existingBudgets) { existingBudgets.associate { it.categoryId to it.allocatedMinor } }
    val draftValues = remember(categories, budgetMap) {
        mutableStateMapOf<String, String>().apply {
            categories.forEach { c ->
                put(c.id, minorToInputString(budgetMap[c.id] ?: 0L, currency))
            }
        }
    }

    Dialog(onDismissRequest = onDismiss) {
        Surface(shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surface) {
            Column(Modifier.padding(20.dp).heightIn(max = 520.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Category Budgets (${currency.code})", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                LazyColumn(modifier = Modifier.weight(1f, fill = false), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(categories.filter { !it.archived }, key = { it.id }) { cat ->
                        OutlinedTextField(
                            value = draftValues[cat.id] ?: "",
                            onValueChange = { draftValues[cat.id] = it },
                            label = { Text("${cat.groupCode} · ${cat.name}") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                    TextButton(onClick = onDismiss) { Text("Cancel") }
                    Button(onClick = {
                        categories.filter { !it.archived }.forEach { cat ->
                            val nextMinor = maxOf(0L, Money.parseIndian(draftValues[cat.id].orEmpty().ifBlank { "0" }, currency).amountMinor)
                            if (nextMinor != (budgetMap[cat.id] ?: 0L)) {
                                onSave(cat.id, nextMinor)
                            }
                        }
                        onDismiss()
                    }) { Text("Save Budgets") }
                }
            }
        }
    }
}

@Composable
private fun AddCustomCategoryDialog(
    existingCategories: List<LifeEventCategoryEntity>,
    onDismiss: () -> Unit,
    onSave: (EventCategoryGroup, String) -> Unit,
) {
    var group by remember { mutableStateOf(EventCategoryGroup.OTHER) }
    var name by remember { mutableStateOf("") }
    var errorText by remember { mutableStateOf<String?>(null) }

    Dialog(onDismissRequest = onDismiss) {
        Surface(shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surface) {
            Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Add Custom Category", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                errorText?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    EventCategoryGroup.entries.forEach { g ->
                        FilterChip(selected = group == g, onClick = { group = g }, label = { Text(g.name) })
                    }
                }
                OutlinedTextField(value = name, onValueChange = { name = it; errorText = null }, label = { Text("Category Name *") }, modifier = Modifier.fillMaxWidth())
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                    TextButton(onClick = onDismiss) { Text("Cancel") }
                    Button(onClick = {
                        val trimmed = name.trim()
                        if (trimmed.isEmpty()) {
                            errorText = "Enter a category name."
                            return@Button
                        }
                        val dup = existingCategories.any { it.groupCode == group.name && it.name.trim().equals(trimmed, ignoreCase = true) }
                        if (dup) {
                            errorText = "\"$trimmed\" already exists under ${group.name}."
                            return@Button
                        }
                        onSave(group, trimmed)
                    }) { Text("Save") }
                }
            }
        }
    }
}

@Composable
private fun RecordPaymentDialog(
    expense: EnrichedExpenseItem,
    initialKind: EventPaymentKind,
    currency: Currency,
    accounts: List<AccountEntity>,
    onDismiss: () -> Unit,
    onSave: (EventPaymentKind, Long, String, String?, String?, String?) -> Unit,
) {
    var kind by remember { mutableStateOf(initialKind) }
    var amtStr by remember { mutableStateOf("") }
    var dateStr by remember { mutableStateOf(LocalDate.now().toString()) }
    var acctId by remember { mutableStateOf(accounts.firstOrNull()?.id) }
    var noteStr by remember { mutableStateOf("") }
    var errorText by remember { mutableStateOf<String?>(null) }

    val maxAllowedMinor = if (kind == EventPaymentKind.REFUND) expense.summary.netPaidMinor else expense.summary.remainingPayableMinor

    Dialog(onDismissRequest = onDismiss) {
        Surface(shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surface) {
            Column(Modifier.padding(20.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Record Payment: ${expense.entity.title}", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                Text(
                    if (kind == EventPaymentKind.REFUND) "Max refundable: ${MoneyFormat.format(maxAllowedMinor, currency)}"
                    else "Remaining payable: ${MoneyFormat.format(maxAllowedMinor, currency)}",
                    style = MaterialTheme.typography.bodySmall,
                    color = LocalFinanceColors.current.muted,
                )
                errorText?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    EventPaymentKind.entries.forEach { k ->
                        FilterChip(selected = kind == k, onClick = { kind = k; errorText = null }, label = { Text(k.name) })
                    }
                }
                OutlinedTextField(
                    value = amtStr,
                    onValueChange = { amtStr = it; errorText = null },
                    label = { Text("Amount (${currency.code})") },
                    trailingIcon = {
                        TextButton(onClick = { amtStr = minorToInputString(maxAllowedMinor, currency) }) { Text("Full") }
                    },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(value = dateStr, onValueChange = { dateStr = it }, label = { Text("Date (YYYY-MM-DD)") }, modifier = Modifier.fillMaxWidth())
                if (accounts.isNotEmpty()) {
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        FilterChip(selected = acctId == null, onClick = { acctId = null }, label = { Text("Log Only") })
                        accounts.forEach { a ->
                            FilterChip(selected = acctId == a.id, onClick = { acctId = a.id }, label = { Text(a.name) })
                        }
                    }
                }
                OutlinedTextField(value = noteStr, onValueChange = { noteStr = it }, label = { Text("Reference / Note") }, modifier = Modifier.fillMaxWidth())
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                    TextButton(onClick = onDismiss) { Text("Cancel") }
                    Button(onClick = {
                        val amt = Money.parseIndian(amtStr.ifBlank { "0" }, currency).amountMinor
                        if (amt <= 0L) {
                            errorText = "Enter a positive amount."
                            return@Button
                        }
                        if (amt > maxAllowedMinor) {
                            errorText = if (kind == EventPaymentKind.REFUND) "Refund exceeds net paid amount." else "Payment exceeds remaining payable."
                            return@Button
                        }
                        onSave(kind, amt, dateStr, "UPI", acctId, noteStr.ifBlank { null })
                    }) { Text("Confirm") }
                }
            }
        }
    }
}

@Composable
private fun AddOrEditVendorDialog(
    existing: LifeEventVendorEntity?,
    currency: Currency,
    categories: List<LifeEventCategoryEntity>,
    onDismiss: () -> Unit,
    onSave: (String, String?, String?, String?, Long, Long, String?, String?, Int?) -> Unit,
) {
    var name by remember { mutableStateOf(existing?.name ?: "") }
    var catId by remember { mutableStateOf(existing?.categoryId ?: categories.firstOrNull()?.id) }
    var phone by remember { mutableStateOf(existing?.contactNumber ?: "") }
    var loc by remember { mutableStateOf(existing?.location ?: "") }
    var quotedStr by remember { mutableStateOf(existing?.let { minorToInputString(it.quotedMinor, currency) } ?: "") }
    var agreedStr by remember { mutableStateOf(existing?.let { minorToInputString(it.agreedMinor, currency) } ?: "") }
    var dueStr by remember { mutableStateOf(existing?.dueDate ?: "") }
    var notesStr by remember { mutableStateOf(existing?.agreementNotes ?: "") }
    var rating by remember { mutableStateOf(existing?.rating) }
    var errorText by remember { mutableStateOf<String?>(null) }

    Dialog(onDismissRequest = onDismiss) {
        Surface(shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surface) {
            Column(Modifier.padding(20.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(if (existing == null) "Add Vendor" else "Edit Vendor", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                errorText?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
                OutlinedTextField(value = name, onValueChange = { name = it; errorText = null }, label = { Text("Vendor Name *") }, modifier = Modifier.fillMaxWidth())
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    categories.filter { !it.archived }.forEach { c ->
                        FilterChip(selected = catId == c.id, onClick = { catId = c.id }, label = { Text(c.name) })
                    }
                }
                OutlinedTextField(value = phone, onValueChange = { phone = it }, label = { Text("Contact Number") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = loc, onValueChange = { loc = it }, label = { Text("Location") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = quotedStr, onValueChange = { quotedStr = it }, label = { Text("Quoted Amount (${currency.code})") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = agreedStr, onValueChange = { agreedStr = it }, label = { Text("Agreed Amount (${currency.code})") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = dueStr, onValueChange = { dueStr = it }, label = { Text("Due Date (YYYY-MM-DD)") }, modifier = Modifier.fillMaxWidth())
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    FilterChip(selected = rating == null, onClick = { rating = null }, label = { Text("No Rating") })
                    (1..5).forEach { r ->
                        FilterChip(selected = rating == r, onClick = { rating = r }, label = { Text("$r ★") })
                    }
                }
                OutlinedTextField(value = notesStr, onValueChange = { notesStr = it }, label = { Text("Agreement Notes") }, modifier = Modifier.fillMaxWidth())
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                    TextButton(onClick = onDismiss) { Text("Cancel") }
                    Button(onClick = {
                        if (name.isBlank()) {
                            errorText = "Vendor name is required."
                            return@Button
                        }
                        val q = Money.parseIndian(quotedStr.ifBlank { "0" }, currency).amountMinor
                        val a = if (agreedStr.isBlank()) q else Money.parseIndian(agreedStr, currency).amountMinor
                        if (q < 0L || a < 0L) {
                            errorText = "Amounts cannot be negative."
                            return@Button
                        }
                        onSave(name, catId, phone, loc, q, a, dueStr.ifBlank { null }, notesStr.ifBlank { null }, rating)
                    }) { Text("Save Vendor") }
                }
            }
        }
    }
}

@Composable
private fun AddOrEditContributionDialog(
    existing: LifeEventContributionEntity?,
    currency: Currency,
    accounts: List<AccountEntity>,
    onDismiss: () -> Unit,
    onSave: (String, String?, Long, Long, ContributionStatus, String?, String?, String?) -> Unit,
) {
    var name by remember { mutableStateOf(existing?.contributorName ?: "") }
    var rel by remember { mutableStateOf(existing?.relationshipLabel ?: "") }
    var expStr by remember { mutableStateOf(existing?.let { minorToInputString(it.expectedMinor, currency) } ?: "") }
    var recStr by remember { mutableStateOf(existing?.let { minorToInputString(it.receivedMinor, currency).ifEmpty { "0" } } ?: "0") }
    var status by remember {
        mutableStateOf(runCatching { ContributionStatus.valueOf(existing?.status ?: "EXPECTED") }.getOrDefault(ContributionStatus.EXPECTED))
    }
    var method by remember { mutableStateOf(existing?.method ?: "BANK_TRANSFER") }
    var acctId by remember { mutableStateOf(existing?.accountId) }
    var notesStr by remember { mutableStateOf(existing?.notes ?: "") }
    var errorText by remember { mutableStateOf<String?>(null) }

    Dialog(onDismissRequest = onDismiss) {
        Surface(shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surface) {
            Column(Modifier.padding(20.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(if (existing == null) "Add Contribution" else "Edit Contribution", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                errorText?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
                OutlinedTextField(value = name, onValueChange = { name = it; errorText = null }, label = { Text("Contributor Name *") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = rel, onValueChange = { rel = it }, label = { Text("Label / Relation (Optional)") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = expStr, onValueChange = { expStr = it }, label = { Text("Expected Amount (${currency.code})") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = recStr, onValueChange = { recStr = it }, label = { Text("Received Amount (${currency.code})") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    ContributionStatus.entries.forEach { s ->
                        FilterChip(selected = status == s, onClick = { status = s }, label = { Text(s.name) })
                    }
                }
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf("BANK_TRANSFER", "UPI", "CASH", "CHEQUE").forEach { m ->
                        FilterChip(selected = method == m, onClick = { method = m }, label = { Text(m.replace("_", " ")) })
                    }
                }
                if (accounts.isNotEmpty()) {
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        FilterChip(selected = acctId == null, onClick = { acctId = null }, label = { Text("Planner Only") })
                        accounts.forEach { a ->
                            FilterChip(selected = acctId == a.id, onClick = { acctId = a.id }, label = { Text(a.name) })
                        }
                    }
                }
                OutlinedTextField(value = notesStr, onValueChange = { notesStr = it }, label = { Text("Notes") }, modifier = Modifier.fillMaxWidth())
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                    TextButton(onClick = onDismiss) { Text("Cancel") }
                    Button(onClick = {
                        if (name.isBlank()) {
                            errorText = "Contributor name is required."
                            return@Button
                        }
                        val e = Money.parseIndian(expStr.ifBlank { "0" }, currency).amountMinor
                        val r = Money.parseIndian(recStr.ifBlank { "0" }, currency).amountMinor
                        if (e < 0L || r < 0L) {
                            errorText = "Amounts cannot be negative."
                            return@Button
                        }
                        if (e == 0L && r == 0L) {
                            errorText = "Enter an expected or received amount."
                            return@Button
                        }
                        onSave(name, rel.ifBlank { null }, e, r, status, method, acctId, notesStr.ifBlank { null })
                    }) { Text("Save") }
                }
            }
        }
    }
}

@Composable
private fun AddSavingsAllocationDialog(
    currency: Currency,
    accounts: List<AccountEntity>,
    goals: List<GoalEntity>,
    onDismiss: () -> Unit,
    onSave: (String, Long, Long, String?, String?, String?, String?) -> Unit,
) {
    var month by remember { mutableStateOf(LocalDate.now().toString().take(7)) }
    var plannedStr by remember { mutableStateOf("") }
    var actualStr by remember { mutableStateOf("") }
    var fromId by remember { mutableStateOf<String?>(null) }
    var toId by remember { mutableStateOf<String?>(null) }
    var goalId by remember { mutableStateOf<String?>(null) }
    var notesStr by remember { mutableStateOf("") }
    var errorText by remember { mutableStateOf<String?>(null) }

    Dialog(onDismissRequest = onDismiss) {
        Surface(shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surface) {
            Column(Modifier.padding(20.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Log Monthly Savings", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                errorText?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
                OutlinedTextField(value = month, onValueChange = { month = it }, label = { Text("Month (YYYY-MM)") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = plannedStr, onValueChange = { plannedStr = it; errorText = null }, label = { Text("Planned Target (${currency.code})") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = actualStr, onValueChange = { actualStr = it; errorText = null }, label = { Text("Actual Saved / Transferred") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())
                if (accounts.isNotEmpty()) {
                    Text("From Account (Optional)", style = MaterialTheme.typography.labelSmall, color = LocalFinanceColors.current.muted)
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        FilterChip(selected = fromId == null, onClick = { fromId = null }, label = { Text("None") })
                        accounts.forEach { a ->
                            FilterChip(selected = fromId == a.id, onClick = { fromId = a.id; errorText = null }, label = { Text(a.name) })
                        }
                    }
                    Text("To Dedicated Savings Account", style = MaterialTheme.typography.labelSmall, color = LocalFinanceColors.current.muted)
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        FilterChip(selected = toId == null, onClick = { toId = null }, label = { Text("None") })
                        accounts.forEach { a ->
                            FilterChip(selected = toId == a.id, onClick = { toId = a.id; errorText = null }, label = { Text(a.name) })
                        }
                    }
                }
                if (goals.isNotEmpty()) {
                    Text("Link to Goal (Optional)", style = MaterialTheme.typography.labelSmall, color = LocalFinanceColors.current.muted)
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        FilterChip(selected = goalId == null, onClick = { goalId = null }, label = { Text("None") })
                        goals.forEach { g ->
                            FilterChip(selected = goalId == g.id, onClick = { goalId = g.id }, label = { Text(g.name) })
                        }
                    }
                }
                OutlinedTextField(value = notesStr, onValueChange = { notesStr = it }, label = { Text("Notes") }, modifier = Modifier.fillMaxWidth())
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                    TextButton(onClick = onDismiss) { Text("Cancel") }
                    Button(onClick = {
                        val p = Money.parseIndian(plannedStr.ifBlank { "0" }, currency).amountMinor
                        val a = Money.parseIndian(actualStr.ifBlank { "0" }, currency).amountMinor
                        if (p < 0L || a < 0L) {
                            errorText = "Amounts cannot be negative."
                            return@Button
                        }
                        if (p == 0L && a == 0L) {
                            errorText = "Enter a planned target or actual saved amount."
                            return@Button
                        }
                        if (!fromId.isNullOrBlank() && fromId == toId) {
                            errorText = "Source and destination accounts must be different."
                            return@Button
                        }
                        onSave(month, p, a, fromId, toId, goalId, notesStr.ifBlank { null })
                    }) { Text("Save") }
                }
            }
        }
    }
}

@Composable
private fun AddLoanOfferDialog(
    currency: Currency,
    onDismiss: () -> Unit,
    onSave: (String, Long, Int, Int, Long, Int, Long, LoanRepaymentMethod) -> Unit,
) {
    var label by remember { mutableStateOf("") }
    var principalStr by remember { mutableStateOf("200000") }
    var rateStr by remember { mutableStateOf("11") }
    var tenureStr by remember { mutableStateOf("24") }
    var feeStr by remember { mutableStateOf("2000") }
    var gstStr by remember { mutableStateOf("18") }
    var otherStr by remember { mutableStateOf("0") }
    var method by remember { mutableStateOf(LoanRepaymentMethod.REDUCING_BALANCE) }
    var errorText by remember { mutableStateOf<String?>(null) }

    Dialog(onDismissRequest = onDismiss) {
        Surface(shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surface) {
            Column(Modifier.padding(20.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Add Loan Offer", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                errorText?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
                OutlinedTextField(value = label, onValueChange = { label = it }, label = { Text("Offer Label") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = principalStr, onValueChange = { principalStr = it; errorText = null }, label = { Text("Principal (${currency.code})") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(selected = method == LoanRepaymentMethod.REDUCING_BALANCE, onClick = { method = LoanRepaymentMethod.REDUCING_BALANCE }, label = { Text("Reducing Balance") })
                    FilterChip(selected = method == LoanRepaymentMethod.ZERO_INTEREST, onClick = { method = LoanRepaymentMethod.ZERO_INTEREST }, label = { Text("0% Interest") })
                }
                OutlinedTextField(value = rateStr, onValueChange = { rateStr = it }, label = { Text("Annual Interest %") }, enabled = method != LoanRepaymentMethod.ZERO_INTEREST, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = tenureStr, onValueChange = { tenureStr = it; errorText = null }, label = { Text("Tenure (Months)") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = feeStr, onValueChange = { feeStr = it }, label = { Text("Processing Fee") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = gstStr, onValueChange = { gstStr = it }, label = { Text("GST on Fee (%)") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = otherStr, onValueChange = { otherStr = it }, label = { Text("Additional Charges") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())

                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                    TextButton(onClick = onDismiss) { Text("Cancel") }
                    Button(onClick = {
                        val principal = Money.parseIndian(principalStr.ifBlank { "0" }, currency).amountMinor
                        val tenure = tenureStr.toIntOrNull() ?: 0
                        val rateBps = if (method == LoanRepaymentMethod.ZERO_INTEREST) 0 else Money.parsePercentBps(rateStr)
                        val fee = Money.parseIndian(feeStr.ifBlank { "0" }, currency).amountMinor
                        val gstBps = Money.parsePercentBps(gstStr.ifBlank { "0" })
                        val other = Money.parseIndian(otherStr.ifBlank { "0" }, currency).amountMinor
                        if (principal <= 0L) {
                            errorText = "Principal must be greater than zero."
                            return@Button
                        }
                        if (tenure !in 1..360) {
                            errorText = "Tenure must be between 1 and 360 months."
                            return@Button
                        }
                        if (rateBps < 0 || fee < 0L || gstBps < 0 || other < 0L) {
                            errorText = "Rates, fees, GST, and charges cannot be negative."
                            return@Button
                        }
                        onSave(label, principal, rateBps, tenure, fee, gstBps, other, method)
                    }) { Text("Simulate") }
                }
            }
        }
    }
}
