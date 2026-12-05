package com.prayer.pointfinder.websocket;

import com.prayer.pointfinder.entity.UserRole;
import com.prayer.pointfinder.realtime.RealtimeEvent;
import com.prayer.pointfinder.repository.GameRepository;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.messaging.Message;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;

import java.security.Principal;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class RealtimeSubscriptionAuthorizationTest {
    private final UUID game = UUID.randomUUID();
    private final UUID team = UUID.randomUUID();
    private final UUID account = UUID.randomUUID();
    private final String gameTopic = RealtimeEvent.all(game, "game_config", Map.of()).destination();
    private final String review = RealtimeEvent.operator(game, "submission_status", Map.of()).destination();
    private final String leaderboard = RealtimeEvent.operator(game, "leaderboard", Map.of()).destination();
    private final String teamReview = RealtimeEvent.team(game, team, "submission_status", Map.of()).destination();
    private final String quizMonitor = RealtimeEvent.operator(game, "quiz_state_changed", Map.of()).destination();
    private final String quizTeam = RealtimeEvent.team(game, team, "quiz_state_changed", Map.of()).destination();

    @Mock GameRepository games;
    @Mock RealtimeAccess access;
    @InjectMocks WebSocketAuthChannelInterceptor interceptor;

    @Test
    void operatorAndAdminCanReadEachPublishedDestination() {
        allowOperator();
        for (var role : List.of(UserRole.operator, UserRole.admin)) {
            var user = authenticated(new WebSocketPrincipals.UserPrincipal(account, role));
            for (var destination : List.of(gameTopic, review, leaderboard, teamReview, quizMonitor, quizTeam)) {
                allowed(subscription(user, destination));
            }
        }
    }

    @Test
    void creatorRetainsOperatorAccessButAnUnassignedUserDoesNot() {
        allowOperator();
        allowed(subscription(authenticated(new WebSocketPrincipals.UserPrincipal(account, UserRole.operator)), review));
        denied(subscription(authenticated(new WebSocketPrincipals.UserPrincipal(UUID.randomUUID(), UserRole.operator)), review));
    }

    @Test
    void playerMayReadOwnGameAndTeamOnly() {
        when(access.current(new RealtimeGrant.Player(account, game, team, Instant.MAX), game)).thenReturn(true);
        var player = authenticated(new WebSocketPrincipals.PlayerPrincipal(account, game, team));
        allowed(subscription(player, gameTopic));
        allowed(subscription(player, teamReview));
        allowed(subscription(player, quizTeam));
        denied(subscription(player, quizMonitor));
        denied(subscription(player, RealtimeEvent.team(game, UUID.randomUUID(), "quiz_state_changed", Map.of()).destination()));
        denied(subscription(player, RealtimeEvent.team(UUID.randomUUID(), team, "quiz_state_changed", Map.of()).destination()));
        denied(subscription(player, leaderboard));
        denied(subscription(player, review));
        denied(subscription(player, RealtimeEvent.all(UUID.randomUUID(), "game_config", Map.of()).destination()));
        denied(subscription(player, RealtimeEvent.team(UUID.randomUUID(), team, "submission_status", Map.of()).destination()));
        denied(subscription(player, RealtimeEvent.team(game, UUID.randomUUID(), "submission_status", Map.of()).destination()));
    }

    @Test
    void broadcastGrantIsForOneGameWideDestinationOnly() {
        when(access.current(new RealtimeGrant.Viewer(game, "viewer"), game)).thenReturn(true);
        var viewer = authenticated(new WebSocketPrincipals.BroadcastPrincipal(game));
        allowed(subscription(viewer, gameTopic));
        denied(subscription(viewer, review));
        denied(subscription(viewer, leaderboard));
        denied(subscription(viewer, teamReview));
        denied(subscription(viewer, quizMonitor));
        denied(subscription(viewer, quizTeam));
        denied(subscription(viewer, RealtimeEvent.all(UUID.randomUUID(), "game_config", Map.of()).destination()));
    }

    @Test
    void subscribeRequiresAnAuthenticatedRealtimePrincipal() {
        var principal = new WebSocketPrincipals.PlayerPrincipal(account, game, team);
        denied(subscription(null, gameTopic));
        denied(subscription(UsernamePasswordAuthenticationToken.unauthenticated(principal, null), gameTopic));
        denied(subscription(authenticated("unrecognized"), gameTopic));
    }

    @Test
    void participantAccountCannotUseOperatorAccess() {
        denied(subscription(authenticated(new WebSocketPrincipals.UserPrincipal(account, UserRole.participant)), review));
        verifyNoInteractions(games);
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {" ", "/topic", "/topic/other", "/elsewhere", "/topic/games", "/topic/games/",
            "/topic/games//", "/topic/games/1-2-3-4-5", "/topic/games/not-a-uuid"})
    void rejectsMissingPrefixOrInvalidGameId(String destination) {
        denied(subscription(authenticated(new WebSocketPrincipals.UserPrincipal(account, UserRole.admin)), destination));
    }

    @ParameterizedTest
    @ValueSource(strings = {"/", "//operator/leaderboard", "/other", "/operator", "/operator/",
            "/operator/unpublished", "/operator/leaderboard/", "/operator/submission_status/extra", "/quiz_state_changed",
            "/operator/quiz_state_changed/extra", "/team/TEAM/quiz_state_changed/extra",
            "/team", "/team//submission_status", "/team/1-2-3-4-5/submission_status", "/team/TEAM",
            "/team/TEAM/leaderboard", "/team/TEAM/submission_status/extra", "/unused/*", "/unused/**",
            "/unused/?", "/unused/{fixture}"})
    void rejectsUnpublishedAndNonliteralSuffixesEvenForAdmins(String suffix) {
        var admin = authenticated(new WebSocketPrincipals.UserPrincipal(account, UserRole.admin));
        denied(subscription(admin, gameTopic + suffix.replace("TEAM", team.toString())));
    }

    @ParameterizedTest
    @EnumSource(value = StompCommand.class, mode = EnumSource.Mode.EXCLUDE,
            names = {"CONNECT", "SUBSCRIBE", "UNSUBSCRIBE", "DISCONNECT"})
    void rejectsOtherClientCommandsIncludingSend(StompCommand command) {
        var headers = StompHeaderAccessor.create(command);
        headers.setUser(authenticated(new WebSocketPrincipals.UserPrincipal(account, UserRole.admin)));
        headers.setDestination(gameTopic);
        denied(message(headers));
    }

    @Test
    void preservesHeartbeatUnsubscribeAndDisconnect() {
        allowed(message(StompHeaderAccessor.createForHeartbeat()));
        allowed(message(StompHeaderAccessor.create(StompCommand.UNSUBSCRIBE)));
        allowed(message(StompHeaderAccessor.create(StompCommand.DISCONNECT)));
    }

    @Test
    void rejectsUnclassifiedInboundMessages() {
        denied(MessageBuilder.withPayload(new byte[0]).build());
    }

    private static Principal authenticated(Object principal) {
        return UsernamePasswordAuthenticationToken.authenticated(principal, null, List.of());
    }

    private void allowOperator() {
        when(access.current(new RealtimeGrant.Operator(account, 0, Instant.MAX), game)).thenReturn(true);
    }

    private static Message<byte[]> subscription(Principal user, String destination) {
        var headers = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
        headers.setUser(user);
        if (user instanceof UsernamePasswordAuthenticationToken auth) {
            RealtimeGrant grant = switch (auth.getPrincipal()) {
                case WebSocketPrincipals.UserPrincipal op -> new RealtimeGrant.Operator(op.userId(), 0, Instant.MAX);
                case WebSocketPrincipals.PlayerPrincipal player -> new RealtimeGrant.Player(player.playerId(), player.gameId(), player.teamId(), Instant.MAX);
                case WebSocketPrincipals.BroadcastPrincipal viewer -> new RealtimeGrant.Viewer(viewer.gameId(), "viewer");
                default -> null;
            };
            if (grant != null) headers.setSessionAttributes(Map.of(RealtimeGrant.ATTRIBUTE, grant));
        }
        if (destination != null) headers.setDestination(destination);
        return message(headers);
    }

    private static Message<byte[]> message(StompHeaderAccessor headers) {
        return MessageBuilder.createMessage(new byte[0], headers.getMessageHeaders());
    }

    private void allowed(Message<byte[]> message) {
        assertSame(message, interceptor.preSend(message, null));
    }

    private void denied(Message<byte[]> message) {
        assertThrows(AccessDeniedException.class, () -> interceptor.preSend(message, null));
    }
}
