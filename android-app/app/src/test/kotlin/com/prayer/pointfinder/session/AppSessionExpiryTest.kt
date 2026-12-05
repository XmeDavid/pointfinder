package com.prayer.pointfinder.session

import android.content.Context
import android.util.Log
import com.prayer.pointfinder.core.data.repo.SessionStore
import com.prayer.pointfinder.core.data.repo.AuthRepository
import com.prayer.pointfinder.core.data.repo.PlayerRepository
import com.prayer.pointfinder.core.i18n.LocaleManager
import com.prayer.pointfinder.core.model.AuthType
import com.prayer.pointfinder.core.network.MobileRealtimeClient
import com.prayer.pointfinder.core.platform.NetworkMonitor
import io.mockk.Runs
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.just
import io.mockk.mockk
import io.mockk.mockkObject
import io.mockk.mockkStatic
import io.mockk.slot
import io.mockk.unmockkObject
import io.mockk.unmockkStatic
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import kotlinx.coroutines.withTimeout
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class AppSessionExpiryTest {
    private val player = AuthType.Player("token", "player", "team", "game", "Player", sessionId = "first")
    private val store = mockk<SessionStore>(relaxed = true)
    private val rejected = MutableStateFlow<String?>(null)
    private val repo = mockk<PlayerRepository>(relaxed = true)
    private val auth = mockk<AuthRepository>(relaxed = true)
    private val denied = slot<() -> Unit>()
    private lateinit var session: AppSessionViewModel

    @Before
    fun setUp() {
        Dispatchers.setMain(Dispatchers.Unconfined)
        mockkObject(LocaleManager)
        every { LocaleManager.applyLanguage(any()) } just Runs
        mockkStatic(Log::class)
        every { Log.w(any(), any<String>()) } returns 0
        val realtime = mockk<MobileRealtimeClient>(relaxed = true)
        every { realtime.onAuthDenied = capture(denied) } just Runs
        val network = mockk<NetworkMonitor> { every { isOnline } returns MutableStateFlow(false) }
        val context = mockk<Context> { every { getString(any()) } returns "Expired" }
        coEvery { auth.restoreAuth() } returns player
        every { repo.pendingCountFlow(player) } returns flowOf(1)
        every { repo.failedCountFlow(player) } returns flowOf(0)
        every { store.rejectedSessionId } returns rejected
        every { repo.hasQuarantine() } returns flowOf(false)
        session = AppSessionViewModel(auth, repo, mockk(relaxed = true), store, network,
            mockk(relaxed = true), mockk(relaxed = true), mockk(relaxed = true), realtime, context)
        assertEquals(player, session.state.value.authType)
    }

    @After
    fun cleanUp() {
        Dispatchers.resetMain()
        unmockkObject(LocaleManager)
        unmockkStatic(Log::class)
    }

    @Test
    fun `HTTP expiry clears the rejected session without discarding its work`() {
        session.onPlayerSessionExpired(player)
        assertExpiredWithoutDiscard()
    }

    @Test
    fun `realtime auth denial still clears the session without discarding work`() {
        denied.captured.invoke()
        assertExpiredWithoutDiscard()
    }

    @Test
    fun `a replay rejection only expires the matching foreground session`() {
        rejected.value = "retired-token"
        assertEquals(player, session.state.value.authType)
        rejected.value = player.sessionId
        assertExpiredWithoutDiscard()
    }

    private fun assertExpiredWithoutDiscard() {
        val state = runBlocking { withTimeout(5000) { session.state.first { it.authType == AuthType.None } } }
        assertEquals("Expired", state.errorMessage)
        assertEquals(true, state.playerRecovery)
        coVerify(exactly = 1) { store.expirePlayer(player) }
        coVerify(exactly = 1) { repo.clearAll(discardQueueFor = null) }
        coVerify(exactly = 0) { repo.clearAll(discardQueueFor = player) }
    }
}
