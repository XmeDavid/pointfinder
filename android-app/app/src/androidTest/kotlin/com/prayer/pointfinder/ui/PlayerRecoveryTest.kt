package com.prayer.pointfinder.ui

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.hasScrollToIndexAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import androidx.test.platform.app.InstrumentationRegistry
import com.prayer.pointfinder.core.i18n.R
import com.prayer.pointfinder.feature.auth.WelcomeScreen
import com.prayer.pointfinder.feature.player.PlayerSettingsScreen
import org.junit.Rule
import org.junit.Test

class PlayerRecoveryTest {
    @get:Rule val compose = createComposeRule()
    private fun label(id: Int) = InstrumentationRegistry.getInstrumentation().targetContext.getString(id)

    @Test fun welcomeExplainsRejoinAndUnassignedWork() {
        compose.setContent { WelcomeScreen({}, {}, playerRecovery = true, hasQuarantine = true) }
        compose.onNodeWithText(label(R.string.player_expiry_recovery)).assertIsDisplayed()
        compose.onNodeWithText(label(R.string.player_legacy_queue)).assertExists()
        compose.onNodeWithText(label(R.string.action_join_game)).assertIsDisplayed()
    }

    private fun openSettings(deleting: Boolean) {
        compose.setContent {
            PlayerSettingsScreen(gameName = null, gameStatus = null, teamName = null, teamColor = null,
                displayName = null, deviceId = "device", pendingActionsCount = 1, progress = emptyList(),
                currentLanguage = "en", onLanguageChanged = {}, currentThemeMode = "SYSTEM", onThemeModeChanged = {},
                isDeletingAccount = deleting, onDeleteAccount = {}, onLogout = {})
        }
        compose.onNode(hasScrollToIndexAction()).performScrollToNode(hasText(label(R.string.action_leave_game)))
    }

    @Test fun leaveWarnsBeforeDiscardingWork() {
        openSettings(false)
        compose.onNodeWithText(label(R.string.action_leave_game)).performClick()
        compose.onNodeWithText(label(R.string.dialog_leave_game_message)).assertIsDisplayed()
    }

    @Test fun leaveIsUnavailableDuringErase() {
        openSettings(true)
        compose.onNodeWithText(label(R.string.action_leave_game)).assertIsNotEnabled()
    }
}
