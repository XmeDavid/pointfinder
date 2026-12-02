package com.prayer.pointfinder.service;

import com.prayer.pointfinder.entity.*;
import com.prayer.pointfinder.exception.BadRequestException;
import com.prayer.pointfinder.exception.ResourceNotFoundException;
import com.prayer.pointfinder.repository.ActivityEventRepository;
import com.prayer.pointfinder.repository.PlayerRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Map;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class GuestRecoveryService {
    private final PlayerRepository players;
    private final GameAccessService access;
    private final ActivityEventRepository events;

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
        String code = GuestProof.code();
        Instant expiresAt = Instant.now().plus(10, ChronoUnit.MINUTES);
        boolean replaced = player.getRejoinCodeExpiresAt() != null && player.getRejoinCodeExpiresAt().isAfter(Instant.now());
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
        return hash.equals(player.getResumeHash()) ? player.getTeam().getJoinCode() : null;
    }
}
