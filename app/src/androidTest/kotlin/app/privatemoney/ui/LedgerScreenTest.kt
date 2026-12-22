package app.privatemoney.ui

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.test.ext.junit.runners.AndroidJUnit4
import app.privatemoney.domain.model.Currency
import app.privatemoney.ui.plans.AddGoalDialog
import app.privatemoney.ui.theme.PmosTheme
import app.privatemoney.ui.theme.ThemeMode
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class LedgerScreenTest {
    @get:Rule
    val composeTestRule = createComposeRule()

    @Test
    fun testGoalDialogValidationAndSubmission() {
        var capturedName = ""
        var capturedTarget = 0L
        composeTestRule.setContent {
            PmosTheme(mode = ThemeMode.DARK) {
                AddGoalDialog(
                    currency = Currency.INR,
                    onDismiss = {},
                    onSave = { name, targetMinor, _, _, _, _ ->
                        capturedName = name
                        capturedTarget = targetMinor
                    },
                )
            }
        }

        composeTestRule.onNodeWithText("New Savings Goal").assertIsDisplayed()
        composeTestRule.onNodeWithText("Goal Name (e.g. First SIP / Emergency Fund)").performTextInput("Emergency Fund")
        composeTestRule.onNodeWithText("Target Amount (₹)").performTextInput("150000")
        composeTestRule.onNodeWithText("Planned Monthly Saving (₹)").performTextInput("10000")
        composeTestRule.onNodeWithText("Create Goal").performClick()

        assertEquals("Emergency Fund", capturedName)
        assertEquals(15000000L, capturedTarget)
    }
}
