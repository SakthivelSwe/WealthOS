package app.privatemoney

import android.Manifest
import android.os.Build
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class E2EUITest {

    @get:Rule
    val composeTestRule = createAndroidComposeRule<MainActivity>()

    @Before
    fun grantNotificationPermissionForUiTest() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            InstrumentationRegistry.getInstrumentation().uiAutomation.grantRuntimePermission(
                InstrumentationRegistry.getInstrumentation().targetContext.packageName,
                Manifest.permission.POST_NOTIFICATIONS,
            )
        }
    }

    private fun ensureOnboardedOnHome() {
        composeTestRule.waitForIdle()
        if (composeTestRule.onAllNodesWithText("Initialize Vault & Get Started").fetchSemanticsNodes().isNotEmpty()) {
            composeTestRule.onAllNodes(hasSetTextAction()).onFirst().performTextInput("Primary Bank")
            composeTestRule.onNodeWithText("Initialize Vault & Get Started")
                .performScrollTo()
                .performClick()
            composeTestRule.waitUntil(timeoutMillis = 5_000) {
                composeTestRule.onAllNodesWithText("AVAILABLE LIQUID BALANCE").fetchSemanticsNodes().isNotEmpty()
            }
        }
    }

    private fun clickBottomTab(label: String) {
        composeTestRule.onNode(
            SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Tab) and hasText(label)
        ).performClick()
    }

    @Test
    fun testHomePlansLedgerAndImportFlows() {
        ensureOnboardedOnHome()

        // 1. Verify Home screen KPI card
        composeTestRule.onNodeWithText("AVAILABLE LIQUID BALANCE").assertIsDisplayed()
        composeTestRule.onNodeWithText("VAULT").assertIsDisplayed()

        // 2. Navigate to Ledger and verify real search bar
        clickBottomTab("Ledger")
        composeTestRule.waitForIdle()
        composeTestRule.onNodeWithText("Transaction Ledger").assertIsDisplayed()
        composeTestRule.onNode(hasText("Search by merchant, note, or tag...")).performTextInput("Groceries")

        // 3. Navigate to Plans & Insights tabs
        clickBottomTab("Plans")
        composeTestRule.waitForIdle()
        clickBottomTab("Insights")
        composeTestRule.waitForIdle()

        // 4. Navigate to More -> Import Bank Statement and verify honest CSV/TSV format badges
        clickBottomTab("More")
        composeTestRule.waitForIdle()
        composeTestRule.onNodeWithText("Import Bank Statement")
            .performScrollTo()
            .performClick()
        composeTestRule.waitForIdle()
        composeTestRule.onNodeWithText("Bank CSV").assertIsDisplayed()
        composeTestRule.onNodeWithText("Tab TSV").assertIsDisplayed()
        composeTestRule.onNodeWithText("Plain Text").assertIsDisplayed()
        composeTestRule.onNodeWithContentDescription("Back").performClick()
    }
}
