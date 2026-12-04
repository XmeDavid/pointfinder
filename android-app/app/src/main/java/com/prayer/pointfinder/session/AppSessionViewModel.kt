package com.prayer.pointfinder.session

import android.content.Context
import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.prayer.pointfinder.core.data.repo.AuthRepository
import com.prayer.pointfinder.core.data.repo.OfflineSyncWorker
import com.prayer.pointfinder.core.data.repo.OperatorRepository
import com.prayer.pointfinder.core.data.repo.PlayerRepository
import com.prayer.pointfinder.core.data.repo.SessionStore
import com.prayer.pointfinder.core.i18n.LocaleManager
import com.prayer.pointfinder.core.model.AuthType
import com.prayer.pointfinder.core.model.ThemeMode
import com.prayer.pointfinder.core.platform.DeviceIdProvider
import com.prayer.pointfinder.core.platform.NetworkMonitor
import com.prayer.pointfinder.core.platform.PlayerLocationService
import com.prayer.pointfinder.core.network.ParticipationChangedException
import com.prayer.pointfinder.core.network.ApiErrorParser
import com.prayer.pointfinder.core.network.MobileRealtimeClient
import com.prayer.pointfinder.core.platform.PushTokenProvider
import dagger.hilt.android.lifecycle.HiltViewModel
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch

data class AppSessionState(
    val authType: AuthType = AuthType.None,
    val isLoading: Boolean = false,
    val isDeletingAccount: Boolean = false,
    val isOnline: Boolean = true,
    val pendingActionsCount: Int = 0,
    val failedActionsCount: Int = 0, // Audit 11.2: track permanently failed sync actions
    val currentLanguage: String = "en",
    val themeMode: ThemeMode = ThemeMode.SYSTEM,
    val errorMessage: String? = null,
    val playerRecovery: Boolean = false,
    val showPermissionDisclosure: Boolean = false,
)

@HiltViewModel
class AppSessionViewModel @Inject constructor(
    private val authRepository: AuthRepository,
    private val playerRepository: PlayerRepository,
    private val operatorRepository: OperatorRepository,
    private val sessionStore: SessionStore,
    private val networkMonitor: NetworkMonitor,
    private val deviceIdProvider: DeviceIdProvider,
    private val pushTokenProvider: PushTokenProvider,
    private val locationService: PlayerLocationService,
    private val realtimeClient: MobileRealtimeClient,
    @ApplicationContext private val context: Context,
) : ViewModel() {
    private val joinCodeRegex = Regex("^[A-Z0-9]{6,20}$")

    private val _state = MutableStateFlow(AppSessionState())
    val state: StateFlow<AppSessionState> = _state.asStateFlow()
    val hasQuarantine = playerRepository.hasQuarantine()

    /**
     * Raised when the app was opened via a `https://pointfinder.{pt,ch}/dashboard`
     * universal link (email invite). The operator home screen observes this
     * flow to reveal the My Invites sheet and refresh pending invitations
     * instead of stranding the user on the games list. iOS parity:
     * `AppState.pendingDashboardDeepLink`.
     *
     * Survives across operator login: if the user taps the link while
     * unauthenticated, the flag is consumed the moment the operator home
     * screen first composes post-login.
     */
    private val _pendingDashboardDeepLink = MutableStateFlow(false)
    val pendingDashboardDeepLink: StateFlow<Boolean> = _pendingDashboardDeepLink.asStateFlow()

    fun onDashboardDeepLink() {
        _pendingDashboardDeepLink.value = true
    }

    fun consumeDashboardDeepLink() {
        _pendingDashboardDeepLink.value = false
    }

    // Guards against concurrent logout cascades when the reconnect-time
    // tokenProvider discovers the refresh token is also expired. Without
    // this flag, a flapping socket would enqueue one logout() per reconnect
    // attempt.
    private val forcedLogoutInFlight = ConcurrentHashMap.newKeySet<AuthType>()
    private val activePlayer = state.map { it.authType as? AuthType.Player }.distinctUntilChanged()

    init {
        configureRealtimeTokenProvider()
        restoreSession()
        viewModelScope.launch {
            combine(activePlayer, sessionStore.rejectedSessionId) { player, rejected -> player?.takeIf { rejected != null && it.sessionId == rejected } }
                .collect { player -> if (player != null) onPlayerSessionExpired(player) }
        }
        observeNetwork()
        observePendingCount()
    }

    /**
     * Wires the realtime client to fetch a fresh access token on every
     * (re)connect. This covers the P0 Track 2 Slice 4 gap: operator access
     * tokens are 15 minutes; without refresh-on-reconnect an operator that
     * stays idle past expiry loses realtime updates silently.
     *
     * Mirrors the iOS `tokenProvider` wiring in `AppState.configureRealtimeClient`.
     *
     * Runs on the realtime client's single-threaded dispatcher, so the work
     * it does must not block for long. For operators we delegate to
     * [OperatorTokenRefresher] which already manages its own dispatcher and
     * has a mutex that deduplicates concurrent refreshes.
     *
     * Failure handling:
     *  - null return → caller falls back to the existing session token.
     *  - For operators, a null return means the refresh attempt was made
     *    and failed (refresh token also expired, network error). We fire
     *    a one-shot forced logout so the UI re-authenticates instead of
     *    looping forever on a dead session.
     */
    private fun configureRealtimeTokenProvider() {
        realtimeClient.tokenProvider = fun(): String? {
            return when (sessionStore.authType()) {
                is AuthType.Operator -> {
                    val refreshed = authRepository.refreshOperatorAccessTokenBlocking()
                    if (refreshed == null) {
                        Log.w(
                            TAG,
                            "Operator token refresh failed on realtime reconnect — forcing logout",
                        )
                        triggerForcedLogout()
                    }
                    refreshed
                }
                is AuthType.Player -> authRepository.currentSessionTokenBlocking()
                AuthType.None -> null
            }
        }
        // STOMP WS_ACCESS_DENIED: server explicitly rejected the token.
        // Force-logout so the user sees the login screen instead of being
        // silently stuck in a reconnect loop.
        realtimeClient.onAuthDenied = {
            Log.w(TAG, "STOMP WS_ACCESS_DENIED received — forcing logout")
            triggerForcedLogout()
        }
    }

    /**
     * Clears the session and returns the app to the auth screen. Invoked
     * from the realtime tokenProvider when operator refresh fails, so the
     * user is not stuck watching a dead dashboard.
     *
     * iOS parity (`AppState.forceLogout`): the offline queue is preserved
     * across forced logouts so that in-flight work (pending check-ins and
     * submissions) survives a server-initiated kick. Voluntary `logout()`
     * discards only the departing player's own actions.
     */
    private fun triggerForcedLogout(expected: AuthType = _state.value.authType) {
        if (expected == AuthType.None) return
        if (!forcedLogoutInFlight.add(expected)) return
        viewModelScope.launch {
            try {
                if (expected is AuthType.Player) {
                    try { sessionStore.expirePlayer(expected) } catch (_: ParticipationChangedException) { return@launch }
                } else {
                    authRepository.clearSession()
                }
                if (!isDisplayed(expected)) return@launch
                playerRepository.clearAll()
                operatorRepository.clearCache()
                if (!isDisplayed(expected)) return@launch
                locationService.stop()
                realtimeClient.disconnect()
                val currentLanguage = _state.value.currentLanguage
                val currentTheme = _state.value.themeMode
                val isOnline = _state.value.isOnline
                _state.value = AppSessionState(
                    isOnline = isOnline,
                    currentLanguage = currentLanguage,
                    themeMode = currentTheme,
                    playerRecovery = expected is AuthType.Player,
                    errorMessage = context.getString(
                        com.prayer.pointfinder.core.i18n.R.string.error_session_expired,
                    ),
                )
            } finally {
                forcedLogoutInFlight.remove(expected)
            }
        }
    }

    private fun isDisplayed(expected: AuthType): Boolean = when (expected) {
        is AuthType.Player -> expected.sameSession(_state.value.authType)
        else -> _state.value.authType == expected
    }

    fun onPlayerSessionExpired(player: AuthType.Player) {
        if (isDisplayed(player)) triggerForcedLogout(player)
    }

    private fun observeNetwork() {
        viewModelScope.launch {
            combine(networkMonitor.isOnline, activePlayer) { online, player -> online to player }.collectLatest { (online, player) ->
                _state.value = _state.value.copy(isOnline = online)
                if (online && player != null && playerRepository.pendingCountFlow(player).first() > 0) {
                    OfflineSyncWorker.enqueue(context)
                    playerRepository.trySyncPendingActions(player)
                }
            }
        }
    }

    private fun observePendingCount() {
        viewModelScope.launch {
            activePlayer.collectLatest { player ->
                _state.value = _state.value.copy(pendingActionsCount = 0, failedActionsCount = 0)
                if (player != null) {
                    combine(playerRepository.pendingCountFlow(player), playerRepository.failedCountFlow(player)) { pending, failed ->
                        pending to failed
                    }.collect { (pending, failed) ->
                        _state.value = _state.value.copy(pendingActionsCount = pending, failedActionsCount = failed)
                    }
                }
            }
        }
    }

    fun restoreSession() {
        viewModelScope.launch {
            _state.value = _state.value.copy(isLoading = true, errorMessage = null)
            sessionStore.resumeDeparture { playerRepository.clearAll(discardQueueFor = it) }
            playerRepository.finishCleanup()
            val auth = authRepository.restoreAuth()
            _state.value = _state.value.copy(authType = auth, isLoading = false, playerRecovery = auth == AuthType.None && sessionStore.needsPlayerRecovery())
            when (auth) {
                is AuthType.Player -> {
                    realtimeClient.connect(gameId = auth.gameId, token = auth.token)
                    val seen = sessionStore.isPermissionDisclosureSeen()
                    if (seen) {
                        locationService.start(auth.gameId)
                        registerPushTokenIfPossible()
                    } else {
                        _state.value = _state.value.copy(showPermissionDisclosure = true)
                    }
                }
                is AuthType.Operator -> {
                    realtimeClient.disconnect()
                    registerPushTokenIfPossible()
                }
                AuthType.None -> realtimeClient.disconnect()
            }

            val preferred = sessionStore.preferredLanguage()
            val resolvedLanguage = LocaleManager.normalizeLanguage(preferred ?: Locale.getDefault().language)
            val savedTheme = sessionStore.preferredTheme()?.let { runCatching { ThemeMode.valueOf(it) }.getOrNull() } ?: ThemeMode.SYSTEM
            _state.value = _state.value.copy(currentLanguage = resolvedLanguage, themeMode = savedTheme)
            LocaleManager.applyLanguage(resolvedLanguage)
        }
    }

    fun joinPlayer(joinCode: String, displayName: String) {
        val normalizedJoinCode = joinCode.trim().uppercase(Locale.ROOT)
        if (normalizedJoinCode.isBlank() || displayName.isBlank()) {
            _state.value = _state.value.copy(
                errorMessage = context.getString(com.prayer.pointfinder.core.i18n.R.string.error_missing_fields),
            )
            return
        }
        if (!joinCodeRegex.matches(normalizedJoinCode)) {
            _state.value = _state.value.copy(
                errorMessage = context.getString(com.prayer.pointfinder.core.i18n.R.string.error_invalid_join_code),
            )
            return
        }
        viewModelScope.launch {
            _state.value = _state.value.copy(isLoading = true, errorMessage = null)
            runCatching {
                authRepository.playerJoin(normalizedJoinCode, displayName, deviceIdProvider.deviceId())
            }.onSuccess { auth ->
                realtimeClient.connect(gameId = auth.gameId, token = auth.token)
                val needsDisclosure = !sessionStore.isPermissionDisclosureSeen()
                _state.value = _state.value.copy(
                    authType = auth,
                    playerRecovery = false,
                    isDeletingAccount = false,
                    pendingActionsCount = 0,
                    failedActionsCount = 0,
                    isLoading = false,
                    showPermissionDisclosure = needsDisclosure,
                )
                if (!needsDisclosure) {
                    locationService.start(auth.gameId)
                    registerPushTokenIfPossible()
                }
            }.onFailure { err ->
                _state.value = _state.value.copy(
                    isLoading = false,
                    errorMessage = friendlyError(err),
                )
            }
        }
    }

    fun loginOperator(email: String, password: String) {
        if (email.isBlank() || password.isBlank()) {
            _state.value = _state.value.copy(
                errorMessage = context.getString(com.prayer.pointfinder.core.i18n.R.string.error_missing_fields),
            )
            return
        }
        viewModelScope.launch {
            _state.value = _state.value.copy(isLoading = true, errorMessage = null)
            runCatching {
                authRepository.operatorLogin(email, password)
            }.onSuccess { auth ->
                realtimeClient.disconnect()
                _state.value = _state.value.copy(authType = auth, isLoading = false)
                registerPushTokenIfPossible()
            }.onFailure { err ->
                _state.value = _state.value.copy(
                    isLoading = false,
                    errorMessage = friendlyError(err),
                )
            }
        }
    }

    fun logout() {
        if (_state.value.isDeletingAccount) return
        val expected = _state.value.authType
        val player = expected as? AuthType.Player
        viewModelScope.launch {
            val currentLanguage = _state.value.currentLanguage
            val currentTheme = _state.value.themeMode
            val isOnline = _state.value.isOnline
            if (player != null) {
                try {
                    sessionStore.departPlayer(player, discard = { playerRepository.clearAll(discardQueueFor = player) })
                } catch (_: ParticipationChangedException) { return@launch }
            } else {
                authRepository.clearSession()
                playerRepository.clearAll()
            }
            operatorRepository.clearCache()
            if (!isDisplayed(expected)) return@launch
            locationService.stop()
            realtimeClient.disconnect()
            _state.value = AppSessionState(
                isOnline = isOnline,
                currentLanguage = currentLanguage,
                themeMode = currentTheme,
            )
        }
    }

    fun deleteOperatorAccount() {
        if (_state.value.authType !is AuthType.Operator) return
        viewModelScope.launch {
            val currentLanguage = _state.value.currentLanguage
            val currentTheme = _state.value.themeMode
            val isOnline = _state.value.isOnline
            _state.value = _state.value.copy(isDeletingAccount = true, errorMessage = null)
            runCatching {
                authRepository.deleteOperatorAccount()
            }.onSuccess {
                operatorRepository.clearCache()
                realtimeClient.disconnect()
                _state.value = AppSessionState(
                    isOnline = isOnline,
                    currentLanguage = currentLanguage,
                    themeMode = currentTheme,
                )
            }.onFailure { err ->
                _state.value = _state.value.copy(
                    isDeletingAccount = false,
                    errorMessage = friendlyError(err),
                )
            }
        }
    }

    fun deletePlayerAccount() {
        if (_state.value.isDeletingAccount) return
        val player = _state.value.authType as? AuthType.Player ?: return
        viewModelScope.launch {
            val currentLanguage = _state.value.currentLanguage
            val currentTheme = _state.value.themeMode
            val isOnline = _state.value.isOnline
            _state.value = _state.value.copy(isDeletingAccount = true, errorMessage = null)
            runCatching {
                sessionStore.departPlayer(player,
                    discard = { playerRepository.clearAll(discardQueueFor = player) },
                    remote = { authRepository.deletePlayerAccount(player) },
                )
            }.onSuccess {
                if (!isDisplayed(player)) return@onSuccess
                locationService.stop()
                realtimeClient.disconnect()
                _state.value = AppSessionState(
                    isOnline = isOnline,
                    currentLanguage = currentLanguage,
                    themeMode = currentTheme,
                )
            }.onFailure { err ->
                if (!isDisplayed(player)) return@onFailure
                _state.value = _state.value.copy(
                    isDeletingAccount = false,
                    errorMessage = friendlyError(err),
                )
            }
        }
    }

    fun onPermissionDisclosureAccepted() {
        viewModelScope.launch {
            sessionStore.setPermissionDisclosureSeen()
            _state.value = _state.value.copy(showPermissionDisclosure = false)
            // Note: location service is NOT started here because the system
            // permission dialog hasn't been shown yet. It will be started
            // from onLocationPermissionResult() after the user grants permission.
            registerPushTokenIfPossible()
        }
    }

    /**
     * Called after the system location permission dialog returns a result.
     * Starts the location service if permission was granted.
     */
    fun onLocationPermissionResult() {
        val auth = _state.value.authType
        if (auth is AuthType.Player) {
            locationService.start(auth.gameId)
        }
    }

    /** Re-check device location on resume (handles device-wide GPS toggle). */
    fun resumeLocationIfNeeded() {
        locationService.resumeIfNeeded()
    }

    private fun friendlyError(err: Throwable): String =
        if (ApiErrorParser.isNetworkError(err))
            context.getString(com.prayer.pointfinder.core.i18n.R.string.error_network_unavailable)
        else ApiErrorParser.extractMessage(err)

    fun clearError() {
        _state.value = _state.value.copy(errorMessage = null)
    }

    fun updateLanguage(languageCode: String) {
        viewModelScope.launch {
            val normalized = LocaleManager.normalizeLanguage(languageCode)
            sessionStore.setPreferredLanguage(normalized)
            LocaleManager.applyLanguage(normalized)
            _state.value = _state.value.copy(currentLanguage = normalized)
        }
    }

    fun updateThemeMode(mode: ThemeMode) {
        viewModelScope.launch {
            sessionStore.setPreferredTheme(mode.name)
            _state.value = _state.value.copy(themeMode = mode)
        }
    }

    private fun registerPushTokenIfPossible() {
        viewModelScope.launch {
            val auth = _state.value.authType
            if (auth is AuthType.None) return@launch
            val token = pushTokenProvider.tokenOrNull() ?: return@launch
            runCatching { authRepository.registerPushToken(token) }
        }
    }

    companion object {
        private const val TAG = "AppSessionViewModel"
    }
}
