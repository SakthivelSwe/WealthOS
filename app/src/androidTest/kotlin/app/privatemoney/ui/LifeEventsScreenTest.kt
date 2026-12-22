package app.privatemoney.ui

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import app.privatemoney.data.local.*
import app.privatemoney.domain.model.Currency
import app.privatemoney.domain.planning.*
import app.privatemoney.ui.lifeevents.EnrichedExpenseItem
import app.privatemoney.ui.lifeevents.EnrichedVendorItem
import app.privatemoney.ui.lifeevents.LifeEventsScreen
import app.privatemoney.ui.lifeevents.LifeEventsUiState
import app.privatemoney.ui.theme.PmosTheme
import app.privatemoney.ui.theme.ThemeMode
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class LifeEventsScreenTest {
    @get:Rule
    val composeTestRule = createComposeRule()

    private fun renderState(state: LifeEventsUiState, mode: ThemeMode = ThemeMode.DARK) {
        composeTestRule.setContent {
            PmosTheme(mode = mode) {
                LifeEventsScreen(
                    state = state,
                    onClose = {},
                    onClearMessages = {},
                    onSelectEvent = {},
                    onSavePlan = { _, _, _, _, _, _, _, _, _, _, _, _, _, _, _ -> },
                    onArchiveSelected = {},
                    onSaveCategoryBudget = { _, _ -> },
                    onAddCustomCategory = { _, _ -> },
                    onSaveVendor = { _, _, _, _, _, _, _, _, _, _ -> },
                    onDeleteVendor = {},
                    onSaveExpense = { _, _, _, _, _, _, _, _, _, _ -> },
                    onDuplicateExpense = {},
                    onDeleteExpense = {},
                    onRecordPayment = { _, _, _, _, _, _, _ -> },
                    onSaveContribution = { _, _, _, _, _, _, _, _, _, _ -> },
                    onDeleteContribution = {},
                    onRecordSavings = { _, _, _, _, _, _, _ -> },
                    onDeleteSavings = {},
                    onAddLoanOffer = { _, _, _, _, _, _, _, _ -> },
                    onDeleteLoanOffer = {},
                )
            }
        }
    }

    @Test
    fun emptyState_displaysCreateMarriageCta() {
        renderState(LifeEventsUiState(currency = Currency.INR))
        composeTestRule.onNodeWithTag("le_empty_state").assertIsDisplayed()
        composeTestRule.onNodeWithText("Create Marriage / Event Plan").assertIsDisplayed()
    }

    @Test
    fun populatedState_navigatesTabsAndDisplaysDisclaimer() {
        val event = LifeEventEntity(
            id = "le1",
            eventType = LifeEventType.MARRIAGE.name,
            name = "Karthik & Priya Wedding",
            primaryDate = "2027-06-15",
            city = "Chennai",
            venue = "Sri Mahal",
            currency = "INR",
            estimatedBudgetMinor = 100000000L,
            personalSavingsMinor = 20000000L,
            monthlySavingCapacityMinor = 5000000L,
            createdAt = 1L,
            updatedAt = 1L,
        )
        val cat = LifeEventCategoryEntity("lec_venue_hall", "VENUE", "Marriage hall", false, 1, false, 1L, 1L)
        val exp = LifeEventExpenseEntity(
            id = "e1",
            eventId = "le1",
            categoryId = "lec_venue_hall",
            vendorId = "v1",
            title = "Marriage Hall Advance",
            estimatedMinor = 15000000L,
            agreedMinor = 15000000L,
            status = EventExpenseStatus.ADVANCE_PAID.name,
            createdAt = 1L,
            updatedAt = 1L,
        )
        val pay = LifeEventPaymentEntity("p1", "le1", "e1", null, EventPaymentKind.ADVANCE.name, 2500000L, "2026-12-22", createdAt = 1L, updatedAt = 1L)
        val vendor = LifeEventVendorEntity("v1", "le1", "Studio Lens", "lec_venue_hall", "9876543210", "Chennai", 8000000L, 7000000L, createdAt = 1L, updatedAt = 1L)

        val dash = LifeEventsEngine.computeMarriageDashboard(
            estimatedBudgetMinor = 100000000L,
            personalSavingsMinor = 20000000L,
            targetDateYmd = "2027-06-15",
            todayYmd = "2026-12-22",
            categoryBudgets = listOf(EventCategoryBudgetRecord("lec_venue_hall", 20000000L)),
            expenses = listOf(EventExpenseRecord("e1", "lec_venue_hall", "v1", "Marriage Hall Advance", 15000000L, 15000000L, EventExpenseStatus.ADVANCE_PAID)),
            payments = listOf(EventPaymentRecord("p1", "e1", EventPaymentKind.ADVANCE, 2500000L, "2026-12-22")),
            contributions = emptyList(),
            savingsAllocations = emptyList(),
        )
        val expSummary = LifeEventsEngine.computeExpenseSummary(
            EventExpenseRecord("e1", "lec_venue_hall", "v1", "Marriage Hall Advance", 15000000L, 15000000L, EventExpenseStatus.ADVANCE_PAID),
            listOf(EventPaymentRecord("p1", "e1", EventPaymentKind.ADVANCE, 2500000L, "2026-12-22")),
        )
        val vendorSummary = LifeEventsEngine.computeVendorSummary(
            EventVendorRecord("v1", "Studio Lens", "lec_venue_hall", 8000000L, 7000000L),
            listOf(EventExpenseRecord("e1", "lec_venue_hall", "v1", "Marriage Hall Advance", 15000000L, 15000000L, EventExpenseStatus.ADVANCE_PAID)),
            listOf(EventPaymentRecord("p1", "e1", EventPaymentKind.ADVANCE, 2500000L, "2026-12-22")),
        )

        val state = LifeEventsUiState(
            events = listOf(event),
            selectedEvent = event,
            categories = listOf(cat),
            expenses = listOf(EnrichedExpenseItem(exp, expSummary, cat, vendor, listOf(pay))),
            vendors = listOf(EnrichedVendorItem(vendor, vendorSummary, cat)),
            dashboard = dash,
            currency = Currency.INR,
            loanComparison = EmiSimulatorEngine.compareLoanOffers(emptyList(), LoanBudgetContext(10000000L, 0L, 4000000L, 1500000L)),
        )

        renderState(state, ThemeMode.LIGHT)
        composeTestRule.onNodeWithText("Karthik & Priya Wedding").assertIsDisplayed()
        composeTestRule.onNodeWithText("Quick Add Expense").assertIsDisplayed()

        composeTestRule.onNodeWithTag("le_tab_expenses").performClick()
        composeTestRule.onNodeWithText("Marriage Hall Advance").assertIsDisplayed()

        composeTestRule.onNodeWithTag("le_tab_vendors").performClick()
        composeTestRule.onNodeWithText("Studio Lens").assertIsDisplayed()

        composeTestRule.onNodeWithTag("le_tab_loans").performClick()
        composeTestRule.onNodeWithTag("le_loan_disclaimer").assertIsDisplayed()

        composeTestRule.onNodeWithTag("le_tab_reports").performClick()
        composeTestRule.onNodeWithText("CSV").assertIsDisplayed()
    }
}
