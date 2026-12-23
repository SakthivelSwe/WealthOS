package app.privatemoney.ui.v21

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Archive
import androidx.compose.material.icons.filled.DeleteOutline
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.privatemoney.domain.imports.ReconRowState
import app.privatemoney.domain.model.Currency
import app.privatemoney.domain.model.Money
import app.privatemoney.domain.planning.ForecastScenario
import app.privatemoney.ui.MoneyFormat
import app.privatemoney.ui.components.*
import app.privatemoney.ui.theme.LocalFinanceColors
import java.time.LocalDate

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun CashFlowRoute(viewModel: V21ViewModel, onClose: () -> Unit) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val finance = LocalFinanceColors.current
    val cf = state.cashFlowResult
    val ctrl = state.cashFlowControls

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Column {
                        Text("Cash-Flow Forecast", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                        Text("Deterministic projection (${state.currency.code})", style = MaterialTheme.typography.bodySmall, color = finance.muted)
                    }
                },
                navigationIcon = {
                    IconButton(onClick = onClose) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
            )
        },
    ) { padding ->
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(padding),
            contentPadding = PaddingValues(20.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            item {
                SectionLabel("SCENARIO & HORIZON")
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    ForecastScenario.entries.forEach { sc ->
                        FilterChip(
                            selected = ctrl.scenario == sc,
                            onClick = { viewModel.updateCashFlowControls { it.copy(scenario = sc) } },
                            label = { Text(sc.name.lowercase().replaceFirstChar { it.uppercase() }) },
                        )
                    }
                    listOf(30, 90, 180, 365).forEach { days ->
                        FilterChip(
                            selected = ctrl.horizonDays == days,
                            onClick = { viewModel.updateCashFlowControls { it.copy(horizonDays = days) } },
                            label = { Text("${days}d") },
                        )
                    }
                }
            }

            item {
                GlassCard(modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text("Exclude uncertain forecasts", style = MaterialTheme.typography.bodyMedium)
                            Switch(
                                checked = ctrl.excludeUncertain,
                                onCheckedChange = { v -> viewModel.updateCashFlowControls { it.copy(excludeUncertain = v) } },
                            )
                        }
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text("Exclude planned-only event estimates", style = MaterialTheme.typography.bodyMedium)
                            Switch(
                                checked = ctrl.excludePlannedEvents,
                                onCheckedChange = { v -> viewModel.updateCashFlowControls { it.copy(excludePlannedEvents = v) } },
                            )
                        }
                    }
                }
            }

            if (cf != null) {
                item {
                    GlassCard(modifier = Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Column(Modifier.weight(1f)) {
                                    Text("Opening Cash", style = MaterialTheme.typography.labelSmall, color = finance.muted)
                                    MoneyText(cf.openingBalanceMinor, state.currency, tint = MoneyTint.PRIMARY)
                                }
                                Column(Modifier.weight(1f), horizontalAlignment = Alignment.End) {
                                    Text("Projected Closing", style = MaterialTheme.typography.labelSmall, color = finance.muted)
                                    MoneyText(
                                        cf.closingBalanceMinor,
                                        state.currency,
                                        tint = if (cf.closingBalanceMinor >= 0) MoneyTint.POSITIVE else MoneyTint.NEGATIVE,
                                    )
                                }
                            }
                            Hairline()
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Column {
                                    Text("Expected Inflow", style = MaterialTheme.typography.labelSmall, color = finance.muted)
                                    MoneyText(cf.totalExpectedIncomeMinor, state.currency, tint = MoneyTint.POSITIVE, showPlus = true)
                                }
                                Column(horizontalAlignment = Alignment.End) {
                                    Text("Expected Outflow", style = MaterialTheme.typography.labelSmall, color = finance.muted)
                                    MoneyText(-cf.totalExpectedExpenseMinor, state.currency, tint = MoneyTint.NEGATIVE)
                                }
                            }
                            if (cf.hasNegativeRisk) {
                                Text(
                                    "Low/negative balance projected on ${cf.firstNegativeDateYmd} (${MoneyFormat.format(cf.lowestBalanceMinor, state.currency)}).",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.error,
                                    fontWeight = FontWeight.SemiBold,
                                )
                            }
                            Text(cf.disclaimer, style = MaterialTheme.typography.bodySmall, color = finance.muted)
                        }
                    }
                }

                item {
                    SectionLabel("UPCOMING OBLIGATIONS (${cf.items.size})")
                }

                if (cf.items.isEmpty()) {
                    item {
                        GlassCard(Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(16.dp)) {
                                Text("No scheduled cash movements in this ${cf.horizonDays}-day window.", color = finance.muted)
                            }
                        }
                    }
                } else {
                    items(cf.items.size) { idx ->
                        val item = cf.items[idx]
                        GlassCard(Modifier.fillMaxWidth()) {
                            Row(Modifier.fillMaxWidth().padding(14.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Column(Modifier.weight(1f).padding(end = 10.dp)) {
                                    Text(item.title, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text("${item.dateYmd} · ${item.kind.name}", style = MaterialTheme.typography.bodySmall, color = finance.muted)
                                }
                                MoneyText(
                                    if (item.isCredit) item.amountMinor else -item.amountMinor,
                                    state.currency,
                                    tint = if (item.isCredit) MoneyTint.POSITIVE else MoneyTint.NEGATIVE,
                                    showPlus = item.isCredit,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ReconciliationRoute(viewModel: V21ViewModel, onClose: () -> Unit) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val rUi = state.reconUi
    val finance = LocalFinanceColors.current

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Column {
                        Text("Bank Reconciliation", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                        Text("Match statement CSV rows against ledger", style = MaterialTheme.typography.bodySmall, color = finance.muted)
                    }
                },
                navigationIcon = {
                    IconButton(onClick = onClose) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
            )
        },
    ) { padding ->
        Column(
            modifier = Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState()).padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            SectionLabel("SELECT ACCOUNT")
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                state.accounts.take(4).forEach { awb ->
                    FilterChip(
                        selected = rUi.selectedAccountId == awb.account.id,
                        onClick = { viewModel.selectReconAccount(awb.account.id) },
                        label = { Text(awb.account.name, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                    )
                }
            }

            OutlinedTextField(
                value = rUi.statementText,
                onValueChange = viewModel::updateReconStatementText,
                label = { Text("Paste CSV / TSV Bank Statement") },
                placeholder = { Text("Date,Description,Debit,Credit,Balance,Reference") },
                minLines = 5,
                maxLines = 8,
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(14.dp),
            )

            Button(
                onClick = viewModel::analyzeReconciliation,
                enabled = !rUi.isWorking,
                modifier = Modifier.fillMaxWidth().height(48.dp),
                shape = RoundedCornerShape(12.dp),
            ) {
                Text(if (rUi.isWorking) "Analyzing..." else "Reconcile Against Ledger", fontWeight = FontWeight.Bold)
            }

            rUi.statusMessage?.let { msg ->
                GlassCard(Modifier.fillMaxWidth()) {
                    Text(msg, modifier = Modifier.padding(14.dp), style = MaterialTheme.typography.bodySmall)
                }
            }

            rUi.result?.let { res ->
                GlassCard(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("Status: ${res.status.name.replace('_', ' ')}", fontWeight = FontWeight.Bold)
                        Text("Matched: ${res.matchedCount} · Suggested: ${res.suggestedCount} · Duplicates: ${res.duplicateCount} · Unmatched: ${res.unmatchedCount}", style = MaterialTheme.typography.bodySmall, color = finance.muted)
                        res.closingDifferenceMinor?.let { diff ->
                            Text("Closing Variance: ${MoneyFormat.format(diff, state.currency)}", style = MaterialTheme.typography.bodySmall, color = if (diff == 0L) finance.positive else finance.warning)
                        }
                    }
                }

                res.rows.forEachIndexed { idx, row ->
                    val isMissing = row.state == ReconRowState.UNMATCHED
                    GlassCard(Modifier.fillMaxWidth()) {
                        Row(Modifier.fillMaxWidth().padding(12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                            if (isMissing) {
                                Checkbox(
                                    checked = idx in rUi.selectedMissingIndices,
                                    onCheckedChange = { viewModel.toggleMissingRow(idx) },
                                )
                            }
                            Column(Modifier.weight(1f).padding(horizontal = 8.dp)) {
                                Text(row.statementRow.description, maxLines = 1, overflow = TextOverflow.Ellipsis, fontWeight = FontWeight.SemiBold)
                                Text("${row.statementRow.date} · ${row.state.name} (${row.matchReason})", style = MaterialTheme.typography.bodySmall, color = finance.muted)
                            }
                            MoneyText(row.statementRow.amountMinor, state.currency)
                        }
                    }
                }

                if (rUi.selectedMissingIndices.isNotEmpty()) {
                    Button(
                        onClick = viewModel::commitMissingReconciledRows,
                        modifier = Modifier.fillMaxWidth().height(48.dp),
                        shape = RoundedCornerShape(12.dp),
                    ) {
                        Text("Confirm & Create ${rUi.selectedMissingIndices.size} Missing Transaction(s)", fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SubscriptionsRoute(viewModel: V21ViewModel, onClose: () -> Unit) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val finance = LocalFinanceColors.current
    val ov = state.subscriptionsOverview
    var showAdd by remember { mutableStateOf(false) }

    var title by remember { mutableStateOf("") }
    var amountStr by remember { mutableStateOf("") }
    var freq by remember { mutableStateOf("MONTHLY") }
    var nextDate by remember { mutableStateOf(LocalDate.now().plusDays(7).toString()) }
    var renewalDate by remember { mutableStateOf("") }
    var notes by remember { mutableStateOf("") }
    var formError by remember { mutableStateOf<String?>(null) }

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Column {
                        Text("Bills & Subscriptions", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                        Text("Normalized monthly & annual cost (${state.currency.code})", style = MaterialTheme.typography.bodySmall, color = finance.muted)
                    }
                },
                navigationIcon = {
                    IconButton(onClick = onClose) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
                actions = {
                    IconButton(onClick = { showAdd = !showAdd }) {
                        Icon(Icons.Default.Add, contentDescription = "Add Subscription")
                    }
                },
            )
        },
    ) { padding ->
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(padding),
            contentPadding = PaddingValues(20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (ov != null) {
                item {
                    GlassCard(Modifier.fillMaxWidth()) {
                        Row(Modifier.fillMaxWidth().padding(16.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                            Column {
                                Text("Monthly Equivalent", style = MaterialTheme.typography.labelSmall, color = finance.muted)
                                MoneyText(ov.totalMonthlyNormalizedExpenseMinor, state.currency, tint = MoneyTint.PRIMARY)
                            }
                            Column(horizontalAlignment = Alignment.End) {
                                Text("Annualized Cost", style = MaterialTheme.typography.labelSmall, color = finance.muted)
                                MoneyText(ov.totalAnnualNormalizedExpenseMinor, state.currency, tint = MoneyTint.NEGATIVE)
                            }
                        }
                    }
                }
            }

            if (showAdd) {
                item {
                    GlassCard(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Text("Add Recurring Bill / Subscription", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                            OutlinedTextField(value = title, onValueChange = { title = it; formError = null }, label = { Text("Name *") }, modifier = Modifier.fillMaxWidth())
                            OutlinedTextField(
                                value = amountStr,
                                onValueChange = { amountStr = it; formError = null },
                                label = { Text("Amount (${state.currency.code}) *") },
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                                modifier = Modifier.fillMaxWidth(),
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                listOf("MONTHLY", "QUARTERLY", "YEARLY", "WEEKLY").forEach { f ->
                                    FilterChip(selected = freq == f, onClick = { freq = f }, label = { Text(f) })
                                }
                            }
                            OutlinedTextField(value = nextDate, onValueChange = { nextDate = it }, label = { Text("Next Due Date (YYYY-MM-DD)") }, modifier = Modifier.fillMaxWidth())
                            OutlinedTextField(value = renewalDate, onValueChange = { renewalDate = it }, label = { Text("Renewal Date (Optional YYYY-MM-DD)") }, modifier = Modifier.fillMaxWidth())
                            OutlinedTextField(value = notes, onValueChange = { notes = it }, label = { Text("Cancellation Notes (Optional)") }, modifier = Modifier.fillMaxWidth())
                            formError?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
                            Button(
                                onClick = {
                                    val acctId = state.accounts.firstOrNull()?.account?.id
                                    val amt = runCatching { Money.parse(amountStr.trim(), state.currency).amountMinor }.getOrNull()
                                    if (title.isBlank() || amt == null || amt <= 0L || acctId == null) {
                                        formError = "Enter name, positive amount, and ensure an account exists."
                                        return@Button
                                    }
                                    viewModel.createSubscription(title, amt, freq, nextDate, acctId, renewalDate, notes)
                                    title = ""; amountStr = ""; renewalDate = ""; notes = ""; showAdd = false
                                },
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Text("Save Subscription")
                            }
                        }
                    }
                }
            }

            items(state.recurringEntities.size) { idx ->
                val item = state.recurringEntities[idx]
                GlassCard(Modifier.fillMaxWidth()) {
                    Row(Modifier.fillMaxWidth().padding(14.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                        Column(Modifier.weight(1f).padding(end = 10.dp)) {
                            Text(
                                (item.description ?: "Recurring Item") + if (item.archived) " (Archived)" else "",
                                style = MaterialTheme.typography.bodyMedium,
                                fontWeight = FontWeight.SemiBold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text("Next: ${item.nextRunDate} · ${item.frequency}${item.renewalDate?.let { " · Renews $it" } ?: ""}", style = MaterialTheme.typography.bodySmall, color = finance.muted)
                        }
                        MoneyText(item.amountMinor, Currency.fromCode(item.currency) ?: state.currency)
                        IconButton(onClick = { viewModel.setSubscriptionArchived(item.id, !item.archived) }) {
                            Icon(Icons.Default.Archive, contentDescription = if (item.archived) "Unarchive" else "Archive")
                        }
                        IconButton(onClick = { viewModel.deleteSubscription(item.id) }) {
                            Icon(Icons.Default.DeleteOutline, contentDescription = "Delete")
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NetWorthRoute(viewModel: V21ViewModel, onClose: () -> Unit) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val finance = LocalFinanceColors.current
    var showAdd by remember { mutableStateOf(false) }
    var label by remember { mutableStateOf("") }
    var valKind by remember { mutableStateOf("INVESTMENT") }
    var amountStr by remember { mutableStateOf("") }
    var valDate by remember { mutableStateOf(LocalDate.now().toString()) }
    var formError by remember { mutableStateOf<String?>(null) }

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Column {
                        Text("Net Worth & Assets", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                        Text("Currency-segregated assets & liabilities", style = MaterialTheme.typography.bodySmall, color = finance.muted)
                    }
                },
                navigationIcon = {
                    IconButton(onClick = onClose) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
                actions = {
                    IconButton(onClick = { showAdd = !showAdd }) {
                        Icon(Icons.Default.Add, contentDescription = "Add Valuation")
                    }
                },
            )
        },
    ) { padding ->
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(padding),
            contentPadding = PaddingValues(20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (showAdd) {
                item {
                    GlassCard(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Text("Record Manual Asset Valuation", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                            OutlinedTextField(value = label, onValueChange = { label = it; formError = null }, label = { Text("Asset Label *") }, modifier = Modifier.fillMaxWidth())
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                listOf("INVESTMENT", "FIXED_DEPOSIT", "GOLD", "REAL_ESTATE", "LIABILITY").forEach { k ->
                                    FilterChip(selected = valKind == k, onClick = { valKind = k }, label = { Text(k.replace('_', ' ')) })
                                }
                            }
                            OutlinedTextField(
                                value = amountStr,
                                onValueChange = { amountStr = it; formError = null },
                                label = { Text("Current Value (${state.currency.code}) *") },
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                                modifier = Modifier.fillMaxWidth(),
                            )
                            OutlinedTextField(value = valDate, onValueChange = { valDate = it }, label = { Text("Valuation Date (YYYY-MM-DD)") }, modifier = Modifier.fillMaxWidth())
                            formError?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
                            Button(
                                onClick = {
                                    val amt = runCatching { Money.parse(amountStr.trim(), state.currency).amountMinor }.getOrNull()
                                    if (label.isBlank() || amt == null || amt < 0L) {
                                        formError = "Enter a label and non-negative valuation."
                                        return@Button
                                    }
                                    viewModel.saveValuation(label, valKind, amt, valDate, null, null)
                                    label = ""; amountStr = ""; showAdd = false
                                },
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Text("Save Valuation")
                            }
                        }
                    }
                }
            }

            items(state.netWorthBreakdowns.size) { idx ->
                val nw = state.netWorthBreakdowns[idx]
                val cur = Currency.fromCode(nw.currency) ?: state.currency
                GlassCard(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("${nw.currency} NET WORTH", style = MaterialTheme.typography.labelSmall, color = finance.muted, fontWeight = FontWeight.Bold)
                        MoneyText(nw.netWorthMinor, cur, tint = if (nw.netWorthMinor >= 0) MoneyTint.POSITIVE else MoneyTint.NEGATIVE)
                        Hairline()
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text("Assets: ${MoneyFormat.format(nw.totalAssetsMinor, cur)}", style = MaterialTheme.typography.bodySmall, color = finance.positive)
                            Text("Liabilities: ${MoneyFormat.format(nw.totalLiabilitiesMinor, cur)}", style = MaterialTheme.typography.bodySmall, color = finance.negative)
                        }
                    }
                }
            }

            item {
                SectionLabel("MANUAL ASSET VALUATIONS (${state.netWorthValuations.size})")
            }

            items(state.netWorthValuations.size) { idx ->
                val v = state.netWorthValuations[idx]
                val cur = Currency.fromCode(v.currency) ?: state.currency
                GlassCard(Modifier.fillMaxWidth()) {
                    Row(Modifier.fillMaxWidth().padding(14.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                        Column(Modifier.weight(1f).padding(end = 8.dp)) {
                            Text(v.assetLabel, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text("${v.assetKind} · Valued ${v.valuationDate}", style = MaterialTheme.typography.bodySmall, color = finance.muted)
                        }
                        MoneyText(v.valuationMinor, cur)
                        IconButton(onClick = { viewModel.deleteValuation(v.id) }) {
                            Icon(Icons.Default.DeleteOutline, contentDescription = "Delete valuation")
                        }
                    }
                }
            }
        }
    }
}
