package com.prayer.pointfinder.websocket;

import com.prayer.pointfinder.entity.Game;
import com.prayer.pointfinder.entity.User;
import com.prayer.pointfinder.entity.UserRole;
import com.prayer.pointfinder.realtime.RealtimeEvent.Audience;
import com.prayer.pointfinder.repository.GameRepository;
import com.prayer.pointfinder.repository.PlayerRepository;
import com.prayer.pointfinder.repository.UserRepository;
import com.prayer.pointfinder.security.RateLimitClientAddress;
import com.prayer.pointfinder.security.JwtTokenProvider;
import io.jsonwebtoken.Claims;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpHeaders;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.util.List;
import java.util.UUID;
import java.util.regex.Pattern;

@Slf4j
@Component
@RequiredArgsConstructor
public class WebSocketAuthChannelInterceptor implements ChannelInterceptor {

    private static final String UUID_SEGMENT = "[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}";
    private static final Pattern GAME_TOPIC = Pattern.compile("/topic/games/(?<game>" + UUID_SEGMENT + ")"
            + "(?:/operator/(?<operator>submission_status|leaderboard|quiz_state_changed)"
            + "|/team/(?<team>" + UUID_SEGMENT + ")/(?:submission_status|quiz_state_changed))?");

    private final BroadcastCodeThrottle broadcastCodeThrottle;
    private final JwtTokenProvider tokenProvider;
    private final UserRepository userRepository;
    private final PlayerRepository playerRepository;
    private final GameRepository gameRepository;

    @Override
    public Message<?> preSend(Message<?> message, MessageChannel channel) {
        StompHeaderAccessor accessor = MessageHeaderAccessor.getAccessor(message, StompHeaderAccessor.class);
        if (accessor == null) {
            throw new AccessDeniedException("Expected a STOMP frame");
        }
        StompCommand command = accessor.getCommand();
        if (command == null && accessor.isHeartbeat()) {
            return message;
        }
        if (command == null) {
            throw new AccessDeniedException("Missing STOMP command");
        }
        switch (command) {
            case CONNECT -> authenticate(accessor);
            case SUBSCRIBE -> authorizeSubscribe(accessor);
            case UNSUBSCRIBE, DISCONNECT -> { }
            default -> throw new AccessDeniedException("Unsupported inbound STOMP command");
        }

        return message;
    }

    private void authenticate(StompHeaderAccessor accessor) {
        // Check for broadcast viewer first (no JWT required)
        List<String> broadcastHeaders = accessor.getNativeHeader("X-Broadcast-Code");
        String broadcastCode = (broadcastHeaders != null && !broadcastHeaders.isEmpty()) ? broadcastHeaders.get(0) : null;
        if (StringUtils.hasText(broadcastCode)) {
            authenticateBroadcastViewer(broadcastCode.toUpperCase(), accessor);
            return;
        }

        String token = extractToken(accessor);
        if (!StringUtils.hasText(token) || !tokenProvider.validateToken(token)) {
            throw new AccessDeniedException("Invalid or missing WebSocket token");
        }

        String tokenType = tokenProvider.getTokenType(token);
        if ("player".equals(tokenType)) {
            authenticatePlayer(token, accessor);
            return;
        }
        authenticateUser(token, accessor);
    }

    private void authenticateBroadcastViewer(String code, StompHeaderAccessor accessor) {
        String remoteIp = RateLimitClientAddress.fromSession(accessor.getSessionAttributes());
        broadcastCodeThrottle.enforce(remoteIp);

        var gameOpt = gameRepository.findByBroadcastCodeAndBroadcastEnabledTrue(code);
        if (gameOpt.isEmpty()) {
            broadcastCodeThrottle.recordFailure(remoteIp);
            throw new AccessDeniedException("Invalid broadcast code");
        }
        var game = gameOpt.get();
        accessor.getSessionAttributes().put(RealtimeGrant.ATTRIBUTE, new RealtimeGrant.Viewer(game.getId(), code));
        broadcastCodeThrottle.recordSuccess(remoteIp);
        WebSocketPrincipals.BroadcastPrincipal principal = new WebSocketPrincipals.BroadcastPrincipal(game.getId());
        var authorities = List.of(new SimpleGrantedAuthority("ROLE_BROADCAST_VIEWER"));
        UsernamePasswordAuthenticationToken authentication =
                new UsernamePasswordAuthenticationToken(principal, null, authorities);
        accessor.setUser(authentication);
    }

    private void authenticateUser(String token, StompHeaderAccessor accessor) {
        UUID userId = tokenProvider.getUserIdFromToken(token);
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new AccessDeniedException("WebSocket user not found"));
        if (!tokenProvider.isCurrentFor(token, user)) {
            throw new AccessDeniedException("WebSocket user token revoked");
        }

        WebSocketPrincipals.UserPrincipal principal = new WebSocketPrincipals.UserPrincipal(user.getId(), user.getRole());
        accessor.getSessionAttributes().put(RealtimeGrant.ATTRIBUTE, new RealtimeGrant.Operator(userId,
                tokenProvider.getTokenVersion(token), tokenProvider.getClaims(token).getExpiration().toInstant()));
        var authorities = List.of(new SimpleGrantedAuthority("ROLE_" + user.getRole().name().toUpperCase()));
        UsernamePasswordAuthenticationToken authentication =
                new UsernamePasswordAuthenticationToken(principal, null, authorities);
        accessor.setUser(authentication);
    }

    private void authenticatePlayer(String token, StompHeaderAccessor accessor) {
        UUID playerId = tokenProvider.getUserIdFromToken(token);
        Claims claims = tokenProvider.getClaims(token);
        String gameIdClaim = claims.get("gameId", String.class);
        if (!StringUtils.hasText(gameIdClaim)) {
            throw new AccessDeniedException("Player token missing game scope");
        }

        UUID gameId;
        try {
            gameId = UUID.fromString(gameIdClaim);
        } catch (IllegalArgumentException ex) {
            throw new AccessDeniedException("Invalid player game scope in token");
        }

        // Team id is REQUIRED on player tokens so team-scoped sub-topic
        // authorization and sanitized mobile fan-out can enforce ownership
        // without a round-trip to the player table on every SUBSCRIBE.
        String teamIdClaim = claims.get("teamId", String.class);
        if (!StringUtils.hasText(teamIdClaim)) {
            throw new AccessDeniedException("Player token missing team scope");
        }
        UUID teamId;
        try {
            teamId = UUID.fromString(teamIdClaim);
        } catch (IllegalArgumentException ex) {
            throw new AccessDeniedException("Invalid player team scope in token");
        }
        WebSocketPrincipals.PlayerPrincipal principal = new WebSocketPrincipals.PlayerPrincipal(playerId, gameId, teamId);
        if (!playerRepository.hasRealtimeParticipation(playerId, gameId, teamId)) {
            throw new AccessDeniedException("WebSocket participation is not current");
        }
        accessor.getSessionAttributes().put(RealtimeGrant.ATTRIBUTE, new RealtimeGrant.Player(playerId, gameId, teamId,
                claims.getExpiration().toInstant()));
        var authorities = List.of(new SimpleGrantedAuthority("ROLE_PLAYER"));
        UsernamePasswordAuthenticationToken authentication =
                new UsernamePasswordAuthenticationToken(principal, null, authorities);
        accessor.setUser(authentication);
    }

    private void authorizeSubscribe(StompHeaderAccessor accessor) {
        if (!(accessor.getUser() instanceof UsernamePasswordAuthenticationToken auth) || !auth.isAuthenticated()) {
            throw new AccessDeniedException("WebSocket user is not authenticated");
        }
        Object principal = auth.getPrincipal();
        GameTopic topic = GameTopic.parse(accessor.getDestination());

        if (principal instanceof WebSocketPrincipals.UserPrincipal userPrincipal) {
            authorizeUserSubscription(userPrincipal, topic.gameId());
            return;
        }

        if (principal instanceof WebSocketPrincipals.PlayerPrincipal playerPrincipal) {
            if (!topic.gameId().equals(playerPrincipal.gameId())) {
                throw new AccessDeniedException("Player cannot subscribe to another game topic");
            }
            if (topic.audience() == Audience.OPERATOR) {
                throw new AccessDeniedException("Player cannot subscribe to operator sub-topic");
            }
            if (topic.audience() == Audience.TEAM && !topic.teamId().equals(playerPrincipal.teamId())) {
                throw new AccessDeniedException("Player cannot subscribe to another team sub-topic");
            }
            return;
        }

        if (principal instanceof WebSocketPrincipals.BroadcastPrincipal broadcastPrincipal) {
            if (!topic.gameId().equals(broadcastPrincipal.gameId())) {
                throw new AccessDeniedException("Broadcast viewer cannot subscribe to another game topic");
            }
            if (topic.audience() != Audience.ALL) {
                throw new AccessDeniedException("Broadcast viewer cannot subscribe to scoped sub-topic");
            }
            return;
        }

        throw new AccessDeniedException("Unknown WebSocket principal");
    }

    private record GameTopic(UUID gameId, Audience audience, UUID teamId) {
        static GameTopic parse(String destination) {
            var match = GAME_TOPIC.matcher(destination == null ? "" : destination);
            if (!match.matches()) throw new AccessDeniedException("Invalid game topic destination");
            UUID gameId = UUID.fromString(match.group("game"));
            if (match.group("operator") != null) return new GameTopic(gameId, Audience.OPERATOR, null);
            String team = match.group("team");
            if (team != null) return new GameTopic(gameId, Audience.TEAM, UUID.fromString(team));
            return new GameTopic(gameId, Audience.ALL, null);
        }
    }

    private void authorizeUserSubscription(WebSocketPrincipals.UserPrincipal principal, UUID gameId) {
        if (principal.role() == UserRole.admin) {
            return;
        }
        if (principal.role() != UserRole.operator) {
            throw new AccessDeniedException("Operator access required");
        }

        UUID userId = principal.userId();
        if (gameRepository.isDepartedImplicitCreator(gameId, userId)) {
            throw new AccessDeniedException("User cannot subscribe to this game topic");
        }

        // Use a COUNT query to avoid lazy-loading the operators collection
        // (loading it outside a transaction causes LazyInitializationException
        // with open-in-view disabled)
        if (!gameRepository.isUserOperator(gameId, userId)) {
            // Also check if they're the game creator
            Game game = gameRepository.findById(gameId)
                    .orElseThrow(() -> new AccessDeniedException("Game not found"));
            boolean isCreator = game.getCreatedBy() != null && game.getCreatedBy().getId().equals(userId);
            if (!isCreator) {
                throw new AccessDeniedException("User cannot subscribe to this game topic");
            }
        }
    }

    private String extractToken(StompHeaderAccessor accessor) {
        List<String> authHeaders = accessor.getNativeHeader(HttpHeaders.AUTHORIZATION);
        String bearerToken = (authHeaders != null && !authHeaders.isEmpty()) ? authHeaders.get(0) : null;
        if (!StringUtils.hasText(bearerToken)) {
            return null;
        }

        if (bearerToken.startsWith("Bearer ")) {
            return bearerToken.substring(7);
        }
        return bearerToken;
    }


}
