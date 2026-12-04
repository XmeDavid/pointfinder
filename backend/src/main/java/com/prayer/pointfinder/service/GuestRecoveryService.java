package com.prayer.pointfinder.service;

import com.prayer.pointfinder.entity.*;
import com.prayer.pointfinder.exception.BadRequestException;
import com.prayer.pointfinder.exception.ResourceNotFoundException;
import com.prayer.pointfinder.exception.RateLimitExceededException;
import com.prayer.pointfinder.service.ratelimit.RateLimitStore;
import com.prayer.pointfinder.service.ratelimit.RateLimitStoreUnavailableException;
import com.prayer.pointfinder.repository.ActivityEventRepository;
import com.prayer.pointfinder.repository.PlayerRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class GuestRecoveryService {
    private static final int MAX_CODES_PER_WINDOW = 3;
    private static final Duration CODE_WINDOW = Duration.ofMinutes(10);
    private final PlayerRepository players;
    private final GameAccessService access;
    private final ActivityEventRepository events;
    private final RateLimitStore rateLimits;

    public record IssuedCode(String code, Instant expiresAt) {
        @Override public String toString() { return "IssuedCode[redacted]"; }
    }

    @Transactional
    public IssuedCode issue(UUID gameId, UUID playerId, User operator, String reason) {
        access.ensureCurrentUserCanAccessGame(gameId);
        Player player = players.lockById(playerId).filter(row -> row.getGame().getId().equals(gameId))
                .orElseThrow(() -> new ResourceNotFoundException("Player", playerId));
        if (player.getUser() != null || !player.participates() || player.getGame().getStatus() == GameStatus.ended) {
            throw new BadRequestException("Only a current guest can receive a rejoin code");
        }
        Instant now = Instant.now();
        try {
            var bucket = rateLimits.hit("guest_rejoin_issue", operator.getId() + ":" + playerId, CODE_WINDOW, now);
            if (bucket.count() > MAX_CODES_PER_WINDOW) {
                long retryAfter = Math.max(1, Duration.between(now, bucket.windowStart().plus(CODE_WINDOW)).toSeconds() + 1);
                throw new RateLimitExceededException("Too many rejoin codes. Please try again later.", retryAfter);
            }
        } catch (DataAccessException ex) {
            throw new RateLimitStoreUnavailableException("Guest rejoin limiter unavailable", ex);
        }
        String code = GuestProof.code();
        Instant expiresAt = now.plus(CODE_WINDOW);
        boolean replaced = player.getRejoinCodeExpiresAt() != null && player.getRejoinCodeExpiresAt().isAfter(now);
        player.setRejoinCodeHash(GuestProof.hash(code));
        player.setRejoinCodeExpiresAt(expiresAt);
        events.save(ActivityEvent.builder().game(player.getGame()).team(player.getTeam()).type(ActivityEventType.operator_override)
                .actorOperatorUser(operator).actorDisplayNameSnapshot(operator.getName()).sourceSurface("operator_rescue")
                .message("Issued a guest rejoin code").metadata(Map.of("action", "guest_rejoin_issue", "playerId", playerId.toString(),
                        "reason", reason.trim(), "replaced", replaced, "expiresAt", expiresAt.toString())).build());
        return new IssuedCode(code, expiresAt);
    }

    @Transactional
    public String enroll(UUID playerId, String secret) {
        Player player = players.lockById(playerId).orElseThrow(() -> new ResourceNotFoundException("Player", playerId));
        if (!player.participates() || player.getUser() != null) return null;
        String hash = GuestProof.hash(secret);
        if (player.getResumeHash() == null) player.setResumeHash(hash);
        return GuestProof.equalDigests(hash, player.getResumeHash()) ? player.getTeam().getJoinCode() : null;
    }
}
