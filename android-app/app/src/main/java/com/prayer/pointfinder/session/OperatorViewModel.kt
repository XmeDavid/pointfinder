package com.prayer.pointfinder.session

import android.content.Context
import android.nfc.Tag
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.prayer.pointfinder.core.data.repo.SessionStore
import com.prayer.pointfinder.core.model.Assignment
import com.prayer.pointfinder.core.model.Base
import com.prayer.pointfinder.core.model.Challenge
import com.prayer.pointfinder.core.model.CreateAssignmentRequest
import com.prayer.pointfinder.core.model.CreateBaseRequest
import com.prayer.pointfinder.core.model.CreateChallengeRequest
import com.prayer.pointfinder.core.model.Game
import com.prayer.pointfinder.core.data.repo.GameBackup
import com.prayer.pointfinder.core.data.repo.GameImportException
import com.prayer.pointfinder.core.model.InviteResponse
import com.prayer.pointfinder.core.model.NotificationResponse
import com.prayer.pointfinder.core.model.OperatorUserResponse
import com.prayer.pointfinder.core.model.PlayerResponse
import com.prayer.pointfinder.core.model.TeamVariable
import com.prayer.pointfinder.core.model.UpdateBaseRequest
import com.prayer.pointfinder.core.model.UpdateChallengeRequest
import com.prayer.pointfinder.core.model.UpdateGameRequest
import com.prayer.pointfinder.core.model.UpdateTeamRequest
import com.prayer.pointfinder.core.model.BaseUnlockOverrideResponse
import com.prayer.pointfinder.core.model.MarkCompletedRequest
import com.prayer.pointfinder.core.model.UnlockOverrideRequest
import com.prayer.pointfinder.core.model.OperatorNotificationSettingsResponse
import com.prayer.pointfinder.core.model.AuthType
import com.prayer.pointfinder.core.model.ActivityEvent
import com.prayer.pointfinder.core.model.CreateTagRequest
import com.prayer.pointfinder.core.model.GameTag
import com.prayer.pointfinder.core.model.UpdateTagRequest
import com.prayer.pointfinder.core.model.Stage
import com.prayer.pointfinder.core.model.CreateStageRequest
import com.prayer.pointfinder.core.model.UpdateStageRequest
import com.prayer.pointfinder.core.model.LeaderboardEntry
import com.prayer.pointfinder.core.model.SubmissionResponse
import com.prayer.pointfinder.core.model.SubmissionStatus
import com.prayer.pointfinder.core.model.Team
import com.prayer.pointfinder.core.model.TeamBaseProgressResponse
import com.prayer.pointfinder.core.model.TeamLocationResponse
import com.prayer.pointfinder.core.model.EntityId
import com.prayer.pointfinder.core.model.InviteOrgMemberRequest
import com.prayer.pointfinder.core.model.OrgMemberResponse
import com.prayer.pointfinder.core.model.OrgWorkspace
import com.prayer.pointfinder.core.model.UpdatePermissionsRequest
import com.prayer.pointfinder.core.model.WorkspaceResponse
import com.prayer.pointfinder.core.network.ApiErrorParser
import com.prayer.pointfinder.core.network.MobileRealtimeClient
import com.prayer.pointfinder.core.network.RealtimeConnectionState
import com.prayer.pointfinder.core.platform.NfcEventBus
import com.prayer.pointfinder.core.platform.NfcService
import com.prayer.pointfinder.feature.operator.OperatorTab
import com.prayer.pointfinder.session.usecase.BaseManagementUseCase
import com.prayer.pointfinder.session.usecase.ChallengeManagementUseCase
import com.prayer.pointfinder.session.usecase.GameCrudUseCase
import com.prayer.pointfinder.session.usecase.LiveDataUseCase
import com.prayer.pointfinder.session.usecase.NotificationUseCase
import com.prayer.pointfinder.session.usecase.OperatorManagementUseCase
import com.prayer.pointfinder.session.usecase.SubmissionUseCase
import com.prayer.pointfinder.session.usecase.TeamManagementUseCase
import com.prayer.pointfinder.session.usecase.TagManagementUseCase
import com.prayer.pointfinder.session.usecase.VariableManagementUseCase
import com.prayer.pointfinder.session.usecase.StageManagementUseCase
import dagger.hilt.android.lifecycle.HiltViewModel
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import kotlinx.coroutines.Job
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import com.prayer.pointfinder.core.i18n.R as StringR

data class OperatorState(
    val isLoading: Boolean = false,
    val games: List<Game> = emptyList(),
    val selectedGame: Game? = null,
    val selectedTab: OperatorTab = OperatorTab.LIVE_MAP,
    val bases: List<Base> = emptyList(),
    val locations: List<TeamLocationResponse> = emptyList(),
    val baseProgress: List<TeamBaseProgressResponse> = emptyList(),
    val submissions: List<SubmissionResponse> = emptyList(),
    val teams: List<Team> = emptyList(),
    val challenges: List<Challenge> = emptyList(),
    val assignments: List<Assignment> = emptyList(),
    val variables: List<TeamVariable> = emptyList(),
    val teamVariablesIncomplete: Boolean = false,
    val leaderboard: List<LeaderboardEntry> = emptyList(),
    val activity: List<ActivityEvent> = emptyList(),
    val gameTags: List<GameTag> = emptyList(),
    val isLiveRefreshing: Boolean = false,
    val lastSyncedAt: String? = null,
    val notificationSettings: OperatorNotificationSettingsResponse? = null,
    val isLoadingNotificationSettings: Boolean = false,
    val isSavingNotificationSettings: Boolean = false,
    val selectedBase: Base? = null,
    val assignmentSummary: String = "",
    val awaitingNfcWrite: Boolean = false,
    val writeStatus: String? = null,
    val writeSuccess: Boolean? = null,
    val notifications: List<NotificationResponse> = emptyList(),
    val operators: List<OperatorUserResponse> = emptyList(),
    val invites: List<InviteResponse> = emptyList(),
    val myInvites: List<InviteResponse> = emptyList(),
    val errorMessage: String? = null,
    val authExpired: Boolean = false,
    val workspaces: WorkspaceResponse? = null,
    val selectedOrgId: EntityId? = null,
)

@HiltViewModel
class OperatorViewModel @Inject constructor(
    private val gameCrudUseCase: GameCrudUseCase,
    private val baseManagementUseCase: BaseManagementUseCase,
    private val challengeManagementUseCase: ChallengeManagementUseCase,
    private val teamManagementUseCase: TeamManagementUseCase,
    private val variableManagementUseCase: VariableManagementUseCase,
    private val submissionUseCase: SubmissionUseCase,
    private val notificationUseCase: NotificationUseCase,
    private val operatorManagementUseCase: OperatorManagementUseCase,
    private val tagManagementUseCase: TagManagementUseCase,
    private val stageManagementUseCase: StageManagementUseCase,
    private val liveDataUseCase: LiveDataUseCase,
    private val sessionStore: SessionStore,
    private val realtimeClient: MobileRealtimeClient,
    private val nfcService: NfcService,
    private val nfcEventBus: NfcEventBus,
    val okHttpClient: okhttp3.OkHttpClient,
    @ApplicationContext private val context: Context,
) : ViewModel() {
    private val _state = MutableStateFlow(OperatorState())
    val state: StateFlow<OperatorState> = _state.asStateFlow()

    /**
     * Emits once per successful rescue mutation (manual check-in,
     * mark-completed, grant/remove override). The TeamDetailScreen
     * collects this to show a green confirmation snackbar, matching the
     * iOS `TeamDetailView.showRescueToast` behaviour.
     *
     * `extraBufferCapacity = 1` ensures the emission is never dropped if
     * the collector is briefly slow.
     */
    private val _rescueSuccessEvents = MutableSharedFlow<Unit>(extraBufferCapacity = 1)
    val rescueSuccessEvents: SharedFlow<Unit> = _rescueSuccessEvents.asSharedFlow()

    private var pollingJob: Job? = null

    init {
        viewModelScope.launch {
            nfcEventBus.discoveredTags.collectLatest { tag ->
                if (_state.value.awaitingNfcWrite) {
                    writeBaseNfc(tag)
                }
            }
        }
        viewModelScope.launch {
            realtimeClient.events.collectLatest { event ->
                val selectedGameId = _state.value.selectedGame?.id ?: return@collectLatest
                if (event.gameId != null && event.gameId != selectedGameId) return@collectLatest

                when (event.type) {
                    "activity",
                    "submission_status" -> {
                        refreshSelectedGameData()
                        loadLeaderboard()
                        loadActivity()
                    }

                    "location",
                    "notification" -> refreshSelectedGameData()

                    "game_status" -> {
                        loadGames()
                        refreshSelectedGameData()
                        loadLeaderboard()
                        loadActivity()
                    }

                    "game_config" -> {
                        val entity = event.data?.jsonObject?.get("entity")?.jsonPrimitive?.contentOrNull
                        val gameId = _state.value.selectedGame?.id ?: return@collectLatest
                        gameCrudUseCase.invalidateConfigCache(entity ?: "", gameId)
                        loadGameMeta(gameId)
                        refreshSelectedGameData()
                        if (entity == "tags") loadGameTags(gameId)
                    }
                }
            }
        }
    }

    // ── Game CRUD ────────────────────────────────────────────────────────

    fun loadGames() {
        viewModelScope.launch {
            _state.value = _state.value.copy(isLoading = true, errorMessage = null)
            runCatching {
                gameCrudUseCase.loadGames()
            }.onSuccess { games ->
                val selectedId = _state.value.selectedGame?.id
                val updatedSelectedGame = selectedId?.let { id -> games.firstOrNull { it.id == id } }
                _state.value = _state.value.copy(
                    isLoading = false,
                    games = games,
                    selectedGame = updatedSelectedGame ?: _state.value.selectedGame,
                    authExpired = false,
                )
            }.onFailure { err ->
                if (markAuthExpiredIfNeeded(err)) return@onFailure
                _state.value = _state.value.copy(
                    isLoading = false,
                    errorMessage = friendlyError(err),
                )
            }
        }
    }

    fun createGame(name: String, description: String, onSuccess: (Game) -> Unit) {
        viewModelScope.launch {
            _state.value = _state.value.copy(isLoading = true)
            runCatching {
                gameCrudUseCase.createGame(name, description)
            }.onSuccess { game ->
                _state.value = _state.value.copy(isLoading = false, games = _state.value.games + game)
                loadGames()
                onSuccess(game)
            }.onFailure { e ->
                _state.value = _state.value.copy(isLoading = false, errorMessage = friendlyError(e))
            }
        }
    }

    fun importGame(name: String, backup: GameBackup, onSuccess: (Game) -> Unit) {
        viewModelScope.launch {
            _state.value = _state.value.copy(isLoading = true)
            runCatching {
                gameCrudUseCase.importGame(name, backup)
            }.onSuccess { (game, renameError) ->
                _state.value = _state.value.copy(isLoading = false, games = _state.value.games + game)
                loadGames()
                onSuccess(game)
                if (renameError != null) {
                    val saved = context.getString(StringR.string.toast_game_saved)
                    val message = context.getString(StringR.string.error_import_rename)
                    _state.value = _state.value.copy(errorMessage = "$saved: ${game.name}\n$message")
                }
            }.onFailure { e ->
                val message = when (e) {
                    is GameImportException -> e.messageRes
                    is java.io.IOException -> StringR.string.error_network_unavailable
                    else -> StringR.string.error_import_failed
                }
                _state.value = _state.value.copy(isLoading = false, errorMessage = context.getString(message))
            }
        }
    }

    fun updateGameStatus(status: String) {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            runCatching {
                gameCrudUseCase.updateGameStatus(gameId, status)
            }.onSuccess { updatedGame ->
                _state.value = _state.value.copy(selectedGame = updatedGame, authExpired = false)
                loadGames()
            }.onFailure { e ->
                if (markAuthExpiredIfNeeded(e)) return@onFailure
                _state.value = _state.value.copy(errorMessage = friendlyError(e))
            }
        }
    }

    fun updateGame(request: UpdateGameRequest, onSuccess: () -> Unit) {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            runCatching {
                gameCrudUseCase.updateGame(gameId, request)
            }.onSuccess { updatedGame ->
                _state.value = _state.value.copy(selectedGame = updatedGame, authExpired = false)
                loadGames()
                onSuccess()
            }.onFailure { e ->
                if (markAuthExpiredIfNeeded(e)) return@onFailure
                _state.value = _state.value.copy(errorMessage = friendlyError(e))
            }
        }
    }

    fun deleteGame(onSuccess: () -> Unit) {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            runCatching {
                gameCrudUseCase.deleteGame(gameId)
            }.onSuccess {
                clearSelectedGame()
                loadGames()
                onSuccess()
            }.onFailure { e ->
                if (markAuthExpiredIfNeeded(e)) return@onFailure
                _state.value = _state.value.copy(errorMessage = friendlyError(e))
            }
        }
    }

    fun exportGame(onSuccess: (ByteArray) -> Unit) {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            runCatching {
                gameCrudUseCase.exportGame(gameId)
            }.onSuccess { export ->
                _state.value = _state.value.copy(authExpired = false)
                onSuccess(export)
            }.onFailure { err ->
                if (markAuthExpiredIfNeeded(err)) return@onFailure
                _state.value = _state.value.copy(errorMessage = friendlyError(err))
            }
        }
    }

    // ── Game selection & navigation ─────────────────────────────────────

    fun selectGame(game: Game) {
        _state.value = _state.value.copy(selectedGame = game, selectedTab = OperatorTab.LIVE_MAP)
        sessionStore.operatorToken()?.let { token ->
            realtimeClient.connect(gameId = game.id, token = token)
        }
        refreshSelectedGameData()
        loadGameMeta(game.id)
        loadGameTags(game.id)
        loadNotificationSettings()
        startPolling()
    }

    fun clearSelectedGame() {
        pollingJob?.cancel()
        realtimeClient.disconnect()
        _state.value = _state.value.copy(
            selectedGame = null,
            bases = emptyList(),
            locations = emptyList(),
            baseProgress = emptyList(),
            submissions = emptyList(),
            leaderboard = emptyList(),
            activity = emptyList(),
            gameTags = emptyList(),
            notificationSettings = null,
            notifications = emptyList(),
            operators = emptyList(),
            invites = emptyList(),
            selectedBase = null,
            writeStatus = null,
            writeSuccess = null,
        )
    }

    fun setTab(tab: OperatorTab) {
        _state.value = _state.value.copy(selectedTab = tab)
        if (tab == OperatorTab.LIVE_MAP || tab == OperatorTab.SUBMISSIONS || tab == OperatorTab.LIVE) {
            startPolling()
        } else {
            pollingJob?.cancel()
        }
    }

    // ── Live data & polling ─────────────────────────────────────────────

    fun refreshSelectedGameData() {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            runCatching {
                liveDataUseCase.refreshGameData(gameId)
            }.onSuccess { refreshed ->
                val currentSelectedId = _state.value.selectedBase?.id
                val updatedSelected = if (currentSelectedId != null) {
                    refreshed.bases.firstOrNull { it.id == currentSelectedId }
                } else null
                _state.value = _state.value.copy(
                    bases = refreshed.bases,
                    locations = refreshed.locations,
                    baseProgress = refreshed.progress,
                    submissions = refreshed.submissions,
                    selectedBase = updatedSelected ?: _state.value.selectedBase,
                    authExpired = false,
                )
            }.onFailure { err ->
                if (markAuthExpiredIfNeeded(err)) return@onFailure
                _state.value = _state.value.copy(
                    errorMessage = friendlyError(err),
                )
            }
        }
        loadLeaderboard()
        loadActivity()
    }

    fun loadLeaderboard() {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            runCatching { liveDataUseCase.loadLeaderboard(gameId) }
                .onSuccess { entries ->
                    _state.value = _state.value.copy(leaderboard = entries, authExpired = false)
                }
                .onFailure { err ->
                    if (markAuthExpiredIfNeeded(err)) return@onFailure
                }
        }
    }

    fun loadActivity() {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            runCatching { liveDataUseCase.loadActivity(gameId) }
                .onSuccess { events ->
                    _state.value = _state.value.copy(activity = events, authExpired = false)
                }
                .onFailure { err ->
                    if (markAuthExpiredIfNeeded(err)) return@onFailure
                }
        }
    }

    fun refreshLiveData() {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            _state.value = _state.value.copy(isLiveRefreshing = true)
            runCatching {
                val leaderboard = liveDataUseCase.loadLeaderboard(gameId)
                val activity = liveDataUseCase.loadActivity(gameId)
                leaderboard to activity
            }.onSuccess { (leaderboard, activity) ->
                val syncTime = java.time.LocalTime.now()
                    .let { String.format("%02d:%02d", it.hour, it.minute) }
                _state.value = _state.value.copy(
                    leaderboard = leaderboard,
                    activity = activity,
                    isLiveRefreshing = false,
                    lastSyncedAt = syncTime,
                    authExpired = false,
                )
            }.onFailure { err ->
                _state.value = _state.value.copy(isLiveRefreshing = false)
                if (markAuthExpiredIfNeeded(err)) return@onFailure
            }
        }
    }

    private fun loadGameMeta(gameId: String) {
        viewModelScope.launch {
            runCatching { liveDataUseCase.loadGameMeta(gameId) }
                .onSuccess { meta ->
                    _state.value = _state.value.copy(
                        teams = meta.teams,
                        challenges = meta.challenges,
                        assignments = meta.assignments,
                        variables = meta.variables,
                        teamVariablesIncomplete = meta.teamVariablesIncomplete,
                        authExpired = false,
                    )
                }
                .onFailure { e ->
                    if (markAuthExpiredIfNeeded(e)) return@onFailure
                    _state.value = _state.value.copy(errorMessage = friendlyError(e))
                }
        }
    }

    private fun loadGameTags(gameId: String) {
        viewModelScope.launch {
            runCatching { tagManagementUseCase.listTags(gameId) }
                .onSuccess { tags ->
                    _state.value = _state.value.copy(gameTags = tags, authExpired = false)
                }
                .onFailure { e ->
                    if (markAuthExpiredIfNeeded(e)) return@onFailure
                    // Non-fatal — filter bar simply stays hidden when tags can't be loaded
                }
        }
    }

    // ── Submission review ───────────────────────────────────────────────

    fun reviewSubmission(submissionId: String, status: SubmissionStatus, feedback: String?, points: Int? = null) {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            runCatching {
                submissionUseCase.reviewSubmission(
                    gameId = gameId,
                    submissionId = submissionId,
                    status = status,
                    feedback = feedback,
                    points = points,
                )
            }.onSuccess {
                _state.value = _state.value.copy(errorMessage = null, authExpired = false)
                refreshSelectedGameData()
            }.onFailure { err ->
                if (markAuthExpiredIfNeeded(err)) return@onFailure
                _state.value = _state.value.copy(errorMessage = friendlyError(err))
            }
        }
    }

    // ── Notification settings ───────────────────────────────────────────

    fun loadNotificationSettings() {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            _state.value = _state.value.copy(isLoadingNotificationSettings = true)
            runCatching {
                notificationUseCase.loadNotificationSettings(gameId)
            }.onSuccess { settings ->
                _state.value = _state.value.copy(
                    notificationSettings = settings,
                    isLoadingNotificationSettings = false,
                    authExpired = false,
                )
            }.onFailure { err ->
                if (markAuthExpiredIfNeeded(err)) return@onFailure
                _state.value = _state.value.copy(
                    isLoadingNotificationSettings = false,
                    errorMessage = friendlyError(err),
                )
            }
        }
    }

    fun updateNotificationSettings(
        notifyPendingSubmissions: Boolean,
        notifyAllSubmissions: Boolean,
        notifyCheckIns: Boolean,
    ) {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            _state.value = _state.value.copy(isSavingNotificationSettings = true)
            runCatching {
                notificationUseCase.updateNotificationSettings(
                    gameId = gameId,
                    notifyPendingSubmissions = notifyPendingSubmissions,
                    notifyAllSubmissions = notifyAllSubmissions,
                    notifyCheckIns = notifyCheckIns,
                )
            }.onSuccess { settings ->
                _state.value = _state.value.copy(
                    notificationSettings = settings,
                    isSavingNotificationSettings = false,
                    authExpired = false,
                )
            }.onFailure { err ->
                if (markAuthExpiredIfNeeded(err)) return@onFailure
                _state.value = _state.value.copy(
                    isSavingNotificationSettings = false,
                    errorMessage = friendlyError(err),
                )
            }
        }
    }

    // ── Base management ─────────────────────────────────────────────────

    fun selectBase(base: Base) {
        val game = _state.value.selectedGame ?: return
        viewModelScope.launch {
            runCatching {
                val assignments = baseManagementUseCase.loadAssignments(game.id)
                val matching = assignments.filter { it.baseId == base.id }
                when {
                    matching.isEmpty() -> context.getString(StringR.string.label_assignment_random_not_started)
                    matching.any { it.teamId == null } -> context.getString(StringR.string.label_assignment_fixed)
                    else -> context.getString(StringR.string.label_assignment_per_team, matching.size)
                }
            }.onSuccess { summary ->
                _state.value = _state.value.copy(
                    selectedBase = base,
                    assignmentSummary = summary,
                    awaitingNfcWrite = false,
                    writeStatus = null,
                    writeSuccess = null,
                    authExpired = false,
                )
            }.onFailure { err ->
                if (markAuthExpiredIfNeeded(err)) return@onFailure
                _state.value = _state.value.copy(
                    selectedBase = base,
                    assignmentSummary = context.getString(StringR.string.label_status),
                    awaitingNfcWrite = false,
                    writeSuccess = null,
                )
            }
        }
    }

    fun clearSelectedBase() {
        _state.value = _state.value.copy(
            selectedBase = null,
            writeStatus = null,
            writeSuccess = null,
            awaitingNfcWrite = false,
        )
    }

    fun createBase(request: CreateBaseRequest, onSuccess: (Base) -> Unit) {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            runCatching { baseManagementUseCase.createBase(gameId, request) }
                .onSuccess { base ->
                    _state.value = _state.value.copy(bases = _state.value.bases + base)
                    refreshSelectedGameData()
                    loadGameMeta(gameId)
                    onSuccess(base)
                }
                .onFailure { e ->
                    if (markAuthExpiredIfNeeded(e)) return@onFailure
                    _state.value = _state.value.copy(errorMessage = friendlyError(e))
                }
        }
    }

    fun updateBase(baseId: String, request: UpdateBaseRequest, onSuccess: (Base) -> Unit) {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            runCatching { baseManagementUseCase.updateBase(gameId, baseId, request) }
                .onSuccess { base ->
                    _state.value = _state.value.copy(bases = _state.value.bases.map { if (it.id == base.id) base else it })
                    refreshSelectedGameData()
                    loadGameMeta(gameId)
                    onSuccess(base)
                }
                .onFailure { e ->
                    if (markAuthExpiredIfNeeded(e)) return@onFailure
                    _state.value = _state.value.copy(errorMessage = friendlyError(e))
                }
        }
    }

    fun deleteBase(baseId: String, onSuccess: () -> Unit) {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            runCatching { baseManagementUseCase.deleteBase(gameId, baseId) }
                .onSuccess {
                    refreshSelectedGameData()
                    loadGameMeta(gameId)
                    onSuccess()
                }
                .onFailure { e ->
                    if (markAuthExpiredIfNeeded(e)) return@onFailure
                    _state.value = _state.value.copy(errorMessage = friendlyError(e))
                }
        }
    }

    // ── Manual check-in ─────────────────────────────────────────────────

    fun manualCheckIn(teamId: String, baseId: String, onSuccess: () -> Unit, onError: (String) -> Unit) {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            runCatching { baseManagementUseCase.manualCheckIn(gameId, teamId, baseId) }
                .onSuccess {
                    refreshSelectedGameData()
                    _rescueSuccessEvents.tryEmit(Unit)
                    onSuccess()
                }
                .onFailure { e ->
                    if (markAuthExpiredIfNeeded(e)) return@onFailure
                    onError(friendlyError(e))
                }
        }
    }

    // ── NFC write ───────────────────────────────────────────────────────

    fun beginWriteNfc() {
        if (!nfcService.isAvailable()) {
            _state.value = _state.value.copy(
                awaitingNfcWrite = false,
                writeStatus = context.getString(StringR.string.error_nfc_unavailable),
                writeSuccess = false,
            )
            return
        }
        _state.value = _state.value.copy(
            awaitingNfcWrite = true,
            writeStatus = context.getString(StringR.string.hint_nfc_hold_near),
            writeSuccess = null,
        )
    }

    fun cancelWriteNfc() {
        _state.value = _state.value.copy(
            awaitingNfcWrite = false,
            writeStatus = null,
            writeSuccess = null,
        )
    }

    private fun writeBaseNfc(tag: Tag) {
        val game = _state.value.selectedGame ?: return
        val base = _state.value.selectedBase ?: return
        val result = nfcService.writeBaseTag(tag, base.id, base.nfcToken)
        if (result.isSuccess) {
            _state.value = _state.value.copy(
                awaitingNfcWrite = false,
                writeStatus = null,
                writeSuccess = null,
            )
            viewModelScope.launch {
                runCatching {
                    baseManagementUseCase.linkBaseNfc(game.id, base.id)
                }.onSuccess {
                    _state.value = _state.value.copy(
                        writeStatus = context.getString(StringR.string.success_nfc_written),
                        writeSuccess = true,
                        authExpired = false,
                    )
                    refreshSelectedGameData()
                }.onFailure { err ->
                    if (markAuthExpiredIfNeeded(err)) return@onFailure
                    _state.value = _state.value.copy(
                        writeStatus = context.getString(StringR.string.error_nfc_link_failed, friendlyError(err)),
                        writeSuccess = false,
                    )
                }
            }
        } else {
            // Distinguish write-then-verify failures from plain write
            // failures so the operator knows whether to retry or replace
            // the tag. iOS parity: `errors.nfcWriteVerifyFailed`.
            val err = result.exceptionOrNull()
            val verifyFailed = err?.message?.contains("verification failed") == true
            _state.value = _state.value.copy(
                awaitingNfcWrite = false,
                writeStatus = context.getString(
                    if (verifyFailed) StringR.string.nfc_write_verify_failed
                    else StringR.string.error_nfc_write_failed,
                ),
                writeSuccess = false,
            )
        }
    }

    // ── Challenge management ────────────────────────────────────────────

    fun createChallenge(request: CreateChallengeRequest, onSuccess: (Challenge) -> Unit, onError: (String) -> Unit = {}) {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            runCatching { challengeManagementUseCase.createChallenge(gameId, request) }
                .onSuccess { challenge ->
                    _state.value = _state.value.copy(challenges = _state.value.challenges + challenge)
                    refreshSelectedGameData()
                    loadGameMeta(gameId)
                    onSuccess(challenge)
                }
                .onFailure { e ->
                    if (markAuthExpiredIfNeeded(e)) return@onFailure
                    val msg = friendlyError(e)
                    _state.value = _state.value.copy(errorMessage = msg)
                    onError(msg)
                }
        }
    }

    fun updateChallenge(challengeId: String, request: UpdateChallengeRequest, onSuccess: (Challenge) -> Unit, onError: (String) -> Unit = {}) {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            runCatching { challengeManagementUseCase.updateChallenge(gameId, challengeId, request) }
                .onSuccess { challenge ->
                    _state.value = _state.value.copy(challenges = _state.value.challenges.map { if (it.id == challenge.id) challenge else it })
                    refreshSelectedGameData()
                    loadGameMeta(gameId)
                    onSuccess(challenge)
                }
                .onFailure { e ->
                    if (markAuthExpiredIfNeeded(e)) return@onFailure
                    val msg = friendlyError(e)
                    _state.value = _state.value.copy(errorMessage = msg)
                    onError(msg)
                }
        }
    }

    fun deleteChallenge(challengeId: String, onSuccess: () -> Unit, onError: (String) -> Unit = {}) {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            runCatching { challengeManagementUseCase.deleteChallenge(gameId, challengeId) }
                .onSuccess {
                    refreshSelectedGameData()
                    loadGameMeta(gameId)
                    onSuccess()
                }
                .onFailure { e ->
                    if (markAuthExpiredIfNeeded(e)) return@onFailure
                    val msg = friendlyError(e)
                    _state.value = _state.value.copy(errorMessage = msg)
                    onError(msg)
                }
        }
    }

    // ── Team management ─────────────────────────────────────────────────

    fun createTeam(name: String, color: String, onSuccess: (Team) -> Unit) {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            runCatching {
                teamManagementUseCase.createTeam(gameId, name, color)
            }.onSuccess { team ->
                _state.value = _state.value.copy(teams = _state.value.teams + team)
                loadGameMeta(gameId)
                onSuccess(team)
            }.onFailure { e ->
                if (markAuthExpiredIfNeeded(e)) return@onFailure
                _state.value = _state.value.copy(errorMessage = friendlyError(e))
            }
        }
    }

    fun updateTeam(teamId: String, request: UpdateTeamRequest, onSuccess: () -> Unit) {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            runCatching { teamManagementUseCase.updateTeam(gameId, teamId, request) }
                .onSuccess { loadGameMeta(gameId); onSuccess() }
                .onFailure { e ->
                    if (markAuthExpiredIfNeeded(e)) return@onFailure
                    _state.value = _state.value.copy(errorMessage = friendlyError(e))
                }
        }
    }

    fun deleteTeam(teamId: String, onSuccess: () -> Unit) {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            runCatching { teamManagementUseCase.deleteTeam(gameId, teamId) }
                .onSuccess { loadGameMeta(gameId); onSuccess() }
                .onFailure { e ->
                    if (markAuthExpiredIfNeeded(e)) return@onFailure
                    _state.value = _state.value.copy(errorMessage = friendlyError(e))
                }
        }
    }

    // ── Assignment management ────────────────────────────────────────────

    fun createAssignment(request: CreateAssignmentRequest, onSuccess: (Assignment) -> Unit, onError: (String) -> Unit = {}) {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            runCatching { teamManagementUseCase.createAssignment(gameId, request) }
                .onSuccess { assignment ->
                    _state.value = _state.value.copy(assignments = _state.value.assignments + assignment)
                    onSuccess(assignment)
                }
                .onFailure { e ->
                    if (markAuthExpiredIfNeeded(e)) return@onFailure
                    val msg = friendlyError(e)
                    _state.value = _state.value.copy(errorMessage = msg)
                    onError(msg)
                }
        }
    }

    fun deleteAssignment(assignmentId: String, onSuccess: () -> Unit) {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            runCatching { teamManagementUseCase.deleteAssignment(gameId, assignmentId) }
                .onSuccess {
                    _state.value = _state.value.copy(
                        assignments = _state.value.assignments.filter { it.id != assignmentId }
                    )
                    onSuccess()
                }
                .onFailure { e ->
                    if (markAuthExpiredIfNeeded(e)) return@onFailure
                    _state.value = _state.value.copy(errorMessage = friendlyError(e))
                }
        }
    }

    fun loadTeamPlayers(teamId: String, onSuccess: (List<PlayerResponse>) -> Unit) {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            runCatching { teamManagementUseCase.loadTeamPlayers(gameId, teamId) }
                .onSuccess(onSuccess)
                .onFailure { err ->
                    _state.value = _state.value.copy(errorMessage = friendlyError(err))
                }
        }
    }

    fun removePlayer(teamId: String, playerId: String, onSuccess: () -> Unit) {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            runCatching { teamManagementUseCase.removePlayer(gameId, teamId, playerId) }
                .onSuccess { onSuccess() }
                .onFailure { e ->
                    if (markAuthExpiredIfNeeded(e)) return@onFailure
                    _state.value = _state.value.copy(errorMessage = friendlyError(e))
                }
        }
    }

    // ── Rescue actions ──────────────────────────────────────────────────

    fun loadUnlockOverrides(teamId: String, onSuccess: (List<BaseUnlockOverrideResponse>) -> Unit) {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            runCatching { teamManagementUseCase.listUnlockOverrides(gameId, teamId) }
                .onSuccess(onSuccess)
                .onFailure { e ->
                    if (markAuthExpiredIfNeeded(e)) return@onFailure
                    _state.value = _state.value.copy(errorMessage = friendlyError(e))
                }
        }
    }

    fun markCompleted(
        teamId: String,
        baseId: String,
        request: MarkCompletedRequest,
        onSuccess: () -> Unit,
    ) {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            runCatching { teamManagementUseCase.markCompleted(gameId, teamId, baseId, request) }
                .onSuccess {
                    _rescueSuccessEvents.tryEmit(Unit)
                    onSuccess()
                }
                .onFailure { e ->
                    if (markAuthExpiredIfNeeded(e)) return@onFailure
                    _state.value = _state.value.copy(errorMessage = friendlyError(e))
                }
        }
    }

    fun grantUnlockOverride(
        teamId: String,
        baseId: String,
        reason: String?,
        onSuccess: (BaseUnlockOverrideResponse) -> Unit,
    ) {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            runCatching {
                teamManagementUseCase.createUnlockOverride(gameId, teamId, baseId, UnlockOverrideRequest(reason = reason))
            }
                .onSuccess { response ->
                    _rescueSuccessEvents.tryEmit(Unit)
                    onSuccess(response)
                }
                .onFailure { e ->
                    if (markAuthExpiredIfNeeded(e)) return@onFailure
                    _state.value = _state.value.copy(errorMessage = friendlyError(e))
                }
        }
    }

    fun removeUnlockOverride(
        teamId: String,
        baseId: String,
        onSuccess: () -> Unit,
    ) {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            runCatching { teamManagementUseCase.removeUnlockOverride(gameId, teamId, baseId) }
                .onSuccess {
                    _rescueSuccessEvents.tryEmit(Unit)
                    onSuccess()
                }
                .onFailure { e ->
                    if (markAuthExpiredIfNeeded(e)) return@onFailure
                    _state.value = _state.value.copy(errorMessage = friendlyError(e))
                }
        }
    }

    // ── Variable management ─────────────────────────────────────────────

    fun createVariable(variableName: String) {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            runCatching {
                variableManagementUseCase.createVariable(gameId, variableName, _state.value.variables)
            }.onSuccess { variables ->
                _state.value = _state.value.copy(variables = variables)
            }.onFailure { e ->
                if (markAuthExpiredIfNeeded(e)) return@onFailure
                _state.value = _state.value.copy(errorMessage = friendlyError(e))
            }
        }
    }

    fun deleteVariable(variableKey: String) {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            runCatching {
                variableManagementUseCase.deleteVariable(gameId, variableKey, _state.value.variables)
            }.onSuccess { variables ->
                _state.value = _state.value.copy(variables = variables)
            }.onFailure { e ->
                if (markAuthExpiredIfNeeded(e)) return@onFailure
                _state.value = _state.value.copy(errorMessage = friendlyError(e))
            }
        }
    }

    fun saveTeamVariableValue(variableKey: String, teamId: String, value: String) {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            runCatching {
                variableManagementUseCase.saveTeamVariableValue(
                    gameId, variableKey, teamId, value, _state.value.variables,
                )
            }.onSuccess { variables ->
                _state.value = _state.value.copy(variables = variables)
            }.onFailure { err ->
                _state.value = _state.value.copy(errorMessage = friendlyError(err))
            }
        }
    }

    suspend fun loadChallengeVariables(challengeId: String): List<TeamVariable> {
        val gameId = _state.value.selectedGame?.id ?: return emptyList()
        return runCatching {
            variableManagementUseCase.loadChallengeVariables(gameId, challengeId)
        }.getOrElse { emptyList() }
    }

    suspend fun saveChallengeVariablesList(
        challengeId: String,
        variables: List<TeamVariable>,
    ): List<TeamVariable> {
        val gameId = _state.value.selectedGame?.id
            ?: throw IllegalStateException("No game selected")
        return variableManagementUseCase.saveChallengeVariables(gameId, challengeId, variables)
    }

    suspend fun saveGameVariablesList(variables: List<TeamVariable>): List<TeamVariable> {
        val gameId = _state.value.selectedGame?.id
            ?: throw IllegalStateException("No game selected")
        val result = variableManagementUseCase.saveGameVariables(gameId, variables)
        _state.value = _state.value.copy(variables = result)
        return result
    }

    // ── Notifications ───────────────────────────────────────────────────

    fun loadNotifications() {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            runCatching {
                notificationUseCase.loadNotifications(gameId)
            }.onSuccess { list ->
                _state.value = _state.value.copy(notifications = list, authExpired = false)
            }.onFailure { err ->
                if (markAuthExpiredIfNeeded(err)) return@onFailure
                _state.value = _state.value.copy(errorMessage = friendlyError(err))
            }
        }
    }

    fun sendNotification(message: String, targetTeamId: String?, onSuccess: () -> Unit) {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            runCatching {
                notificationUseCase.sendNotification(gameId, message, targetTeamId)
            }.onSuccess {
                _state.value = _state.value.copy(authExpired = false)
                loadNotifications()
                onSuccess()
            }.onFailure { err ->
                if (markAuthExpiredIfNeeded(err)) return@onFailure
                _state.value = _state.value.copy(errorMessage = friendlyError(err))
            }
        }
    }

    // ── Operator management ─────────────────────────────────────────────

    fun loadOperators() {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            runCatching {
                operatorManagementUseCase.loadOperators(gameId)
            }.onSuccess { (ops, inv) ->
                _state.value = _state.value.copy(operators = ops, invites = inv, authExpired = false)
            }.onFailure { err ->
                if (markAuthExpiredIfNeeded(err)) return@onFailure
                _state.value = _state.value.copy(errorMessage = friendlyError(err))
            }
        }
    }

    fun removeOperator(userId: String) {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            try {
                operatorManagementUseCase.removeOperator(gameId, userId)
                _state.value = _state.value.copy(authExpired = false)
                loadOperators()
            } catch (err: Exception) {
                if (markAuthExpiredIfNeeded(err)) return@launch
                _state.value = _state.value.copy(errorMessage = friendlyError(err))
            }
        }
    }

    fun inviteOperator(email: String, onSuccess: () -> Unit) {
        val gameId = _state.value.selectedGame?.id ?: return
        viewModelScope.launch {
            runCatching {
                operatorManagementUseCase.inviteOperator(email, gameId)
            }.onSuccess {
                _state.value = _state.value.copy(authExpired = false)
                loadOperators()
                onSuccess()
            }.onFailure { err ->
                if (markAuthExpiredIfNeeded(err)) return@onFailure
                _state.value = _state.value.copy(errorMessage = friendlyError(err))
            }
        }
    }

    fun revokeInvite(inviteId: String) {
        viewModelScope.launch {
            runCatching {
                operatorManagementUseCase.revokeInvite(inviteId)
            }.onSuccess {
                _state.value = _state.value.copy(authExpired = false)
                loadOperators()
            }.onFailure { err ->
                if (markAuthExpiredIfNeeded(err)) return@onFailure
                _state.value = _state.value.copy(errorMessage = friendlyError(err))
            }
        }
    }

    fun loadMyInvites() {
        viewModelScope.launch {
            runCatching {
                operatorManagementUseCase.getMyInvites()
            }.onSuccess { invites ->
                _state.value = _state.value.copy(myInvites = invites)
            }.onFailure { /* ignore silently for polling */ }
        }
    }

    fun acceptInvite(inviteId: String) {
        viewModelScope.launch {
            runCatching {
                operatorManagementUseCase.acceptInvite(inviteId)
            }.onSuccess {
                loadMyInvites()
                loadGames()
            }.onFailure { err ->
                if (markAuthExpiredIfNeeded(err)) return@onFailure
                _state.value = _state.value.copy(errorMessage = friendlyError(err))
            }
        }
    }

    // ── Workspace & Organizations ────────────────────────────────────────

    fun loadWorkspaces() {
        viewModelScope.launch {
            runCatching {
                operatorManagementUseCase.getWorkspaces()
            }.onSuccess { workspaces ->
                _state.value = _state.value.copy(workspaces = workspaces)
            }.onFailure { /* non-critical: workspace sidebar is best-effort */ }
        }
    }

    fun selectOrg(orgId: EntityId?) {
        _state.value = _state.value.copy(selectedOrgId = orgId)
    }

    suspend fun getOrgMembers(orgId: EntityId): List<OrgMemberResponse> =
        operatorManagementUseCase.getOrgMembers(orgId)

    suspend fun inviteOrgMember(orgId: EntityId, email: String): OrgMemberResponse =
        operatorManagementUseCase.inviteOrgMember(orgId, email)

    suspend fun removeOrgMember(orgId: EntityId, userId: EntityId) =
        operatorManagementUseCase.removeOrgMember(orgId, userId)

    suspend fun updateMemberPermissions(orgId: EntityId, userId: EntityId, permissions: Int): OrgMemberResponse =
        operatorManagementUseCase.updateMemberPermissions(orgId, userId, permissions)

    // ── Tag management ──────────────────────────────────────────────────

    suspend fun listTags(gameId: String): List<GameTag> =
        tagManagementUseCase.listTags(gameId)

    suspend fun createTag(gameId: String, request: CreateTagRequest): GameTag =
        tagManagementUseCase.createTag(gameId, request)

    suspend fun updateTag(gameId: String, tagId: String, request: UpdateTagRequest): GameTag =
        tagManagementUseCase.updateTag(gameId, tagId, request)

    suspend fun deleteTag(gameId: String, tagId: String) =
        tagManagementUseCase.deleteTag(gameId, tagId)

    // ── Stage management ─────────────────────────────────────────────────

    suspend fun getStages(gameId: String): List<Stage> =
        stageManagementUseCase.getStages(gameId)

    suspend fun createStage(gameId: String, request: CreateStageRequest): Stage =
        stageManagementUseCase.createStage(gameId, request)

    suspend fun updateStage(gameId: String, stageId: String, request: UpdateStageRequest): Stage =
        stageManagementUseCase.updateStage(gameId, stageId, request)

    suspend fun deleteStage(gameId: String, stageId: String) =
        stageManagementUseCase.deleteStage(gameId, stageId)

    // ── Utilities ───────────────────────────────────────────────────────

    fun currentOperatorUserId(): String? {
        return (sessionStore.authType() as? AuthType.Operator)?.userId
    }

    fun clearError() {
        _state.value = _state.value.copy(errorMessage = null)
    }

    fun clearAuthExpired() {
        _state.value = _state.value.copy(authExpired = false)
    }

    private fun friendlyError(err: Throwable): String {
        if (ApiErrorParser.isNetworkError(err))
            return context.getString(StringR.string.error_network_unavailable)
        val code = ApiErrorParser.extractCode(err)
        val codeStringRes = when (code) {
            "MARK_COMPLETED_REQUIRES_CHECKIN" -> StringR.string.error_mark_completed_requires_checkin
            "MARK_COMPLETED_ALREADY_COMPLETED" -> StringR.string.error_mark_completed_already_completed
            "MANUAL_CHECKIN_ALREADY_CHECKED_IN" -> StringR.string.error_manual_checkin_already_checked_in
            "UNLOCK_OVERRIDE_ALREADY_EXISTS" -> StringR.string.error_unlock_override_already_exists
            "UNLOCK_OVERRIDE_NOT_FOUND" -> StringR.string.error_unlock_override_not_found
            "TAG_LABEL_DUPLICATE" -> StringR.string.error_tag_label_duplicate
            "TAG_CAP_EXCEEDED" -> StringR.string.error_tag_cap_exceeded
            "TAG_IN_USE" -> StringR.string.error_tag_in_use
            else -> null
        }
        return if (codeStringRes != null) context.getString(codeStringRes)
        else ApiErrorParser.extractMessage(err)
    }

    private fun startPolling() {
        pollingJob?.cancel()
        pollingJob = viewModelScope.launch {
            while (true) {
                if (realtimeClient.connectionState.value !is RealtimeConnectionState.Connected) {
                    refreshSelectedGameData()
                }
                delay(20_000L)
            }
        }
    }

    private fun markAuthExpiredIfNeeded(err: Throwable): Boolean {
        if (!ApiErrorParser.isAuthExpired(err)) return false
        realtimeClient.disconnect()
        _state.value = _state.value.copy(
            isLoading = false,
            awaitingNfcWrite = false,
            errorMessage = null,
            authExpired = true,
        )
        return true
    }
}
