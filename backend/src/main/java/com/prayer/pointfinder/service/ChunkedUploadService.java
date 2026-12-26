package com.prayer.pointfinder.service;

import com.prayer.pointfinder.dto.request.UploadSessionInitRequest;
import com.prayer.pointfinder.dto.response.UploadSessionClearResponse;
import com.prayer.pointfinder.dto.response.UploadSessionResponse;
import com.prayer.pointfinder.entity.Game;
import com.prayer.pointfinder.entity.GameStatus;
import com.prayer.pointfinder.entity.Player;
import com.prayer.pointfinder.entity.PlayerPushToken;
import com.prayer.pointfinder.entity.PushPlatform;
import com.prayer.pointfinder.entity.UploadSession;
import com.prayer.pointfinder.entity.UploadSessionStatus;
import com.prayer.pointfinder.config.ChunkedUploadProperties;
import com.prayer.pointfinder.exception.BadRequestException;
import com.prayer.pointfinder.exception.ErrorCode;
import com.prayer.pointfinder.exception.FileStorageException;
import com.prayer.pointfinder.exception.ResourceNotFoundException;
import com.prayer.pointfinder.exception.UploadSessionException;
import com.prayer.pointfinder.repository.PlayerPushTokenRepository;
import com.prayer.pointfinder.repository.PlayerRepository;
import com.prayer.pointfinder.repository.TeamUploadRepository;
import com.prayer.pointfinder.repository.UploadSessionChunkRepository;
import com.prayer.pointfinder.repository.UploadSessionRepository;
import com.prayer.pointfinder.service.upload.ChunkStore;
import io.micrometer.core.instrument.MeterRegistry;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.file.StandardOpenOption;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.IntStream;

/**
 * Resumable chunked media uploads.
 *
 * <p><strong>Two active backends.</strong> Chunk bytes live in the configured
 * {@link ChunkStore} (S3 objects in production, local files for one
 * instance or development), so a session can accept chunks on either
 * instance and complete on either. The database rows remain the record of
 * accepted chunks. Every state change to a session (chunk accepted,
 * completion, cancel, clear, expiry) first takes the session's row lock and
 * re-reads the row under it, so two instances serialise and the second one
 * decides on the committed state, never on a stale copy. The expiry sweep
 * uses {@code SKIP LOCKED} so it never expires a session that is being
 * completed. Chunk bytes are removed only after the transaction that made
 * them obsolete has committed; a rollback keeps them. Assembly happens in a
 * bounded local temporary file that is removed on every exit path, and the
 * final object key is derived from the session id so a retry after a failed
 * commit overwrites the same object instead of leaving another behind.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class ChunkedUploadService {

    private static final int RECOVERABLE_SESSION_LIMIT = 100;
    private static final int EXPIRE_BATCH = 500;
    private static final int ORPHAN_SWEEP_BATCH = 1000;
    private static final List<UploadSessionStatus> RECOVERABLE_MEDIA_ITEM_STATUSES =
            List.of(UploadSessionStatus.active, UploadSessionStatus.completed);
    private static final List<UploadSessionStatus> CLEARABLE_SESSION_STATUSES =
            List.of(UploadSessionStatus.active, UploadSessionStatus.expired, UploadSessionStatus.cancelled);

    private final UploadSessionRepository uploadSessionRepository;
    private final UploadSessionChunkRepository uploadSessionChunkRepository;
    private final ChunkStore chunkStore;
    private final EntityManager entityManager;
    private final PlayerRepository playerRepository;
    private final PlayerPushTokenRepository playerPushTokenRepository;
    private final GameAccessService gameAccessService;
    private final FileStorageService fileStorageService;
    private final MeterRegistry meterRegistry;
    private final ApnsPushService apnsPushService;
    private final FcmPushService fcmPushService;
    private final ChunkedUploadProperties uploadProps;
    private final QuotaService quotaService;
    private final TeamUploadRepository teamUploads;

    @Transactional(timeout = 10)
    public UploadSessionResponse createSession(UUID gameId, Player authPlayer, UploadSessionInitRequest request) {
        if (!uploadProps.getChunk().isEnabled()) {
            throw retryable(HttpStatus.BAD_REQUEST, ErrorCode.UPLOADS_DISABLED.name(),
                    "Chunked uploads are temporarily disabled");
        }
        Player player = loadPlayer(authPlayer);
        gameAccessService.ensurePlayerBelongsToGame(player, gameId);
        ensureGameIsLive(player);

        Instant now = Instant.now();
        expireStaleSessionsForPlayerInGame(gameId, player.getId(), now);
        SessionMetadata metadata = validateSessionMetadata(request);
        // The plan's own cap, on top of the deployment-wide ceiling checked in
        // validateSessionMetadata. Checked at session creation so the player
        // hears about it before the first chunk leaves the device.
        quotaService.enforceFileSizeLimit(player.getTeam().getGame(), metadata.totalSizeBytes());

        if (metadata.mediaItemKey() != null) {
            var existing = findRecoverableSessionByMediaItemKey(gameId, player.getId(), metadata.mediaItemKey());
            if (existing.isPresent()) {
                UploadSession session = existing.get();
                if (!expireSessionIfStale(session, now)) {
                    assertCompatibleMediaItem(session, metadata);
                    return buildResponse(session);
                }
            }
        }

        long playerActiveSessions = uploadSessionRepository.countActiveSessionsByPlayerId(
                player.getId(),
                UploadSessionStatus.active,
                now
        );
        if (playerActiveSessions >= uploadProps.getLimits().getMaxActiveSessionsPerPlayer()) {
            throw retryable(HttpStatus.BAD_REQUEST, ErrorCode.UPLOAD_SESSION_LIMIT.name(),
                    "Too many active upload sessions for player");
        }
        long activeBytesForGame = uploadSessionRepository.sumActiveBytesByGame(
                gameId,
                UploadSessionStatus.active,
                now
        );
        if (activeBytesForGame + metadata.totalSizeBytes() > uploadProps.getLimits().getMaxActiveBytesPerGame()) {
            throw retryable(HttpStatus.BAD_REQUEST, ErrorCode.UPLOAD_GAME_CAPACITY.name(),
                    "Game upload capacity exceeded, retry later");
        }

        UploadSession session = UploadSession.builder()
                .game(player.getTeam().getGame())
                .player(player)
                .originalFileName(metadata.originalFileName())
                .mediaItemKey(metadata.mediaItemKey())
                .contentType(metadata.contentType())
                .totalSizeBytes(metadata.totalSizeBytes())
                .chunkSizeBytes(metadata.chunkSizeBytes())
                .totalChunks(metadata.totalChunks())
                .status(UploadSessionStatus.active)
                .expiresAt(now.plusSeconds(uploadProps.getChunk().getSessionTtlSeconds()))
                .build();
        session = uploadSessionRepository.save(session);
        if (metadata.mediaItemKey() != null) {
            uploadSessionRepository.flush();
        }
        chunkStore.prepare(session.getId());
        meterRegistry.counter("uploads.sessions.created").increment();
        return buildResponse(session);
    }

    @Transactional(timeout = 10)
    public UploadSessionResponse getSession(UUID gameId, UUID sessionId, Player authPlayer) {
        UploadSession session = getAuthorizedSession(gameId, sessionId, authPlayer);
        lockForUpdate(session);
        expireSessionIfStale(session, Instant.now());
        return buildResponse(session);
    }

    @Transactional(timeout = 10)
    public List<UploadSessionResponse> listRecoverableSessions(UUID gameId, Player authPlayer) {
        Player player = loadPlayer(authPlayer);
        gameAccessService.ensurePlayerBelongsToGame(player, gameId);
        Instant now = Instant.now();
        expireStaleSessionsForPlayerInGame(gameId, player.getId(), now);
        return uploadSessionRepository.findRecoverableSessionsForPlayerInGame(
                        gameId,
                        player.getId(),
                        UploadSessionStatus.active,
                        UploadSessionStatus.completed,
                        now,
                        PageRequest.of(0, RECOVERABLE_SESSION_LIMIT)
                )
                .stream()
                .map(this::buildResponse)
                .toList();
    }

    @Transactional(timeout = 10)
    public UploadSessionResponse uploadChunk(
            UUID gameId,
            UUID sessionId,
            int chunkIndex,
            byte[] chunkBytes,
            Player authPlayer
    ) {
        UploadSession session = getAuthorizedSession(gameId, sessionId, authPlayer);
        // Cheap rejections on the unlocked copy first; the decisive checks are
        // repeated under the row lock below.
        rejectIfNotAcceptingChunks(session);
        if (chunkIndex < 0 || chunkIndex >= session.getTotalChunks()) {
            meterRegistry.counter("uploads.chunks.failed", "reason", "invalid_chunk_index").increment();
            throw permanent(HttpStatus.BAD_REQUEST, ErrorCode.UPLOAD_INVALID_CHUNK_INDEX.name(), "Invalid chunk index");
        }
        if (chunkBytes == null || chunkBytes.length == 0) {
            meterRegistry.counter("uploads.chunks.failed", "reason", "empty_chunk").increment();
            throw permanent(HttpStatus.BAD_REQUEST, ErrorCode.UPLOAD_EMPTY_CHUNK.name(), "Chunk payload is empty");
        }

        int expectedChunkSize = expectedChunkSize(session, chunkIndex);
        if (chunkBytes.length != expectedChunkSize) {
            meterRegistry.counter("uploads.chunks.failed", "reason", "size_mismatch").increment();
            throw permanent(HttpStatus.BAD_REQUEST, ErrorCode.UPLOAD_CHUNK_SIZE_MISMATCH.name(),
                    "Chunk size mismatch for index " + chunkIndex);
        }

        // Store the bytes before taking the lock so parallel chunk uploads of
        // one session only serialise on the short bookkeeping below. A put
        // that turns out to be for a session that just completed or expired
        // is reclaimed by the orphan sweep.
        boolean chunkRecorded = uploadSessionChunkRepository.existsBySessionIdAndChunkIndex(
                session.getId(), chunkIndex
        );
        boolean bytesPresent = chunkRecorded && chunkStore.exists(session.getId(), chunkIndex);
        if (!bytesPresent) {
            chunkStore.put(session.getId(), chunkIndex, chunkBytes);
        }

        lockForUpdate(session);
        rejectIfNotAcceptingChunks(session);
        Instant now = Instant.now();
        if (expireSessionIfStale(session, now)) {
            meterRegistry.counter("uploads.chunks.failed", "reason", "session_expired").increment();
            throw retryable(HttpStatus.BAD_REQUEST, ErrorCode.UPLOAD_SESSION_EXPIRED.name(),
                    "Upload session has expired");
        }
        if (bytesPresent) {
            log.debug("Chunk {} already uploaded for session {}, skipping", chunkIndex, sessionId);
        } else {
            if (chunkRecorded) {
                // Record without bytes (store switched, or a prior write was
                // lost): the bytes that just arrived repair it.
                meterRegistry.counter("uploads.chunks.recovered_missing_file").increment();
            }
            // Idempotent: a duplicate of this request on the other instance
            // lands on the same row instead of failing on the primary key.
            uploadSessionChunkRepository.upsertChunk(session.getId(), chunkIndex, chunkBytes.length, now);
            meterRegistry.counter("uploads.chunks.uploaded").increment();
        }
        session.setExpiresAt(now.plusSeconds(uploadProps.getChunk().getSessionTtlSeconds()));
        uploadSessionRepository.save(session);
        return buildResponse(session);
    }

    @Transactional(timeout = 60)
    public UploadSessionResponse completeSession(UUID gameId, UUID sessionId, Player authPlayer) {
        // Authorise first (cheap, no lock), then lock and re-read the row so a
        // concurrent completion on the other instance waits here and then
        // observes the committed outcome instead of storing a second file.
        UploadSession session = getAuthorizedSession(gameId, sessionId, authPlayer);
        lockForUpdate(session);
        ensureGameIsLive(session.getPlayer());

        if (session.getStatus() == UploadSessionStatus.completed) {
            return buildResponse(session);
        }
        if (session.getStatus() != UploadSessionStatus.active) {
            throw sessionNotActive(session);
        }
        if (expireSessionIfStale(session, Instant.now())) {
            throw retryable(HttpStatus.BAD_REQUEST, ErrorCode.UPLOAD_SESSION_EXPIRED.name(),
                    "Upload session has expired");
        }

        long uploadedCount = uploadSessionChunkRepository.countBySessionId(sessionId);
        if (uploadedCount != session.getTotalChunks()) {
            throw retryable(HttpStatus.BAD_REQUEST, ErrorCode.UPLOAD_INCOMPLETE.name(),
                    "Not all chunks have been uploaded");
        }
        List<Integer> missingChunkFiles = findUploadedChunksWithMissingFiles(session);
        if (!missingChunkFiles.isEmpty()) {
            missingChunkFiles.forEach(chunkIndex ->
                    uploadSessionChunkRepository.deleteBySessionIdAndChunkIndex(sessionId, chunkIndex)
            );
            meterRegistry.counter("uploads.chunks.recovered_missing_file").increment(missingChunkFiles.size());
            throw retryable(HttpStatus.BAD_REQUEST, ErrorCode.UPLOAD_INCOMPLETE.name(),
                    "Uploaded chunk data is incomplete; retry missing chunks");
        }

        Path assembled = assembleChunks(session);
        String fileUrl;
        try {
            // The object key is the session id: a retry after a failed commit
            // overwrites the same object rather than orphaning another one.
            fileUrl = fileStorageService.storeAssembledUpload(
                    assembled,
                    session.getGame().getId(),
                    session.getContentType(),
                    session.getTotalSizeBytes(),
                    session.getId()
            );
        } finally {
            deleteQuietly(assembled);
        }

        session.setStatus(UploadSessionStatus.completed);
        session.setCompletedAt(Instant.now());
        session.setFileUrl(fileUrl);
        teamUploads.record(gameId, session.getPlayer().getTeam().getId(), fileUrl);
        uploadSessionChunkRepository.deleteBySessionId(sessionId);
        uploadSessionRepository.save(session);
        cleanupSessionStorage(session.getId());
        meterRegistry.counter("uploads.sessions.completed").increment();
        return buildResponse(session);
    }

    @Transactional(timeout = 10)
    public void cancelSession(UUID gameId, UUID sessionId, Player authPlayer) {
        UploadSession session = getAuthorizedSession(gameId, sessionId, authPlayer);
        lockForUpdate(session);
        if (session.getStatus() == UploadSessionStatus.completed) {
            throw permanent(HttpStatus.BAD_REQUEST, ErrorCode.UPLOAD_COMPLETED_CANNOT_CANCEL.name(),
                    "Completed uploads cannot be cancelled");
        }
        session.setStatus(UploadSessionStatus.cancelled);
        uploadSessionChunkRepository.deleteBySessionId(sessionId);
        uploadSessionRepository.save(session);
        cleanupSessionStorage(sessionId);
    }

    @Transactional(timeout = 10)
    public UploadSessionClearResponse clearAbandonedSessions(UUID gameId, Player authPlayer, String mediaItemKey) {
        Player player = loadPlayer(authPlayer);
        gameAccessService.ensurePlayerBelongsToGame(player, gameId);

        int cancelledSessions = 0;
        List<UploadSession> sessions = uploadSessionRepository.findClearableSessionsForPlayerInGame(
                gameId,
                player.getId(),
                normalizeMediaItemKey(mediaItemKey),
                CLEARABLE_SESSION_STATUSES
        );
        int clearedSessions = 0;
        for (UploadSession session : sessions) {
            lockForUpdate(session);
            if (session.getStatus() == UploadSessionStatus.completed) {
                // Completed on the other instance after the query above: not ours to clear.
                continue;
            }
            if (session.getStatus() == UploadSessionStatus.active) {
                session.setStatus(UploadSessionStatus.cancelled);
                cancelledSessions++;
            }
            uploadSessionChunkRepository.deleteBySessionId(session.getId());
            cleanupSessionStorage(session.getId());
            uploadSessionRepository.save(session);
            clearedSessions++;
        }
        if (clearedSessions > 0) {
            meterRegistry.counter("uploads.sessions.cleared").increment(clearedSessions);
        }
        return new UploadSessionClearResponse(cancelledSessions, clearedSessions);
    }

    /**
     * Expires active sessions past their deadline. Rows currently locked by a
     * completion (on either instance) are skipped and picked up next tick if
     * still active, so expiry-versus-completion always resolves to whichever
     * committed first.
     */
    @Transactional(timeout = 10)
    public int expireStaleSessions() {
        List<UUID> ids = uploadSessionRepository.findExpiredActiveIdsSkipLocked(Instant.now(), EXPIRE_BATCH);
        if (ids.isEmpty()) {
            return 0;
        }
        List<UploadSession> stale = uploadSessionRepository.findAllById(ids);
        for (UploadSession session : stale) {
            expireSession(session);
        }
        uploadSessionRepository.saveAll(stale);
        meterRegistry.counter("uploads.sessions.expired").increment(stale.size());
        return stale.size();
    }

    /**
     * Reclaims chunk storage for sessions that are no longer active (or no
     * longer exist) but whose bytes were not removed, for example because a
     * delete failed or a process died between the status change and the
     * cleanup. Bounded per run. Never touches storage of an active session.
     */
    public int sweepOrphanChunkStorage() {
        int removed = 0;
        for (UUID sessionId : chunkStore.sessionsWithStorage(ORPHAN_SWEEP_BATCH)) {
            Optional<UploadSessionStatus> status = uploadSessionRepository.findStatusById(sessionId);
            if (status.isPresent() && status.get() == UploadSessionStatus.active) {
                continue;
            }
            chunkStore.deleteSession(sessionId);
            removed++;
        }
        if (removed > 0) {
            meterRegistry.counter("uploads.chunks.orphans_removed").increment(removed);
        }
        return removed;
    }

    private UploadSession getAuthorizedSession(UUID gameId, UUID sessionId, Player authPlayer) {
        Player player = loadPlayer(authPlayer);
        UploadSession session = uploadSessionRepository.findById(sessionId)
                .orElseThrow(() -> new ResourceNotFoundException("UploadSession", sessionId));
        gameAccessService.ensurePlayerBelongsToGame(player, gameId);
        if (!session.getGame().getId().equals(gameId)) {
            throw new BadRequestException("Upload session does not belong to this game");
        }
        if (!session.getPlayer().getId().equals(player.getId())) {
            throw new BadRequestException("Upload session does not belong to the current player");
        }
        return session;
    }

    private Player loadPlayer(Player authPlayer) {
        UUID playerId = authPlayer.getId();
        Player player = playerRepository.findAuthPlayerById(playerId)
                .orElseThrow(() -> new ResourceNotFoundException("Player", playerId));
        // force required lazy proxies
        player.getTeam().getId();
        player.getTeam().getGame().getId();
        return player;
    }

    private void ensureGameIsLive(Player player) {
        GameStatus status = player.getTeam().getGame().getStatus();
        if (status == GameStatus.ended) {
            throw new BadRequestException("Game has ended", ErrorCode.GAME_ENDED);
        }
        if (status != GameStatus.live) {
            throw new BadRequestException("Game is not active yet", ErrorCode.GAME_NOT_ACTIVE);
        }
    }

    private SessionMetadata validateSessionMetadata(UploadSessionInitRequest request) {
        long totalSizeBytes = request.getTotalSizeBytes() != null ? request.getTotalSizeBytes() : 0L;
        if (totalSizeBytes <= 0) {
            throw permanent(HttpStatus.BAD_REQUEST, ErrorCode.UPLOAD_INVALID_METADATA.name(), "totalSizeBytes must be positive");
        }
        if (totalSizeBytes > fileStorageService.maxFileSizeBytes()) {
            throw permanent(HttpStatus.BAD_REQUEST, ErrorCode.UPLOAD_FILE_TOO_LARGE.name(), "File size exceeds allowed limit");
        }

        String contentType = normalizeContentType(request.getContentType());
        if (contentType.isBlank()) {
            throw permanent(HttpStatus.BAD_REQUEST, ErrorCode.UPLOAD_INVALID_METADATA.name(), "contentType is required");
        }
        try {
            fileStorageService.validateChunkedUploadMetadata(contentType, totalSizeBytes);
        } catch (BadRequestException ex) {
            throw permanent(HttpStatus.BAD_REQUEST, ErrorCode.UPLOAD_INVALID_METADATA.name(), ex.getMessage());
        }

        int chunkSizeBytes = request.getChunkSizeBytes() != null ? request.getChunkSizeBytes() : uploadProps.getChunk().getDefaultSizeBytes();
        if (chunkSizeBytes <= 0 || chunkSizeBytes > uploadProps.getChunk().getMaxSizeBytes()) {
            throw permanent(HttpStatus.BAD_REQUEST, ErrorCode.UPLOAD_INVALID_METADATA.name(),
                    "chunkSizeBytes must be between 1 and " + uploadProps.getChunk().getMaxSizeBytes());
        }

        long calculatedTotalChunks = (totalSizeBytes + chunkSizeBytes - 1L) / chunkSizeBytes;
        if (calculatedTotalChunks > Integer.MAX_VALUE) {
            throw permanent(HttpStatus.BAD_REQUEST, ErrorCode.UPLOAD_INVALID_METADATA.name(), "total chunk count is too large");
        }

        return new SessionMetadata(
                request.getOriginalFileName(),
                normalizeMediaItemKey(request.getMediaItemKey()),
                contentType,
                totalSizeBytes,
                chunkSizeBytes,
                (int) calculatedTotalChunks
        );
    }

    private Optional<UploadSession> findRecoverableSessionByMediaItemKey(
            UUID gameId,
            UUID playerId,
            String mediaItemKey
    ) {
        return uploadSessionRepository.findRecoverableSessionsByMediaItemKey(
                        gameId,
                        playerId,
                        mediaItemKey,
                        RECOVERABLE_MEDIA_ITEM_STATUSES,
                        PageRequest.of(0, 1)
                )
                .stream()
                .findFirst();
    }

    private void assertCompatibleMediaItem(UploadSession session, SessionMetadata metadata) {
        boolean sameFile = Objects.equals(session.getContentType(), metadata.contentType())
                && session.getTotalSizeBytes() == metadata.totalSizeBytes();
        boolean compatible = sameFile
                && (session.getStatus() == UploadSessionStatus.completed
                    || (session.getChunkSizeBytes() == metadata.chunkSizeBytes()
                        && session.getTotalChunks() == metadata.totalChunks()));
        if (!compatible) {
            throw permanent(HttpStatus.CONFLICT, ErrorCode.UPLOAD_MEDIA_ITEM_KEY_CONFLICT.name(),
                    "mediaItemKey already belongs to different upload metadata");
        }
    }

    private int expireStaleSessionsForPlayerInGame(UUID gameId, UUID playerId, Instant now) {
        List<UUID> ids = uploadSessionRepository.findExpiredActiveIdsForPlayerSkipLocked(gameId, playerId, now);
        if (ids.isEmpty()) {
            return 0;
        }
        List<UploadSession> stale = uploadSessionRepository.findAllById(ids);
        for (UploadSession session : stale) {
            expireSession(session);
        }
        uploadSessionRepository.saveAll(stale);
        uploadSessionRepository.flush();
        meterRegistry.counter("uploads.sessions.expired").increment(stale.size());
        return stale.size();
    }

    private boolean expireSessionIfStale(UploadSession session, Instant now) {
        if (session.getStatus() != UploadSessionStatus.active || session.getExpiresAt().isAfter(now)) {
            return false;
        }
        expireSession(session);
        uploadSessionRepository.save(session);
        uploadSessionRepository.flush();
        meterRegistry.counter("uploads.sessions.expired").increment();
        return true;
    }

    private void expireSession(UploadSession session) {
        session.setStatus(UploadSessionStatus.expired);
        uploadSessionChunkRepository.deleteBySessionId(session.getId());
        cleanupSessionStorage(session.getId());
        // Push notification is best-effort. The session has already been
        // transitioned to expired and chunks have been GC'd; the give-up
        // push is the player-facing closing of the trust loop. If anything
        // about resolving tokens or dispatching the push fails, the
        // expiration must still complete cleanly. See Wave B' / spec
        // P0 Media Reliability ("truthful upload state").
        try {
            notifyPlayerOfExpiredSession(session);
        } catch (Exception ex) {
            log.warn(
                    "Failed to send give-up push for expired upload session {}: {}",
                    session.getId(),
                    ex.getMessage()
            );
        }
    }

    /**
     * Sends a best-effort give-up push notification to the player whose
     * upload session was just expired by the reaper. Honest UX requires that
     * a player whose work was abandoned learns about it instead of believing
     * the upload is still queued.
     *
     * <p>This method is intentionally tolerant of every failure mode it can
     * encounter. If the player has no push token, push platform unset, push
     * provider disabled, or the call throws, it logs and returns. Callers
     * (currently {@link #expireSession(UploadSession)}) wrap it in an
     * additional try/catch so the session expiration path is never blocked
     * by notification logic.
     */
    private void notifyPlayerOfExpiredSession(UploadSession session) {
        Player player = session.getPlayer();
        if (player == null) {
            return;
        }
        List<PlayerPushToken> registrations = playerPushTokenRepository.findByPlayerId(player.getId());
        if (registrations.isEmpty()) {
            log.info(
                    "Skipping give-up push for expired upload session {}: player {} has no push token",
                    session.getId(),
                    player.getId()
            );
            return;
        }

        Game game = session.getGame();
        String title = game != null && game.getName() != null ? game.getName() : "PointFinder";
        // Backend has no MessageSource / i18n catalog yet, so the message is
        // English-only. Wave B' flagged this for a follow-up wave that adds a
        // backend i18n facility (EN/PT/DE) for system-generated player pushes.
        String body = buildGiveUpMessage(session);

        Map<String, String> customData = new HashMap<>();
        if (game != null && game.getId() != null) {
            customData.put("gameId", game.getId().toString());
        }
        customData.put("eventType", "upload_session_expired");
        customData.put("sessionId", session.getId().toString());
        if (session.getMediaItemKey() != null) {
            customData.put("mediaItemKey", session.getMediaItemKey());
        }
        if (session.getOriginalFileName() != null) {
            customData.put("originalFileName", session.getOriginalFileName());
        }

        List<String> fcm = registrations.stream().filter(r -> r.getPlatform() == PushPlatform.android).map(PlayerPushToken::getToken).toList();
        List<String> apns = registrations.stream().filter(r -> r.getPlatform() == PushPlatform.ios).map(PlayerPushToken::getToken).toList();
        if (!fcm.isEmpty()) fcmPushService.sendPush(fcm, title, body, customData);
        if (!apns.isEmpty()) apnsPushService.sendPush(apns, title, body, customData);
        meterRegistry.counter("uploads.sessions.expired_push_sent").increment();
    }

    private String buildGiveUpMessage(UploadSession session) {
        String fileLabel = session.getOriginalFileName();
        if (fileLabel != null && !fileLabel.isBlank()) {
            return "Your submission for \"" + fileLabel
                    + "\" couldn't be uploaded. Please reopen the app and try again.";
        }
        return "Your media submission couldn't be uploaded. Please reopen the app and try again.";
    }

    private UploadSessionException sessionNotActive(UploadSession session) {
        if (session.getStatus() == UploadSessionStatus.expired) {
            return retryable(HttpStatus.BAD_REQUEST, ErrorCode.UPLOAD_SESSION_EXPIRED.name(), "Upload session has expired");
        }
        return permanent(HttpStatus.BAD_REQUEST, ErrorCode.UPLOAD_SESSION_NOT_ACTIVE.name(), "Upload session is not active");
    }

    private List<Integer> findUploadedChunksWithMissingFiles(UploadSession session) {
        Set<Integer> present = chunkStore.existingChunkIndexes(session.getId());
        return uploadSessionChunkRepository.findUploadedChunkIndexes(session.getId()).stream()
                .filter(chunkIndex -> !present.contains(chunkIndex))
                .toList();
    }

    private UploadSessionException permanent(HttpStatus status, String code, String message) {
        return UploadSessionException.permanent(status, code, message);
    }

    private UploadSessionException retryable(HttpStatus status, String code, String message) {
        return UploadSessionException.retryable(status, code, message);
    }

    private UploadSessionResponse buildResponse(UploadSession session) {
        List<Integer> uploadedChunks = session.getStatus() == UploadSessionStatus.completed
                ? IntStream.range(0, session.getTotalChunks()).boxed().toList()
                : uploadSessionChunkRepository.findUploadedChunkIndexes(session.getId());
        if (session.getStatus() == UploadSessionStatus.active && !uploadedChunks.isEmpty()) {
            meterRegistry.counter("uploads.sessions.resumed").increment();
        }
        return new UploadSessionResponse(
                session.getId(),
                session.getGame().getId(),
                session.getMediaItemKey(),
                session.getOriginalFileName(),
                session.getContentType(),
                session.getTotalSizeBytes(),
                session.getChunkSizeBytes(),
                session.getTotalChunks(),
                uploadedChunks,
                session.getStatus().name(),
                session.getFileUrl(),
                session.getExpiresAt(),
                session.getCreatedAt(),
                session.getUpdatedAt(),
                session.getCompletedAt()
        );
    }

    private int expectedChunkSize(UploadSession session, int chunkIndex) {
        if (chunkIndex < session.getTotalChunks() - 1) {
            return session.getChunkSizeBytes();
        }
        long consumed = (long) session.getChunkSizeBytes() * (session.getTotalChunks() - 1L);
        return (int) (session.getTotalSizeBytes() - consumed);
    }

    /**
     * Streams every chunk, in order, into one temporary file under
     * {@code app.uploads.temp-path}. The caller deletes the file on every
     * path; a missing chunk mid-stream also deletes it here before the
     * retryable error goes back to the client.
     */
    private Path assembleChunks(UploadSession session) {
        Path tempRoot = Paths.get(uploadProps.getTempPath());
        Path assembledPath;
        try {
            Files.createDirectories(tempRoot);
            assembledPath = Files.createTempFile(tempRoot, "assembly-" + session.getId() + "-", ".upload");
        } catch (IOException e) {
            throw new FileStorageException("Failed to allocate assembly temp file", e);
        }
        try (OutputStream outputStream = Files.newOutputStream(
                assembledPath,
                StandardOpenOption.WRITE,
                StandardOpenOption.TRUNCATE_EXISTING
        )) {
            for (int i = 0; i < session.getTotalChunks(); i++) {
                if (!chunkStore.exists(session.getId(), i)) {
                    uploadSessionChunkRepository.deleteBySessionIdAndChunkIndex(session.getId(), i);
                    deleteQuietly(assembledPath);
                    throw retryable(HttpStatus.BAD_REQUEST, ErrorCode.UPLOAD_INCOMPLETE.name(),
                            "Uploaded chunk data is incomplete; retry missing chunks");
                }
                chunkStore.copyTo(session.getId(), i, outputStream);
            }
        } catch (IOException e) {
            deleteQuietly(assembledPath);
            throw new FileStorageException("Failed to assemble uploaded chunks", e);
        } catch (RuntimeException e) {
            deleteQuietly(assembledPath);
            throw e;
        }
        return assembledPath;
    }

    /**
     * Takes the session's row lock and reloads its state under it. The entity
     * was loaded without a lock for authorisation; after waiting for a
     * competing transaction the first-level cache would still hold the
     * pre-wait state, so a plain lock is not enough: refresh reads the
     * committed row.
     */
    private void lockForUpdate(UploadSession session) {
        entityManager.refresh(session, LockModeType.PESSIMISTIC_WRITE);
    }

    private void rejectIfNotAcceptingChunks(UploadSession session) {
        if (session.getStatus() != UploadSessionStatus.active) {
            meterRegistry.counter("uploads.chunks.failed", "reason", "inactive_session").increment();
            throw sessionNotActive(session);
        }
    }

    /**
     * Chunk bytes are removed only once the transaction that made them
     * obsolete has committed. A rollback (deadlock, commit failure, timeout)
     * therefore keeps the bytes for the still-active session; a crash after
     * commit and before the delete leaves objects the orphan sweep reclaims.
     */
    private void cleanupSessionStorage(UUID sessionId) {
        if (TransactionSynchronizationManager.isSynchronizationActive()
                && TransactionSynchronizationManager.isActualTransactionActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    chunkStore.deleteSession(sessionId);
                }
            });
        } else {
            chunkStore.deleteSession(sessionId);
        }
    }

    private static void deleteQuietly(Path path) {
        if (path == null) {
            return;
        }
        try {
            Files.deleteIfExists(path);
        } catch (IOException e) {
            log.warn("Failed to delete temp file {}: {}", path, e.getMessage());
        }
    }

    private String normalizeContentType(String contentType) {
        return contentType == null ? "" : contentType.trim().toLowerCase();
    }

    private String normalizeMediaItemKey(String mediaItemKey) {
        if (mediaItemKey == null) {
            return null;
        }
        String normalized = mediaItemKey.trim();
        return normalized.isEmpty() ? null : normalized;
    }

    private record SessionMetadata(
            String originalFileName,
            String mediaItemKey,
            String contentType,
            long totalSizeBytes,
            int chunkSizeBytes,
            int totalChunks
    ) {}
}
