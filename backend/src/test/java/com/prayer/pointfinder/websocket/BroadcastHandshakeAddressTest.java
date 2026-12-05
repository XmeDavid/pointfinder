package com.prayer.pointfinder.websocket;

import com.prayer.pointfinder.config.WebSocketConfig;
import com.prayer.pointfinder.entity.Game;
import com.prayer.pointfinder.repository.GameRepository;
import com.prayer.pointfinder.security.RateLimitClientAddress;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.socket.config.annotation.StompEndpointRegistry;
import org.springframework.web.socket.config.annotation.StompWebSocketEndpointRegistration;
import org.springframework.web.socket.server.HandshakeInterceptor;

import java.util.HashMap;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

class BroadcastHandshakeAddressTest {
    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void unresolvedHandshakeDoesNotBlockTransportButCannotAuthorizeBroadcast(boolean servlet) {
        var request = new MockHttpServletRequest();
        request.setRemoteAddr("::");
        var attributes = new HashMap<String, Object>();
        attributes.put(RateLimitClientAddress.class.getName(), "unknown");
        assertTrue(new RateLimitClientAddress().beforeHandshake(servlet ? new ServletServerHttpRequest(request) : mock(),
                mock(), mock(), attributes));

        var throttle = mock(BroadcastCodeThrottle.class);
        var games = mock(GameRepository.class);
        var inbound = new WebSocketAuthChannelInterceptor(throttle, mock(), mock(), mock(), games);
        var connect = StompHeaderAccessor.create(StompCommand.CONNECT);
        connect.setSessionAttributes(attributes);
        connect.addNativeHeader("X-Broadcast-Code", "VIEWER");
        connect.addNativeHeader("X-Real-IP", "192.0.2.41");
        assertThrows(AccessDeniedException.class,
                () -> inbound.preSend(MessageBuilder.createMessage(new byte[0], connect.getMessageHeaders()), mock()));
        verifyNoInteractions(throttle, games);
    }

    @ParameterizedTest
    @ValueSource(strings = {"/ws", "/ws-native"})
    void connectUsesThePeerCapturedByTheRegisteredHandshake(String path) throws Exception {
        var throttle = mock(BroadcastCodeThrottle.class);
        var games = mock(GameRepository.class);
        var inbound = new WebSocketAuthChannelInterceptor(throttle, mock(), mock(), mock(), games);
        var config = new WebSocketConfig(inbound, mock());
        ReflectionTestUtils.setField(config, "allowedOrigins", "https://example.org");
        var registry = mock(StompEndpointRegistry.class);
        var endpoint = mock(StompWebSocketEndpointRegistration.class, RETURNS_SELF);
        var other = mock(StompWebSocketEndpointRegistration.class, RETURNS_SELF);
        when((path.equals("/ws") ? endpoint : other).withSockJS()).thenReturn(mock());
        when(registry.addEndpoint(anyString())).thenAnswer(invocation ->
                path.equals(invocation.getArgument(0)) ? endpoint : other);
        config.registerStompEndpoints(registry);

        var handshake = ArgumentCaptor.forClass(HandshakeInterceptor.class);
        verify(endpoint).addInterceptors(handshake.capture());
        var request = new MockHttpServletRequest();
        request.setRemoteAddr("192.0.2.41");
        request.addHeader("X-Forwarded-For", "198.51.100.41");
        var attributes = new HashMap<String, Object>();
        assertTrue(handshake.getValue().beforeHandshake(new ServletServerHttpRequest(request), mock(), mock(), attributes));

        var connect = StompHeaderAccessor.create(StompCommand.CONNECT);
        connect.setSessionId("viewer-session");
        connect.setSessionAttributes(attributes);
        connect.addNativeHeader("X-Broadcast-Code", "VIEWER");
        connect.addNativeHeader("X-Real-IP", "198.51.100.42");
        connect.setLeaveMutable(true);
        when(games.findByBroadcastCodeAndBroadcastEnabledTrue("VIEWER"))
                .thenReturn(Optional.of(Game.builder().id(UUID.randomUUID()).build()));
        inbound.preSend(MessageBuilder.createMessage(new byte[0], connect.getMessageHeaders()), mock());
        verify(throttle).enforce("192.0.2.41");
    }
}
