package com.prayer.pointfinder.core.data.repo

import android.content.Context
import android.content.SharedPreferences
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.prayer.pointfinder.core.model.AuthType
import com.prayer.pointfinder.core.model.GameStatus
import com.prayer.pointfinder.core.model.OperatorAuthResponse
import com.prayer.pointfinder.core.model.PlayerAuthResponse
import com.prayer.pointfinder.core.network.AuthTokenProvider
import com.prayer.pointfinder.core.network.ParticipationChangedException
import com.prayer.pointfinder.core.network.participation
import dagger.hilt.android.qualifiers.ApplicationContext
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

private val Context.sessionDataStore by preferencesDataStore(name = "companion_session")

@Singleton
class SessionStore internal constructor(
    private val context: Context,
    private val securePrefs: SharedPreferences,
) : AuthTokenProvider {

    /**
     * In-memory cache of the current auth type.
     * Avoids runBlocking on the OkHttp interceptor hot path.
     * Updated by savePlayerSession / saveOperatorSession / clearSession.
     */
    @Volatile
    private var cachedAuthType: AuthType? = null
    private val sessionLock = Mutex()

    @Inject constructor(@ApplicationContext context: Context) : this(context, EncryptedSharedPreferences.create(
        context,
        "companion_tokens",
        MasterKey.Builder(context).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build(),
        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
        EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
    ))

    suspend fun savePlayerSession(response: PlayerAuthResponse) = sessionLock.withLock {
        val previousKey = context.sessionDataStore.data.first()[PLAYER_TOKEN_KEY] ?: KEY_PLAYER_TOKEN
        val tokenKey = "${KEY_PLAYER_TOKEN}_${UUID.randomUUID()}"
        securePrefs.edit().remove(previousKey).putString(tokenKey, response.token).apply()
        context.sessionDataStore.edit { prefs ->
            prefs[PLAYER_TOKEN_KEY] = tokenKey
            prefs.remove(REJECTED_KEY)
            prefs.remove(PLAYER_RECOVERY)
            prefs[AUTH_TYPE] = AUTH_PLAYER
            prefs[PLAYER_ID] = response.player.id
            prefs[TEAM_ID] = response.team.id
            prefs[GAME_ID] = response.game.id
            prefs[DISPLAY_NAME] = response.player.displayName
            prefs[GAME_NAME] = response.game.name
            prefs[TEAM_NAME] = response.team.name
            prefs[TEAM_COLOR] = response.team.color
            prefs[GAME_STATUS] = response.game.status.name.lowercase()
            response.game.tileSource?.let { prefs[TILE_SOURCE] = it }
        }
        cachedAuthType = readAuthType()
    }

    suspend fun saveOperatorSession(response: OperatorAuthResponse) = sessionLock.withLock {
        securePrefs.edit()
            .putString(KEY_OPERATOR_ACCESS, response.accessToken)
            .putString(KEY_OPERATOR_REFRESH, response.refreshToken)
            .apply()
        context.sessionDataStore.edit { prefs ->
            prefs.remove(REJECTED_KEY)
            prefs.remove(PLAYER_RECOVERY)
            prefs[AUTH_TYPE] = AUTH_OPERATOR
            prefs[OPERATOR_ID] = response.user.id
            prefs[OPERATOR_NAME] = response.user.name
        }
        cachedAuthType = readAuthType()
    }

    suspend fun updateOperatorTokens(accessToken: String, refreshToken: String, userId: String) = sessionLock.withLock {
        securePrefs.edit()
            .putString(KEY_OPERATOR_ACCESS, accessToken)
            .putString(KEY_OPERATOR_REFRESH, refreshToken)
            .apply()
        context.sessionDataStore.edit { prefs ->
            prefs.remove(REJECTED_KEY)
            prefs.remove(PLAYER_RECOVERY)
            prefs[AUTH_TYPE] = AUTH_OPERATOR
            prefs[OPERATOR_ID] = userId
        }
        cachedAuthType = readAuthType()
    }

    private fun matches(expected: AuthType.Player): Boolean {
        val current = authType() as? AuthType.Player ?: return false
        return current.token == expected.token && current.participation == expected.participation
    }

    suspend fun <T> withPlayer(expected: AuthType.Player, block: suspend () -> T): T = sessionLock.withLock {
        if (!matches(expected)) throw ParticipationChangedException()
        block()
    }

    suspend fun markRejected(player: AuthType.Player) = sessionLock.withLock {
        if (matches(player)) context.sessionDataStore.edit { it[REJECTED_KEY] = it[PLAYER_TOKEN_KEY] ?: KEY_PLAYER_TOKEN }
    }

    val rejectedPlayerToken = context.sessionDataStore.data.map { prefs ->
        prefs[REJECTED_KEY]?.let { securePrefs.getString(it, null) }
    }.distinctUntilChanged()

    suspend fun needsPlayerRecovery() = context.sessionDataStore.data.first()[PLAYER_RECOVERY] != null

    suspend fun expirePlayer(player: AuthType.Player) = withPlayer(player) { clearLocked(true) }

    suspend fun departPlayer(player: AuthType.Player, discard: suspend () -> Unit, remote: suspend () -> Unit = {}) = withPlayer(player) {
        context.sessionDataStore.edit { it[DEPARTING_KEY] = it[PLAYER_TOKEN_KEY] ?: KEY_PLAYER_TOKEN }
        try {
            remote()
        } catch (cancelled: kotlinx.coroutines.CancellationException) {
            throw cancelled
        } catch (err: Exception) {
            context.sessionDataStore.edit { it.remove(DEPARTING_KEY) }
            throw err
        }
        discard()
        clearLocked(false)
    }

    suspend fun resumeDeparture(discard: suspend (AuthType.Player) -> Unit) = sessionLock.withLock {
        val prefs = context.sessionDataStore.data.first()
        if (prefs[DEPARTING_KEY] != (prefs[PLAYER_TOKEN_KEY] ?: KEY_PLAYER_TOKEN)) return@withLock
        val player = readAuthType() as? AuthType.Player ?: return@withLock
        discard(player)
        clearLocked(false)
    }

    suspend fun clearSession() = sessionLock.withLock { clearLocked(false) }

    private suspend fun clearLocked(expiredPlayer: Boolean) {
        cachedAuthType = AuthType.None
        context.sessionDataStore.edit { prefs ->
            val language = prefs[PREFERRED_LANGUAGE]
            val theme = prefs[PREFERRED_THEME]
            prefs.clear()
            language?.let { prefs[PREFERRED_LANGUAGE] = it }
            theme?.let { prefs[PREFERRED_THEME] = it }
            if (expiredPlayer) prefs[PLAYER_RECOVERY] = "true"
        }
        securePrefs.edit().clear().apply()
    }

    suspend fun currentAuthType(): AuthType = sessionLock.withLock {
        readAuthType().also { cachedAuthType = it }
    }

    private suspend fun readAuthType(): AuthType {
        val prefs = context.sessionDataStore.data.first()
        return when (prefs[AUTH_TYPE]) {
            AUTH_PLAYER -> {
                val token = securePrefs.getString(prefs[PLAYER_TOKEN_KEY] ?: KEY_PLAYER_TOKEN, null)
                val playerId = prefs[PLAYER_ID]
                val teamId = prefs[TEAM_ID]
                val gameId = prefs[GAME_ID]
                if (token.isNullOrBlank() || playerId.isNullOrBlank() || teamId.isNullOrBlank() || gameId.isNullOrBlank()) {
                    AuthType.None
                } else {
                    AuthType.Player(
                        token = token,
                        playerId = playerId,
                        teamId = teamId,
                        gameId = gameId,
                        displayName = prefs[DISPLAY_NAME].orEmpty(),
                        gameName = prefs[GAME_NAME],
                        teamName = prefs[TEAM_NAME],
                        teamColor = prefs[TEAM_COLOR],
                        gameStatus = prefs[GAME_STATUS]?.let { runCatching { GameStatus.valueOf(it.uppercase()) }.getOrNull() },
                        tileSource = prefs[TILE_SOURCE],
                    )
                }
            }

            AUTH_OPERATOR -> {
                val accessToken = securePrefs.getString(KEY_OPERATOR_ACCESS, null)
                val refreshToken = securePrefs.getString(KEY_OPERATOR_REFRESH, null)
                val userId = prefs[OPERATOR_ID]
                if (accessToken.isNullOrBlank() || refreshToken.isNullOrBlank() || userId.isNullOrBlank()) {
                    AuthType.None
                } else {
                    AuthType.Operator(
                        accessToken = accessToken,
                        refreshToken = refreshToken,
                        userId = userId,
                        userName = prefs[OPERATOR_NAME].orEmpty(),
                    )
                }
            }

            else -> AuthType.None
        }
    }

    suspend fun updateGameStatus(status: GameStatus) = sessionLock.withLock {
        context.sessionDataStore.edit { prefs ->
            prefs[GAME_STATUS] = status.name.lowercase()
        }
        cachedAuthType = readAuthType()
    }

    suspend fun setPreferredLanguage(languageCode: String) {
        context.sessionDataStore.edit { prefs ->
            prefs[PREFERRED_LANGUAGE] = languageCode
        }
    }

    suspend fun preferredLanguage(): String? {
        return context.sessionDataStore.data.first()[PREFERRED_LANGUAGE]
    }

    suspend fun setPreferredTheme(mode: String) {
        context.sessionDataStore.edit { prefs ->
            prefs[PREFERRED_THEME] = mode
        }
    }

    suspend fun preferredTheme(): String? {
        return context.sessionDataStore.data.first()[PREFERRED_THEME]
    }

    suspend fun isPermissionDisclosureSeen(): Boolean {
        return context.sessionDataStore.data.first()[PERMISSION_DISCLOSURE_SEEN] == "true"
    }

    suspend fun setPermissionDisclosureSeen() {
        context.sessionDataStore.edit { prefs ->
            prefs[PERMISSION_DISCLOSURE_SEEN] = "true"
        }
    }

    override fun currentToken(): String? {
        return when (val auth = authType()) {
            is AuthType.Player -> auth.token
            is AuthType.Operator -> securePrefs.getString(KEY_OPERATOR_ACCESS, null)
            AuthType.None -> null
        }
    }

    fun currentRefreshToken(): String? = securePrefs.getString(KEY_OPERATOR_REFRESH, null)

    override fun authType(): AuthType {
        // Return cached value to avoid blocking the OkHttp thread.
        // The cache is populated by save/clear/restore calls on the main coroutine.
        return cachedAuthType ?: AuthType.None
    }

    fun operatorToken(): String? = securePrefs.getString(KEY_OPERATOR_ACCESS, null)

    companion object {
        private const val KEY_PLAYER_TOKEN = "player_token"
        private const val KEY_OPERATOR_ACCESS = "operator_access_token"
        private const val KEY_OPERATOR_REFRESH = "operator_refresh_token"

        private const val AUTH_PLAYER = "player"
        private const val AUTH_OPERATOR = "operator"

        private val DEPARTING_KEY = stringPreferencesKey("departing_player_token_key")
        private val REJECTED_KEY = stringPreferencesKey("rejected_player_token_key")
        private val PLAYER_RECOVERY = stringPreferencesKey("player_recovery")
        private val AUTH_TYPE = stringPreferencesKey("auth_type")
        private val PLAYER_ID = stringPreferencesKey("player_id")
        private val PLAYER_TOKEN_KEY = stringPreferencesKey("player_token_key")
        private val TEAM_ID = stringPreferencesKey("team_id")
        private val GAME_ID = stringPreferencesKey("game_id")
        private val DISPLAY_NAME = stringPreferencesKey("display_name")
        private val GAME_NAME = stringPreferencesKey("game_name")
        private val TEAM_NAME = stringPreferencesKey("team_name")
        private val TEAM_COLOR = stringPreferencesKey("team_color")
        private val GAME_STATUS = stringPreferencesKey("game_status")
        private val OPERATOR_ID = stringPreferencesKey("operator_id")
        private val OPERATOR_NAME = stringPreferencesKey("operator_name")
        private val PREFERRED_LANGUAGE = stringPreferencesKey("preferred_language")
        private val TILE_SOURCE = stringPreferencesKey("tile_source")
        private val PREFERRED_THEME = stringPreferencesKey("preferred_theme")
        private val PERMISSION_DISCLOSURE_SEEN = stringPreferencesKey("permission_disclosure_seen")
    }
}
