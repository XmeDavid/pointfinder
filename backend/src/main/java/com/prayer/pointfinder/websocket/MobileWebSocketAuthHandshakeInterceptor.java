package com.prayer.pointfinder.websocket;

import com.prayer.pointfinder.entity.User;
import com.prayer.pointfinder.repository.UserRepository;
import com.prayer.pointfinder.security.JwtTokenProvider;
import io.jsonwebtoken.Claims;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.stereotype.Component;
import org.springframework.util.MultiValueMap;
import org.springframework.util.StringUtils;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.server.HandshakeInterceptor;
import org.springframework.web.util.UriComponentsBuilder;

import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * Authorizes plain websocket handshakes for mobile realtime clients.
 *
 * <p>Auth rules:
 * <ul>
 *   <li>Player token: game scope is taken from token claims.</li>
 *   <li>User token (admin/operator): requires gameId query param and access validation.</li>
 * </ul>
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class MobileWebSocketAuthHandshakeInterceptor implements HandshakeInterceptor {

    private static final String QUERY_GAME_ID = "gameId";
    private final JwtTokenProvider tokenProvider;
    private final UserRepository userRepository;
    private final RealtimeAccess access;

    @Override
    public boolean beforeHandshake(
            ServerHttpRequest request,
            ServerHttpResponse response,
            WebSocketHandler wsHandler,
            Map<String, Object> attributes
    ) {
        String token = resolveToken(request);
        if (!StringUtils.hasText(token) || !tokenProvider.validateToken(token)) {
            response.setStatusCode(HttpStatus.UNAUTHORIZED);
            return false;
        }

        String tokenType = tokenProvider.getTokenType(token);
        if ("player".equals(tokenType)) {
            return authorizePlayer(token, response, attributes);
        }
        return authorizeUser(request, token, response, attributes);
    }

    @Override
    public void afterHandshake(
            ServerHttpRequest request,
            ServerHttpResponse response,
            WebSocketHandler wsHandler,
            Exception exception
    ) {
        // No-op.
    }

    private boolean authorizePlayer(String token, ServerHttpResponse response, Map<String, Object> attributes) {
        Claims claims = tokenProvider.getClaims(token);
        String gameIdValue = claims.get("gameId", String.class);
        String teamIdValue = claims.get("teamId", String.class);
        if (!StringUtils.hasText(gameIdValue) || !StringUtils.hasText(teamIdValue)) {
            response.setStatusCode(HttpStatus.FORBIDDEN);
            return false;
        }
        try {
            UUID gameId = UUID.fromString(gameIdValue);
            UUID teamId = UUID.fromString(teamIdValue);
            UUID playerId = tokenProvider.getUserIdFromToken(token);
            var grant = new RealtimeGrant.Player(playerId, gameId, teamId, claims.getExpiration().toInstant());
            if (!access.current(grant, gameId)) {
                response.setStatusCode(HttpStatus.UNAUTHORIZED);
                return false;
            }
            attributes.put(MobileRealtimeWebSocketHandler.ATTR_GAME_ID, gameId);
            attributes.put(RealtimeGrant.ATTRIBUTE, grant);
            attributes.put("principalType", "player");
            attributes.put("principalId", playerId);
            attributes.put("teamId", teamId);
            return true;
        } catch (IllegalArgumentException e) {
            response.setStatusCode(HttpStatus.FORBIDDEN);
            return false;
        }
    }

    private boolean authorizeUser(
            ServerHttpRequest request,
            String token,
            ServerHttpResponse response,
            Map<String, Object> attributes
    ) {
        MultiValueMap<String, String> params = UriComponentsBuilder.fromUri(request.getURI()).build().getQueryParams();
        String gameIdParam = params.getFirst(QUERY_GAME_ID);
        if (!StringUtils.hasText(gameIdParam)) {
            response.setStatusCode(HttpStatus.BAD_REQUEST);
            return false;
        }

        final UUID gameId;
        try {
            gameId = UUID.fromString(gameIdParam);
        } catch (IllegalArgumentException ex) {
            response.setStatusCode(HttpStatus.BAD_REQUEST);
            return false;
        }

        UUID userId = tokenProvider.getUserIdFromToken(token);
        Optional<User> userOpt = userRepository.findById(userId);
        if (userOpt.isEmpty()) {
            response.setStatusCode(HttpStatus.UNAUTHORIZED);
            return false;
        }

        User user = userOpt.get();
        if (!tokenProvider.isCurrentFor(token, user)) {
            response.setStatusCode(HttpStatus.UNAUTHORIZED);
            return false;
        }
        var grant = new RealtimeGrant.Operator(userId, tokenProvider.getTokenVersion(token),
                tokenProvider.getClaims(token).getExpiration().toInstant());
        if (!access.current(grant, gameId)) {
            response.setStatusCode(HttpStatus.FORBIDDEN);
            return false;
        }

        attributes.put(MobileRealtimeWebSocketHandler.ATTR_GAME_ID, gameId);
        attributes.put(RealtimeGrant.ATTRIBUTE, grant);
        attributes.put("principalType", "user");
        attributes.put("principalId", userId);
        return true;
    }

    private String resolveToken(ServerHttpRequest request) {
        String authHeader = request.getHeaders().getFirst(HttpHeaders.AUTHORIZATION);
        if (StringUtils.hasText(authHeader) && authHeader.startsWith("Bearer ")) {
            return authHeader.substring(7);
        }
        return null;
    }
}

