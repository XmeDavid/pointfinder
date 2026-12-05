package com.prayer.pointfinder.websocket;

import com.prayer.pointfinder.entity.Player;
import com.prayer.pointfinder.entity.User;
import com.prayer.pointfinder.entity.UserRole;
import com.prayer.pointfinder.repository.GameRepository;
import com.prayer.pointfinder.repository.PlayerRepository;
import com.prayer.pointfinder.repository.UserRepository;
import com.prayer.pointfinder.security.JwtTokenProvider;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.messaging.Message;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Instant;
import java.util.HashMap;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.CALLS_REAL_METHODS;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * STOMP CONNECT carries its token in the frame, not the HTTP request, so the HTTP
 * JWT filter never sees it. The interceptor must apply the same revocation rules:
 * a token minted before a token-version bump (block, password reset, role change)
 * or for a blocked account cannot open a realtime session.
 */
class WebSocketAuthChannelInterceptorTokenVersionTest {

    private JwtTokenProvider tokenProvider;
    private UserRepository userRepository;
    private PlayerRepository playerRepository;
    private WebSocketAuthChannelInterceptor interceptor;
    private User operator;

    @BeforeEach
    void setUp() {
        tokenProvider = new JwtTokenProvider();
        ReflectionTestUtils.setField(tokenProvider, "jwtSecret", "a-strong-test-secret-that-is-at-least-256-bits-long-for-hmac");
        ReflectionTestUtils.setField(tokenProvider, "allowInsecureSecret", false);
        ReflectionTestUtils.setField(tokenProvider, "accessTokenExpirationMs", 900000L);
        ReflectionTestUtils.setField(tokenProvider, "refreshTokenExpirationMs", 604800000L);
        tokenProvider.init();

        userRepository = mock(UserRepository.class);
        playerRepository = mock(PlayerRepository.class, CALLS_REAL_METHODS);
        interceptor = new WebSocketAuthChannelInterceptor(
                mock(BroadcastCodeThrottle.class), tokenProvider, userRepository,
                new RealtimeAccess(mock(), playerRepository), mock(GameRepository.class));

        operator = User.builder().id(UUID.randomUUID()).email("op@test.com").name("Op")
                .role(UserRole.operator).tokenVersion(0).build();
        when(userRepository.findById(operator.getId())).thenReturn(Optional.of(operator));
    }

    private Message<byte[]> connect(String token) {
        StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.CONNECT);
        accessor.setSessionAttributes(new HashMap<>());
        accessor.addNativeHeader("Authorization", "Bearer " + token);
        accessor.setLeaveMutable(true);
        return MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());
    }

    private String tokenAt(int version) {
        return tokenProvider.generateAccessToken(operator.getId(), operator.getEmail(), "operator", version);
    }

    @Test
    void aCurrentTokenConnects() {
        assertDoesNotThrow(() -> interceptor.preSend(connect(tokenAt(0)), null));
    }

    @Test
    void bothPlayerHandshakesRequireAnActiveParticipation() {
        Player player = Player.builder().id(UUID.randomUUID()).deviceId("phone").build();
        UUID team = UUID.randomUUID();
        UUID game = UUID.randomUUID();
        when(playerRepository.hasRealtimeParticipation(player.getId(), game, team)).thenAnswer(call -> player.participates());
        String token = tokenProvider.generatePlayerToken(player.getId(), team, game);
        MobileWebSocketAuthHandshakeInterceptor mobile = new MobileWebSocketAuthHandshakeInterceptor(
                tokenProvider, userRepository, new RealtimeAccess(mock(GameRepository.class), playerRepository));
        ServerHttpRequest request = mock(ServerHttpRequest.class);
        ServerHttpResponse response = mock(ServerHttpResponse.class);
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(token);
        when(request.getHeaders()).thenReturn(headers);
        var attributes = new HashMap<String, Object>();
        assertDoesNotThrow(() -> interceptor.preSend(connect(token), null));
        assertTrue(mobile.beforeHandshake(request, response, null, attributes));
        assertEquals(player.getId(), attributes.get("principalId"));

        player.setDeviceId("retired:phone");
        attributes.clear();
        assertThrows(AccessDeniedException.class, () -> interceptor.preSend(connect(token), null));
        assertFalse(mobile.beforeHandshake(request, response, null, attributes));
        assertTrue(attributes.isEmpty());
        verify(response).setStatusCode(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void aTokenMintedBeforeABlockCannotConnect() {
        String preBlock = tokenAt(0);
        operator.setBlockedAt(Instant.now());
        operator.setTokenVersion(1);
        assertThrows(AccessDeniedException.class, () -> interceptor.preSend(connect(preBlock), null));
    }

    @Test
    void aBlockedAccountCannotConnectEvenWithACurrentVersion() {
        operator.setBlockedAt(Instant.now());
        assertThrows(AccessDeniedException.class, () -> interceptor.preSend(connect(tokenAt(0)), null));
    }
}
