package com.prayer.pointfinder.service;

import com.prayer.pointfinder.dto.request.PlayerJoinRequest;
import com.prayer.pointfinder.entity.*;
import com.prayer.pointfinder.exception.BadRequestException;
import com.prayer.pointfinder.exception.ErrorCode;
import com.prayer.pointfinder.exception.RateLimitExceededException;
import com.prayer.pointfinder.repository.*;
import com.prayer.pointfinder.security.JwtTokenProvider;
import com.prayer.pointfinder.service.ratelimit.InMemoryRateLimitStore;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.Instant;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class GuestRecoveryServiceTest {
    private final PlayerRepository players = mock(PlayerRepository.class);
    private final TeamRepository teams = mock(TeamRepository.class);
    private final ActivityEventRepository events = mock(ActivityEventRepository.class);
    private final GameAccessService access = mock(GameAccessService.class);
    private final GuestRecoveryService recovery = new GuestRecoveryService(players, access, events, new InMemoryRateLimitStore());
    private final PlayerJoinService join = new PlayerJoinService(teams, mock(JwtTokenProvider.class), mock(QuotaService.class), players, mock(GameRepository.class), events);
    private final Game game = Game.builder().id(UUID.randomUUID()).status(GameStatus.live).build();
    private final Team team = Team.builder().id(UUID.randomUUID()).game(game).joinCode("FALC01").build();
    private final Player guest = Player.builder().id(UUID.randomUUID()).game(game).team(team).deviceId("original").displayName("Scout").build();
    private final User operator = User.builder().id(UUID.randomUUID()).name("Leader").build();

    @BeforeEach void setup() {
        when(teams.findByJoinCode(team.getJoinCode())).thenReturn(Optional.of(team));
        when(players.lockById(guest.getId())).thenReturn(Optional.of(guest));
        when(players.save(any(Player.class))).thenAnswer(inv -> {
            Player saved = inv.getArgument(0);
            if (saved.getId() == null) saved.setId(UUID.randomUUID());
            return saved;
        });
    }

    private PlayerJoinRequest request(String code, String secret) {
        var body = new PlayerJoinRequest();
        body.setJoinCode(code);
        body.setDeviceId("replacement");
        body.setDisplayName("Returning scout");
        body.setResumeSecret(secret);
        return body;
    }

    @Test void authenticatedGuestEnrollsOnceAndCanResumeFromAnotherDevice() {
        String secret = GuestProof.secret();
        assertEquals(team.getJoinCode(), recovery.enroll(guest.getId(), secret));
        assertEquals(team.getJoinCode(), recovery.enroll(guest.getId(), secret));
        assertNull(recovery.enroll(guest.getId(), GuestProof.secret()));
        assertEquals(GuestProof.hash(secret), guest.getResumeHash());
        when(players.findByResumeHash(GuestProof.hash(secret))).thenReturn(Optional.of(guest));
        var resumed = join.joinTeam(request(team.getJoinCode(), secret));
        assertEquals(guest.getId(), resumed.player().id());
        assertEquals("replacement", resumed.player().deviceId());
    }

    @Test void enrollmentComparesDigestBytesRatherThanHexSpelling() {
        String secret = GuestProof.secret();
        guest.setResumeHash(GuestProof.hash(secret).toUpperCase(Locale.ROOT));
        assertEquals(team.getJoinCode(), recovery.enroll(guest.getId(), secret));
        assertNull(recovery.enroll(guest.getId(), GuestProof.secret()));
    }

    @Test void refusedReplacementPreservesTheLastCodeAndAudit() {
        for (int count = 0; count < 3; count++) recovery.issue(game.getId(), guest.getId(), operator, "Replacement");
        String hash = guest.getRejoinCodeHash();
        Instant expiry = guest.getRejoinCodeExpiresAt();
        assertThrows(RateLimitExceededException.class,
                () -> recovery.issue(game.getId(), guest.getId(), operator, "Replacement"));
        assertEquals(hash, guest.getRejoinCodeHash());
        assertEquals(expiry, guest.getRejoinCodeExpiresAt());
        verify(events, times(3)).save(any());
        var other = User.builder().id(UUID.randomUUID()).name("Other").build();
        assertNotNull(recovery.issue(game.getId(), guest.getId(), other, "Replacement"));
        var teammate = Player.builder().id(UUID.randomUUID()).game(game).team(team).deviceId("second").build();
        when(players.lockById(teammate.getId())).thenReturn(Optional.of(teammate));
        assertNotNull(recovery.issue(game.getId(), teammate.getId(), operator, "Replacement"));
    }

    @Test void accountParticipationIsNotAResumeTarget() {
        guest.setUser(operator);
        String secret = GuestProof.secret();
        assertNull(recovery.enroll(guest.getId(), secret));
        when(players.findByResumeHash(GuestProof.hash(secret))).thenReturn(Optional.of(guest));
        assertEquals(ErrorCode.GUEST_RESUME_INVALID, assertThrows(BadRequestException.class, () -> join.joinTeam(request(team.getJoinCode(), secret))).getErrorCode());
        var legacy = request(team.getJoinCode(), null);
        legacy.setDeviceId(guest.getDeviceId());
        when(players.findFirstByDeviceIdAndTeamGameIdOrderByCreatedAtDesc(guest.getDeviceId(), game.getId())).thenReturn(Optional.of(guest));
        var fresh = join.joinTeam(legacy);
        assertNotEquals(guest.getId(), fresh.player().id());
        assertNotNull(fresh.guestResume());
        assertThrows(BadRequestException.class, () -> recovery.issue(game.getId(), guest.getId(), operator, "Replacement"));
        assertEquals("Scout", guest.getDisplayName());
    }

    @Test void operatorCodeIsPrivateAuditedAndConsumedOnce() {
        String old = GuestProof.secret();
        guest.setResumeHash(GuestProof.hash(old));
        var issued = recovery.issue(game.getId(), guest.getId(), operator, "Replacement phone");
        verify(access).ensureCurrentUserCanAccessGame(game.getId());
        var audit = ArgumentCaptor.forClass(ActivityEvent.class);
        verify(events).save(audit.capture());
        assertEquals(operator, audit.getValue().getActorOperatorUser());
        assertEquals("Replacement phone", audit.getValue().getMetadata().get("reason"));
        assertFalse(audit.getValue().getMetadata().toString().contains(issued.code()));
        assertEquals(GuestProof.hash(issued.code()), guest.getRejoinCodeHash());
        when(players.findByRejoinCodeHash(GuestProof.hash(issued.code()))).thenReturn(Optional.of(guest));
        var resumed = join.joinTeam(request(issued.code(), null));
        assertEquals(guest.getId(), resumed.player().id());
        assertNotEquals(old, resumed.guestResume().secret());
        assertNull(guest.getRejoinCodeHash());
        assertEquals(ErrorCode.REJOIN_CODE_INVALID_OR_EXPIRED, assertThrows(BadRequestException.class, () -> join.joinTeam(request(issued.code(), null))).getErrorCode());
    }

    @Test void unusedCodeExpiresAndRetiredGuestsCannotEnroll() {
        var issued = recovery.issue(game.getId(), guest.getId(), operator, "Replacement phone");
        when(players.findByRejoinCodeHash(GuestProof.hash(issued.code()))).thenReturn(Optional.of(guest));
        guest.setRejoinCodeExpiresAt(Instant.EPOCH);
        assertEquals(ErrorCode.REJOIN_CODE_INVALID_OR_EXPIRED, assertThrows(BadRequestException.class, () -> join.joinTeam(request(issued.code(), null))).getErrorCode());
        guest.setDeviceId("retired:old");
        assertNull(recovery.enroll(guest.getId(), GuestProof.secret()));
    }
}
