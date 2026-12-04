package com.prayer.pointfinder.core.data.repo

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import com.prayer.pointfinder.core.data.local.CachedChallengeEntity
import com.prayer.pointfinder.core.data.local.CompanionDatabase
import com.prayer.pointfinder.core.data.local.PendingActionEntity
import com.prayer.pointfinder.core.data.local.toBaseProgress
import com.prayer.pointfinder.core.data.local.toCached
import com.prayer.pointfinder.core.data.local.toChallengeInfo
import com.prayer.pointfinder.core.model.AuthType
import com.prayer.pointfinder.core.model.BaseProgress
import com.prayer.pointfinder.core.model.BaseStatus
import com.prayer.pointfinder.core.model.CheckInRequest
import com.prayer.pointfinder.core.model.CheckInResponse
import com.prayer.pointfinder.core.model.GameDataResponse
import com.prayer.pointfinder.core.model.GameStatus
import com.prayer.pointfinder.core.model.PendingMediaItem
import com.prayer.pointfinder.core.model.PlayerSnapshotResponse
import com.prayer.pointfinder.core.model.PlayerSubmissionRequest
import com.prayer.pointfinder.core.model.SubmissionResponse
import com.prayer.pointfinder.core.model.SubmissionStatus
import com.prayer.pointfinder.core.model.UploadSessionInitRequest
import com.prayer.pointfinder.core.model.UploadSessionResponse
import com.prayer.pointfinder.core.network.CompanionApi
import com.prayer.pointfinder.core.network.PlayerSessionGuard
import com.prayer.pointfinder.core.network.ParticipationChangedException
import com.prayer.pointfinder.core.network.participation
import dagger.hilt.android.qualifiers.ApplicationContext
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.util.UUID
import java.util.concurrent.atomic.AtomicLong
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.withContext
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import retrofit2.HttpException

/**
 * Thrown when the offline queue cannot accept another item because it
 * has reached [PlayerRepository.MAX_PENDING_ACTIONS]. iOS parity:
 * surfaces `errors.offlineQueueFull` so the user sees an actionable
 * error instead of silently losing the action.
 */
class OfflineQueueFullException : Exception("Offline queue is full")

data class CheckInResult(
    val response: CheckInResponse,
    val queued: Boolean,
)

data class ProgressResult(
    val progress: List<BaseProgress>,
    val gameStatus: GameStatus?,
)

data class SubmitResult(
    val response: SubmissionResponse,
    val queued: Boolean,
)

enum class QueueSyncResult { Finished, AwaitingSession, CredentialsRejected, Retry }

private enum class ActionSyncOutcome { Synced, Retry, NeedsReselect, PermanentFailure }

internal fun completedUploadFileUrl(session: UploadSessionResponse): String? {
    if (session.status != "completed") return null
    val fileUrl = session.fileUrl ?: return null
    return fileUrl.takeIf { it.isNotBlank() }
}

@Singleton
class PlayerRepository @Inject constructor(
    private val api: CompanionApi,
    private val db: CompanionDatabase,
    @ApplicationContext private val context: Context,
    private val sessions: SessionStore? = null,
) {
    private val syncMutex = Mutex()
    private val queueMutex = Mutex()
    private val discardEpoch = AtomicLong()
    private val cleanup by lazy { QueueMediaCleanup(db.pendingActionDao(), context) }

    private suspend fun <T> admit(auth: AuthType.Player, epoch: Long, block: suspend () -> T): T {
        val commit: suspend () -> T = {
            queueMutex.withLock {
                if (epoch != discardEpoch.get()) throw ParticipationChangedException()
                block()
            }
        }
        val store = sessions ?: return commit()
        return store.withPlayer(auth, commit)
    }

    fun hasQuarantine(): Flow<Boolean> = db.pendingActionDao().hasQuarantine()

    suspend fun finishCleanup() = queueMutex.withLock { cleanup.finishJournal() }


    /** In-memory cache of the last fetched game data for offline unlock logic. */
    @Volatile
    private var lastGameData: GameDataResponse? = null

    fun pendingCountFlow(auth: AuthType.Player): Flow<Int> =
        db.pendingActionDao().pendingCountFlow(auth.gameId, auth.teamId, auth.playerId)

    // Audit 11.2: expose permanently failed count as a reactive flow
    fun failedCountFlow(auth: AuthType.Player): Flow<Int> =
        db.pendingActionDao().failedCountFlow(auth.gameId, auth.teamId, auth.playerId)

    suspend fun loadProgress(auth: AuthType.Player, online: Boolean): ProgressResult {
        if (online) {
            try {
                val gameData = api.getGameData(auth.gameId)
                lastGameData = gameData
                db.progressDao().deleteForGame(auth.gameId)
                db.progressDao().upsertAll(gameData.progress.map { it.toCached(auth.gameId) })
                cacheGameChallenges(auth, gameData)
                return ProgressResult(
                    progress = gameData.progress,
                    gameStatus = gameData.gameStatus ?: auth.gameStatus,
                )
            } catch (e: HttpException) {
                // Rethrow auth errors (401/403)
                if (e.code() == 401 || e.code() == 403) {
                    throw e
                }
                // For other HTTP errors, fall back to cache
            } catch (_: IOException) {
                // Fall back to cache for network errors
            }
        }
        return ProgressResult(
            progress = db.progressDao().progressForGame(auth.gameId).map { it.toBaseProgress() },
            gameStatus = auth.gameStatus,
        )
    }

    /**
     * Fetches the canonical state snapshot from the backend and replaces
     * the cached progress with the server's authoritative answer.
     *
     * This is the recovery call wired to app foreground, realtime reconnect,
     * and network restoration. It deliberately does NOT update the cached
     * challenges/assignments (`GameDataResponse`) — those are a heavier
     * initial load via [loadProgress]. The snapshot only carries the
     * dynamic state the pilot showed was going stale: game status, team
     * info, progress, and recent submissions.
     *
     * Failure-tolerant: IOException and HttpException are rethrown so
     * callers can decide whether to surface errors or swallow them (the
     * ViewModel layer swallows them for this path — snapshot refresh is a
     * background recovery mechanism, not a user-visible operation).
     *
     * Returns null only if the call was made with stale auth and the
     * backend returned an unrecoverable auth error that the caller should
     * treat as "session expired".
     */
    suspend fun refreshFromSnapshot(auth: AuthType.Player): PlayerSnapshotResponse {
        val snapshot = api.getPlayerSnapshot(auth.gameId)
        // Replace the cached progress with the server's snapshot. This is
        // the authoritative view — if the server says base X is completed,
        // it is. Local optimistic updates (offline check-ins that have not
        // yet synced) live in the pending action queue and are separate.
        db.progressDao().deleteForGame(auth.gameId)
        db.progressDao().upsertAll(snapshot.progress.map { it.toCached(auth.gameId) })
        return snapshot
    }

    private suspend fun cacheGameChallenges(auth: AuthType.Player, gameData: GameDataResponse) {
        val challengeMap = gameData.challenges.associateBy { it.id }
        for (assignment in gameData.assignments) {
            if (assignment.teamId == null || assignment.teamId == auth.teamId) {
                val challenge = challengeMap[assignment.challengeId] ?: continue
                db.challengeDao().upsert(
                    CachedChallengeEntity(
                        gameId = auth.gameId,
                        teamId = auth.teamId,
                        baseId = assignment.baseId,
                        id = challenge.id,
                        title = challenge.title,
                        description = challenge.description,
                        content = challenge.content,
                        completionContent = challenge.completionContent,
                        answerType = challenge.answerType,
                        points = challenge.points,
                        requirePresenceToSubmit = challenge.requirePresenceToSubmit,
                    ),
                )
            }
        }
    }

    suspend fun checkIn(auth: AuthType.Player, baseId: String, nfcToken: String?, online: Boolean): CheckInResult {
        val epoch = discardEpoch.get()
        if (online) {
            try {
                val response = api.checkIn(auth.gameId, baseId, CheckInRequest(nfcToken = nfcToken), auth.participation)
                response.challenge?.let { challenge ->
                    db.challengeDao().upsert(
                        CachedChallengeEntity(
                            gameId = auth.gameId,
                            teamId = auth.teamId,
                            baseId = baseId,
                            id = challenge.id,
                            title = challenge.title,
                            description = challenge.description,
                            content = challenge.content,
                            completionContent = challenge.completionContent,
                            answerType = challenge.answerType,
                            points = challenge.points,
                            requirePresenceToSubmit = challenge.requirePresenceToSubmit,
                        ),
                    )
                }
                db.progressDao().updateStatus(auth.gameId, baseId, "checked_in")
                val enrichedResponse = if (response.challenge == null) {
                    val cached = db.challengeDao().challengeForBase(auth.gameId, auth.teamId, baseId)
                    response.copy(challenge = cached?.toChallengeInfo())
                } else {
                    response
                }
                return CheckInResult(response = enrichedResponse, queued = false)
            } catch (changed: ParticipationChangedException) {
                throw changed
            } catch (_: IOException) {
                // Fall back to queue
            }
        }

        return admit(auth, epoch) {
            val alreadyQueued = db.pendingActionDao().hasPendingCheckIn(auth.gameId, auth.teamId, auth.playerId, baseId)
            if (!alreadyQueued) {
                ensureQueueCapacity(auth)
                db.pendingActionDao().upsert(
                    PendingActionEntity(
                        id = UUID.randomUUID().toString(),
                        type = "check_in",
                        gameId = auth.gameId,
                        playerId = auth.playerId,
                        teamId = auth.teamId,
                        baseId = baseId,
                        challengeId = null,
                        answer = null,
                        createdAtEpochMs = System.currentTimeMillis(),
                        retryCount = 0,
                        nfcToken = nfcToken,
                    ),
                )
            }

            db.progressDao().updateStatus(auth.gameId, baseId, "checked_in")
            val challenge = db.challengeDao().challengeForBase(auth.gameId, auth.teamId, baseId)?.toChallengeInfo()
            // P1 Phase 4 W4: CheckInResponse no longer carries baseName. The
            // offline fallback returns the same shape the online path does;
            // the UI shows the challenge title (from the nested challenge).
            CheckInResult(
                response = CheckInResponse(
                    checkInId = UUID.randomUUID().toString(),
                    baseId = baseId,
                    checkedInAt = java.time.Instant.now().toString(),
                    challenge = challenge,
                ),
                queued = true,
            )
        }
    }

    suspend fun submitText(
        auth: AuthType.Player,
        baseId: String,
        challengeId: String,
        answer: String,
        online: Boolean,
    ): SubmitResult {
        val epoch = discardEpoch.get()
        if (online) {
            try {
                val response = api.submitAnswer(
                    gameId = auth.gameId,
                    participation = auth.participation,
                    request = PlayerSubmissionRequest(
                        baseId = baseId,
                        challengeId = challengeId,
                        answer = answer,
                        fileUrl = null,
                        idempotencyKey = UUID.randomUUID().toString(),
                    ),
                )
                db.progressDao().updateStatus(auth.gameId, baseId, "submitted")
                db.progressDao().updateSubmissionStatus(auth.gameId, baseId, "pending")
                return SubmitResult(response = response, queued = false)
            } catch (changed: ParticipationChangedException) {
                throw changed
            } catch (_: IOException) {
                // Fall through to queue
            }
        }

        return admit(auth, epoch) {
            ensureQueueCapacity(auth)
            val idempotencyKey = UUID.randomUUID().toString()
            db.pendingActionDao().upsert(
                PendingActionEntity(
                    id = idempotencyKey,
                    type = "submission",
                    gameId = auth.gameId,
                    playerId = auth.playerId,
                    teamId = auth.teamId,
                    baseId = baseId,
                    challengeId = challengeId,
                    answer = answer,
                    createdAtEpochMs = System.currentTimeMillis(),
                    retryCount = 0,
                ),
            )
            db.progressDao().updateStatus(auth.gameId, baseId, "submitted")
            db.progressDao().updateSubmissionStatus(auth.gameId, baseId, "pending")
            SubmitResult(
                response = SubmissionResponse(
                    id = idempotencyKey,
                    teamId = auth.teamId,
                    challengeId = challengeId,
                    baseId = baseId,
                    answer = answer,
                    fileUrl = null,
                    status = SubmissionStatus.PENDING,
                    submittedAt = java.time.Instant.now().toString(),
                    reviewedBy = null,
                    feedback = null,
                    completionContent = null,
                ),
                queued = true,
            )
        }
    }

    suspend fun submitMedia(
        auth: AuthType.Player,
        baseId: String,
        challengeId: String,
        answer: String,
        mediaContentType: String,
        mediaSizeBytes: Long,
        mediaLocalPath: String?,
        mediaSourceUri: String?,
        mediaFileName: String?,
    ): SubmitResult {
        val epoch = discardEpoch.get()
        return admitMedia(auth, epoch, listOf(PendingMediaItem(mediaLocalPath, mediaSourceUri, mediaContentType, mediaSizeBytes, mediaFileName))) {
            ensureQueueCapacity(auth)
            val idempotencyKey = UUID.randomUUID().toString()
            db.pendingActionDao().upsert(
                PendingActionEntity(
                    id = idempotencyKey,
                    type = ACTION_TYPE_MEDIA_SUBMISSION,
                    gameId = auth.gameId,
                    playerId = auth.playerId,
                    teamId = auth.teamId,
                    baseId = baseId,
                    challengeId = challengeId,
                    answer = answer,
                    createdAtEpochMs = System.currentTimeMillis(),
                    retryCount = 0,
                    mediaContentType = mediaContentType,
                    mediaLocalPath = mediaLocalPath,
                    mediaSourceUri = mediaSourceUri,
                    mediaSizeBytes = mediaSizeBytes,
                    mediaFileName = mediaFileName,
                    uploadSessionId = null,
                    uploadChunkIndex = 0,
                    uploadTotalChunks = null,
                    requiresReselect = false,
                    lastError = null,
                ),
            )
            db.progressDao().updateStatus(auth.gameId, baseId, "submitted")
            db.progressDao().updateSubmissionStatus(auth.gameId, baseId, "pending")
            SubmitResult(
                response = SubmissionResponse(
                    id = idempotencyKey,
                    teamId = auth.teamId,
                    challengeId = challengeId,
                    baseId = baseId,
                    answer = answer,
                    fileUrl = null,
                    status = SubmissionStatus.PENDING,
                    submittedAt = java.time.Instant.now().toString(),
                    reviewedBy = null,
                    feedback = null,
                    completionContent = null,
                ),
                queued = true,
            )
        }
    }

    suspend fun submitMultiMedia(
        auth: AuthType.Player,
        baseId: String,
        challengeId: String,
        answer: String,
        mediaItems: List<PendingMediaItem>,
        stage: (suspend () -> Unit)? = null,
    ): SubmitResult {
        val epoch = discardEpoch.get()
        return admitMedia(auth, epoch, mediaItems) {
            ensureQueueCapacity(auth)
            val idempotencyKey = UUID.randomUUID().toString()
            val mediaItemsJson = kotlinx.serialization.json.Json.encodeToString(
                kotlinx.serialization.builtins.ListSerializer(PendingMediaItem.serializer()),
                mediaItems,
            )
            val action = PendingActionEntity(
                id = idempotencyKey,
                type = ACTION_TYPE_MEDIA_SUBMISSION,
                gameId = auth.gameId,
                playerId = auth.playerId,
                teamId = auth.teamId,
                baseId = baseId,
                challengeId = challengeId,
                answer = answer,
                createdAtEpochMs = System.currentTimeMillis(),
                retryCount = 0,
                mediaContentType = mediaItems.firstOrNull()?.contentType,
                mediaLocalPath = mediaItems.firstOrNull()?.localPath,
                mediaSourceUri = mediaItems.firstOrNull()?.sourceUri,
                mediaSizeBytes = mediaItems.firstOrNull()?.sizeBytes,
                mediaFileName = mediaItems.firstOrNull()?.fileName,
                uploadSessionId = null,
                uploadChunkIndex = 0,
                uploadTotalChunks = null,
                requiresReselect = false,
                lastError = null,
                mediaItemsJson = mediaItemsJson,
            )
            val dao = db.pendingActionDao()
            if (stage != null) {
                dao.upsert(action.copy(type = "cleanup", answer = null))
                stage()
            }
            dao.upsert(action)
            db.progressDao().updateStatus(auth.gameId, baseId, "submitted")
            db.progressDao().updateSubmissionStatus(auth.gameId, baseId, "pending")
            SubmitResult(
                response = SubmissionResponse(
                    id = idempotencyKey,
                    teamId = auth.teamId,
                    challengeId = challengeId,
                    baseId = baseId,
                    answer = answer,
                    fileUrl = null,
                    status = SubmissionStatus.PENDING,
                    submittedAt = java.time.Instant.now().toString(),
                    reviewedBy = null,
                    feedback = null,
                    completionContent = null,
                ),
                queued = true,
            )
        }
    }

    private suspend fun <T> admitMedia(auth: AuthType.Player, epoch: Long, items: List<PendingMediaItem>, block: suspend () -> T): T {
        try {
            return admit(auth, epoch) {
                val result = block()
                for (uri in items.mapNotNull { it.sourceUri }.distinct()) {
                    try {
                        context.contentResolver.takePersistableUriPermission(Uri.parse(uri), Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    } catch (_: SecurityException) { }
                }
                result
            }
        } catch (err: Exception) {
            releaseUnqueued(items)
            throw err
        }
    }

    private suspend fun releaseUnqueued(items: List<PendingMediaItem>) = withContext(NonCancellable) {
        queueMutex.withLock {
            cleanup.releaseUnqueued(items)
            cleanup.finishJournal()
        }
    }

    private suspend fun syncMediaSubmission(auth: AuthType.Player, action: PendingActionEntity): ActionSyncOutcome {
        if (action.requiresReselect) return ActionSyncOutcome.NeedsReselect
        val challengeId = action.challengeId ?: return ActionSyncOutcome.PermanentFailure

        // Check if this is a multi-media submission
        val multiMediaItems = action.mediaItemsJson?.let { json ->
            runCatching {
                kotlinx.serialization.json.Json.decodeFromString(
                    kotlinx.serialization.builtins.ListSerializer(PendingMediaItem.serializer()),
                    json,
                )
            }.getOrNull()
        }

        if (multiMediaItems != null && multiMediaItems.isNotEmpty()) {
            return syncMultiMediaSubmission(auth, action, challengeId, multiMediaItems)
        }

        // Single media item (legacy path)
        val contentType = action.mediaContentType ?: return ActionSyncOutcome.PermanentFailure
        val source = resolveMediaSource(action) ?: run {
            markNeedsReselect(action.id, "Media source missing. Please reselect the file.")
            return ActionSyncOutcome.NeedsReselect
        }

        return try {
            var session = ensureUploadSession(auth, action, contentType, source.sizeBytes)
            val completedFileUrl = completedUploadFileUrl(session)
            if (completedFileUrl != null) {
                submitMediaAnswer(auth, action, challengeId, completedFileUrl)
                return ActionSyncOutcome.Synced
            }

            val uploadedSet = session.uploadedChunks.toMutableSet()
            source.open().use { input ->
                for (chunkIndex in 0 until session.totalChunks) {
                    val expectedSize = expectedChunkSize(
                        totalSizeBytes = source.sizeBytes,
                        chunkSizeBytes = session.chunkSizeBytes,
                        totalChunks = session.totalChunks,
                        chunkIndex = chunkIndex,
                    )
                    val chunkBytes = readExactChunk(input, expectedSize)
                    if (chunkBytes == null || chunkBytes.size != expectedSize) {
                        return ActionSyncOutcome.PermanentFailure
                    }
                    if (uploadedSet.contains(chunkIndex)) continue

                    session = api.uploadSessionChunk(
                        gameId = auth.gameId,
                        participation = auth.participation,
                        sessionId = session.sessionId,
                        chunkIndex = chunkIndex,
                        chunkBody = chunkBytes.toRequestBody("application/octet-stream".toMediaType()),
                    )
                    uploadedSet.add(chunkIndex)
                    db.pendingActionDao().updateUploadProgress(
                        id = action.id,
                        uploadSessionId = session.sessionId,
                        uploadChunkIndex = chunkIndex + 1,
                        uploadTotalChunks = session.totalChunks,
                        lastError = null,
                    )
                }
            }

            val completed = api.completeUploadSession(auth.gameId, session.sessionId, participation = auth.participation)
            val fileUrl = completed.fileUrl ?: return ActionSyncOutcome.PermanentFailure
            submitMediaAnswer(auth, action, challengeId, fileUrl)
            ActionSyncOutcome.Synced
        } catch (_: SecurityException) {
            markNeedsReselect(action.id, "Media permission lost. Please reselect the file.")
            ActionSyncOutcome.NeedsReselect
        }
    }

    private suspend fun syncMultiMediaSubmission(
        auth: AuthType.Player,
        action: PendingActionEntity,
        challengeId: String,
        mediaItems: List<PendingMediaItem>,
    ): ActionSyncOutcome {
        val fileUrls = mutableListOf<String>()
        // Estimate total chunks across all files for overall progress tracking
        val chunkSize = DEFAULT_CHUNK_SIZE_BYTES.toLong()
        val estimatedChunksPerFile = mediaItems.map { item ->
            val size = item.sizeBytes.takeIf { it > 0 } ?: chunkSize
            ((size + chunkSize - 1) / chunkSize).toInt().coerceAtLeast(1)
        }
        val totalChunksAllFiles = estimatedChunksPerFile.sum()
        var completedChunksAllFiles = 0
        try {
            for ((itemIndex, item) in mediaItems.withIndex()) {
                val source = resolveMediaItemSource(item) ?: run {
                    markNeedsReselect(action.id, "Media source missing. Please reselect files.")
                    return ActionSyncOutcome.NeedsReselect
                }

                val session = api.createUploadSession(
                    gameId = auth.gameId,
                    participation = auth.participation,
                    request = UploadSessionInitRequest(
                        originalFileName = item.fileName,
                        contentType = item.contentType,
                        totalSizeBytes = source.sizeBytes,
                        chunkSizeBytes = DEFAULT_CHUNK_SIZE_BYTES,
                    ),
                )

                // Recalculate total with actual chunk count from server
                val actualTotalChunks = totalChunksAllFiles - estimatedChunksPerFile[itemIndex] + session.totalChunks

                val uploadedSet = session.uploadedChunks.toMutableSet()
                var currentSession = session
                source.open().use { input ->
                    for (chunkIndex in 0 until currentSession.totalChunks) {
                        val expectedSize = expectedChunkSize(
                            totalSizeBytes = source.sizeBytes,
                            chunkSizeBytes = currentSession.chunkSizeBytes,
                            totalChunks = currentSession.totalChunks,
                            chunkIndex = chunkIndex,
                        )
                        val chunkBytes = readExactChunk(input, expectedSize)
                            ?: return ActionSyncOutcome.PermanentFailure
                        if (chunkBytes.size != expectedSize) return ActionSyncOutcome.PermanentFailure
                        if (uploadedSet.contains(chunkIndex)) {
                            completedChunksAllFiles++
                            continue
                        }

                        currentSession = api.uploadSessionChunk(
                            gameId = auth.gameId,
                            participation = auth.participation,
                            sessionId = currentSession.sessionId,
                            chunkIndex = chunkIndex,
                            chunkBody = chunkBytes.toRequestBody("application/octet-stream".toMediaType()),
                        )
                        uploadedSet.add(chunkIndex)
                        completedChunksAllFiles++
                        db.pendingActionDao().updateUploadProgress(
                            id = action.id,
                            uploadSessionId = currentSession.sessionId,
                            uploadChunkIndex = completedChunksAllFiles,
                            uploadTotalChunks = actualTotalChunks,
                            lastError = null,
                        )
                    }
                }

                val completed = api.completeUploadSession(auth.gameId, currentSession.sessionId, participation = auth.participation)
                val fileUrl = completed.fileUrl ?: return ActionSyncOutcome.PermanentFailure
                fileUrls.add(fileUrl)
            }

            // All files uploaded, submit with fileUrls
            api.submitAnswer(
                gameId = auth.gameId,
                participation = auth.participation,
                request = PlayerSubmissionRequest(
                    baseId = action.baseId,
                    challengeId = challengeId,
                    answer = action.answer.orEmpty(),
                    fileUrl = fileUrls.firstOrNull(),
                    fileUrls = fileUrls,
                    idempotencyKey = action.id,
                ),
            )
            db.progressDao().updateStatus(auth.gameId, action.baseId, "submitted")
            db.progressDao().updateSubmissionStatus(auth.gameId, action.baseId, "pending")
            return ActionSyncOutcome.Synced
        } catch (_: SecurityException) {
            markNeedsReselect(action.id, "Media permission lost. Please reselect files.")
            return ActionSyncOutcome.NeedsReselect
        }
    }

    private fun resolveMediaItemSource(item: PendingMediaItem): MediaSource? {
        val localPath = item.localPath
        if (!localPath.isNullOrBlank()) {
            val file = File(localPath)
            if (!file.exists() || !file.isFile) return null
            return MediaSource(
                sizeBytes = item.sizeBytes.takeIf { it > 0 } ?: file.length(),
                open = { file.inputStream() },
            )
        }
        val sourceUriString = item.sourceUri ?: return null
        val uri = Uri.parse(sourceUriString)
        val size = item.sizeBytes.takeIf { it > 0 } ?: resolveUriSize(uri) ?: return null
        return MediaSource(
            sizeBytes = size,
            open = {
                context.contentResolver.openInputStream(uri)
                    ?: throw IOException("Could not open media URI")
            },
        )
    }

    private suspend fun ensureUploadSession(
        auth: AuthType.Player,
        action: PendingActionEntity,
        contentType: String,
        totalSizeBytes: Long,
    ): UploadSessionResponse {
        val existingId = action.uploadSessionId
        val existing = if (!existingId.isNullOrBlank()) {
            try {
                api.getUploadSession(auth.gameId, existingId, auth.participation)
            } catch (err: HttpException) {
                if (err.code() == 404) null else throw err
            }
        } else {
            null
        }
        if (existing != null) {
            db.pendingActionDao().updateUploadProgress(
                id = action.id,
                uploadSessionId = existing.sessionId,
                uploadChunkIndex = action.uploadChunkIndex ?: 0,
                uploadTotalChunks = existing.totalChunks,
                lastError = null,
            )
            return existing
        }

        val created = api.createUploadSession(
            gameId = auth.gameId,
            participation = auth.participation,
            request = UploadSessionInitRequest(
                originalFileName = action.mediaFileName,
                contentType = contentType,
                totalSizeBytes = totalSizeBytes,
                chunkSizeBytes = DEFAULT_CHUNK_SIZE_BYTES,
            ),
        )
        db.pendingActionDao().updateUploadProgress(
            id = action.id,
            uploadSessionId = created.sessionId,
            uploadChunkIndex = 0,
            uploadTotalChunks = created.totalChunks,
            lastError = null,
        )
        return created
    }

    private suspend fun submitMediaAnswer(
        auth: AuthType.Player,
        action: PendingActionEntity,
        challengeId: String,
        fileUrl: String,
    ) {
        api.submitAnswer(
            gameId = auth.gameId,
            participation = auth.participation,
            request = PlayerSubmissionRequest(
                baseId = action.baseId,
                challengeId = challengeId,
                answer = action.answer.orEmpty(),
                fileUrl = fileUrl,
                idempotencyKey = action.id,
            ),
        )
        db.progressDao().updateStatus(auth.gameId, action.baseId, "submitted")
        db.progressDao().updateSubmissionStatus(auth.gameId, action.baseId, "pending")
    }

    private fun expectedChunkSize(
        totalSizeBytes: Long,
        chunkSizeBytes: Int,
        totalChunks: Int,
        chunkIndex: Int,
    ): Int {
        if (chunkIndex < totalChunks - 1) return chunkSizeBytes
        val consumed = chunkSizeBytes.toLong() * (totalChunks - 1L)
        return (totalSizeBytes - consumed).toInt()
    }

    private fun readExactChunk(input: InputStream, expectedSize: Int): ByteArray? {
        val buffer = ByteArray(expectedSize)
        var offset = 0
        while (offset < expectedSize) {
            val read = input.read(buffer, offset, expectedSize - offset)
            if (read == -1) return if (offset == 0) null else buffer.copyOf(offset)
            offset += read
        }
        return buffer
    }

    private fun resolveMediaSource(action: PendingActionEntity): MediaSource? {
        val localPath = action.mediaLocalPath
        if (!localPath.isNullOrBlank()) {
            val file = File(localPath)
            if (!file.exists() || !file.isFile) return null
            return MediaSource(
                sizeBytes = action.mediaSizeBytes ?: file.length(),
                open = { file.inputStream() },
            )
        }

        val sourceUriString = action.mediaSourceUri ?: return null
        val uri = Uri.parse(sourceUriString)
        val size = action.mediaSizeBytes ?: resolveUriSize(uri) ?: return null
        return MediaSource(
            sizeBytes = size,
            open = {
                context.contentResolver.openInputStream(uri)
                    ?: throw IOException("Could not open media URI")
            },
        )
    }

    private fun resolveUriSize(uri: Uri): Long? {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.SIZE), null, null, null)?.use { cursor ->
            val sizeIdx = cursor.getColumnIndex(OpenableColumns.SIZE)
            if (sizeIdx >= 0 && cursor.moveToFirst()) {
                return cursor.getLong(sizeIdx)
            }
        }
        return null
    }

    suspend fun trySyncPendingActions(auth: AuthType.Player): QueueSyncResult = try {
        syncMutex.withLock { drain(auth, discardEpoch.get()) }
    } catch (rejected: HttpException) {
        if (rejected.code() != 401) throw rejected
        val sent = rejected.response()?.raw()?.request?.tag(PlayerSessionGuard::class.java)?.player ?: auth
        sessions?.markRejected(sent)
        QueueSyncResult.CredentialsRejected
    }

    private suspend fun drain(auth: AuthType.Player, epoch: Long): QueueSyncResult {
        for (action in prioritizedPendingActions(pendingActions(auth))) {
            if (discardEpoch.get() != epoch) return QueueSyncResult.AwaitingSession
            val outcome = try {
                replay(auth, action)
            } catch (_: ParticipationChangedException) {
                return QueueSyncResult.AwaitingSession
            } catch (err: HttpException) {
                if (err.code() == 401) throw err
                if (action.type == ACTION_TYPE_MEDIA_SUBMISSION) ActionSyncOutcome.PermanentFailure else ActionSyncOutcome.Retry
            } catch (err: CancellationException) {
                throw err
            } catch (_: Exception) {
                ActionSyncOutcome.Retry
            }
            when (outcome) {
                ActionSyncOutcome.Synced -> markSynced(action.id)
                ActionSyncOutcome.NeedsReselect -> continue
                ActionSyncOutcome.PermanentFailure -> markPermanentlyFailed(action.id, "Submission permanently failed")
                ActionSyncOutcome.Retry -> {
                    if (action.retryCount >= MAX_RETRIES) {
                        markPermanentlyFailed(action.id, "Submission failed after $MAX_RETRIES retries")
                    } else {
                        incrementRetry(action.id)
                        return QueueSyncResult.Retry
                    }
                }
            }
        }
        return QueueSyncResult.Finished
    }

    private suspend fun replay(auth: AuthType.Player, action: PendingActionEntity): ActionSyncOutcome {
        when (action.type) {
            ACTION_TYPE_MEDIA_SUBMISSION -> return syncMediaSubmission(auth, action)
            "check_in" -> api.checkIn(auth.gameId, action.baseId, CheckInRequest(nfcToken = action.nfcToken), auth.participation)
            "submission" -> api.submitAnswer(
                gameId = auth.gameId,
                participation = auth.participation,
                request = PlayerSubmissionRequest(
                    baseId = action.baseId,
                    challengeId = action.challengeId ?: return ActionSyncOutcome.PermanentFailure,
                    answer = action.answer.orEmpty(),
                    fileUrl = null,
                    idempotencyKey = action.id,
                ),
            )
            else -> return ActionSyncOutcome.PermanentFailure
        }
        return ActionSyncOutcome.Synced
    }

    suspend fun cachedChallenge(auth: AuthType.Player, baseId: String): CheckInResponse.ChallengeInfo? {
        return db.challengeDao().challengeForBase(auth.gameId, auth.teamId, baseId)?.toChallengeInfo()
    }

    /**
     * Compute bases that should be revealed after checking in at [checkedInBaseId].
     * Uses the in-memory cached game data. Returns newly visible [BaseProgress] entries
     * that are not already in [currentProgress].
     */
    fun computeUnlockedBases(
        checkedInBaseId: String,
        currentProgress: List<BaseProgress>,
    ): List<BaseProgress> {
        val gameData = lastGameData ?: return emptyList()
        val unlockTrigger = gameData.unlockTrigger ?: "CHECK_IN"
        if (unlockTrigger != "CHECK_IN") return emptyList()

        val challenges = gameData.challenges
        val allBases = gameData.bases

        // Find challenges that live at the checked-in base
        val challengesAtBase = challenges.filter { it.fixedBaseId == checkedInBaseId }

        // P1 Phase 4 W4: revealed hidden bases get the assigned
        // challenge title (looked up by fixedChallengeId in the cached
        // game data), NOT the base name. View code falls back to a
        // localized placeholder when the title is null.
        val challengeById = challenges.associateBy { it.id }
        val visibleBaseIds = currentProgress.map { it.baseId }.toSet()
        val newEntries = mutableListOf<BaseProgress>()
        val addedIds = mutableSetOf<String>()

        for (challenge in challengesAtBase) {
            val unlocksBaseIds = challenge.unlocksBaseIds ?: continue
            for (unlockedBaseId in unlocksBaseIds) {
                if (unlockedBaseId in visibleBaseIds) continue
                if (unlockedBaseId in addedIds) continue
                val hiddenBase = allBases.find { it.id == unlockedBaseId } ?: continue
                addedIds.add(unlockedBaseId)
                val title = hiddenBase.fixedChallengeId?.let { challengeById[it]?.title }
                newEntries.add(
                    BaseProgress(
                        baseId = hiddenBase.id,
                        challengeTitle = title,
                        lat = hiddenBase.lat,
                        lng = hiddenBase.lng,
                        nfcLinked = hiddenBase.nfcLinked,
                        status = BaseStatus.NOT_VISITED,
                        checkedInAt = null,
                        challengeId = null,
                        submissionStatus = null,
                    ),
                )
            }
        }
        return newEntries
    }

    suspend fun pendingActions(auth: AuthType.Player): List<PendingActionEntity> =
        db.pendingActionDao().pendingActions(auth.gameId, auth.teamId, auth.playerId)

    suspend fun hasPermanentlyFailedActions(auth: AuthType.Player): Boolean {
        return db.pendingActionDao().getPermanentlyFailedCount(auth.gameId, auth.teamId, auth.playerId) > 0
    }

    private suspend fun markPermanentlyFailed(actionId: String, reason: String) {
        db.pendingActionDao().markPermanentlyFailed(actionId, reason)
    }

    private suspend fun markSynced(actionId: String) = queueMutex.withLock {
        val dao = db.pendingActionDao()
        val action = dao.findById(actionId) ?: return@withLock
        if (action.mediaLocalPath == null && action.mediaSourceUri == null && action.mediaItemsJson == null) {
            dao.deleteById(actionId)
        } else {
            dao.retireRow(actionId)
            cleanup.finishJournal()
        }
    }

    private suspend fun incrementRetry(actionId: String) = db.pendingActionDao().incrementRetryCount(actionId)
    private suspend fun markNeedsReselect(actionId: String, message: String) =
        db.pendingActionDao().updateNeedsReselect(actionId, true, message)

    suspend fun clearAll(discardQueueFor: AuthType.Player? = null) {
        discardQueueFor?.let { owner ->
            discardEpoch.incrementAndGet()
            syncMutex.withLock {
                queueMutex.withLock {
                    db.pendingActionDao().retireOwned(owner.gameId, owner.teamId, owner.playerId)
                    cleanup.finishJournal()
                }
            }
        }
        db.progressDao().clearAll()
        db.challengeDao().clearAll()
    }

    private data class MediaSource(
        val sizeBytes: Long,
        val open: () -> InputStream,
    )

    /**
     * Throws [OfflineQueueFullException] if the queue has reached the hard
     * cap. Callers should call this before enqueueing a new action.
     * iOS parity: matching cap enforced in `OfflineQueue.enqueue*`.
     */
    private suspend fun ensureQueueCapacity(auth: AuthType.Player) {
        if (db.pendingActionDao().pendingCount(auth.gameId, auth.teamId, auth.playerId) >= MAX_PENDING_ACTIONS) {
            throw OfflineQueueFullException()
        }
    }

    companion object {
        private const val ACTION_TYPE_MEDIA_SUBMISSION = "media_submission"
        private const val DEFAULT_CHUNK_SIZE_BYTES = 8 * 1024 * 1024
        private const val MAX_RETRIES = 5
        /**
         * Hard cap on offline queue size (iOS parity). Once reached, new
         * enqueue attempts throw [OfflineQueueFullException] so the user
         * receives `errors.offlineQueueFull` instead of the repository
         * silently losing the action (or blowing up local storage).
         */
        const val MAX_PENDING_ACTIONS = 1000
    }
}
