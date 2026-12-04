package com.prayer.pointfinder.websocket;

import com.prayer.pointfinder.config.WebSocketConfig;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.prayer.pointfinder.entity.User;
import com.prayer.pointfinder.entity.UserRole;
import com.prayer.pointfinder.entity.Game;
import com.prayer.pointfinder.realtime.RealtimeEvent;
import com.prayer.pointfinder.realtime.RealtimeDispatcher;
import com.prayer.pointfinder.repository.GameRepository;
import com.prayer.pointfinder.repository.PlayerRepository;
import com.prayer.pointfinder.repository.UserRepository;
import com.prayer.pointfinder.security.JwtTokenProvider;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.core.task.SyncTaskExecutor;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.MessageHandler;
import org.springframework.messaging.SubscribableChannel;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.messaging.simp.config.ChannelRegistration;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.junit.jupiter.web.SpringJUnitWebConfig;
import org.springframework.web.socket.config.annotation.WebSocketMessageBrokerConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketTransportRegistration;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.TextMessage;
import org.springframework.http.HttpHeaders;
import org.springframework.http.server.ServerHttpRequest;
import io.jsonwebtoken.Jwts;

import java.security.Principal;
import java.net.URI;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Date;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.ArgumentMatchers.any;

@SpringJUnitWebConfig({WebSocketConfig.class, WebSocketAuthChannelInterceptor.class, StompAuthErrorHandler.class,
        RealtimeAccess.class, StompDeliveryGate.class, MobileWebSocketAuthHandshakeInterceptor.class,
        RealtimeBrokerAuthorizationTest.SynchronousChannels.class})
@TestPropertySource(properties = "app.cors.allowed-origins=http://localhost")
@MockitoBean(types = {BroadcastCodeThrottle.class, JwtTokenProvider.class, UserRepository.class,
        PlayerRepository.class, GameRepository.class})
class RealtimeBrokerAuthorizationTest {
    @Autowired @Qualifier("clientInboundChannel") MessageChannel inbound;
    @Autowired @Qualifier("clientOutboundChannel") SubscribableChannel outbound;
    @Autowired SimpMessagingTemplate publisher;
    @Autowired GameRepository games;
    @Autowired WebSocketConfig config;
    @Autowired JwtTokenProvider tokens;
    @Autowired UserRepository users;
    @Autowired PlayerRepository players;
    @Autowired RealtimeAccess access;
    @Autowired MobileWebSocketAuthHandshakeInterceptor handshake;

    @Autowired @Qualifier("subProtocolWebSocketHandler") WebSocketHandler protocol;

    @Test
    void bufferedFrameUsesCurrentGrantWhenTheWriterBecomesReady() throws Exception {
        var game = UUID.randomUUID();
        var user = UUID.randomUUID();
        var recipients = new com.prayer.pointfinder.realtime.RealtimeDelivery.Recipients(game,
                com.prayer.pointfinder.realtime.RealtimeDelivery.Group.OPERATORS, null);
        var socket = mock(WebSocketSession.class);
        when(socket.getId()).thenReturn("buffered");
        when(socket.getAcceptedProtocol()).thenReturn("v12.stomp");
        when(socket.isOpen()).thenReturn(true);
        when(socket.getAttributes()).thenReturn(new HashMap<>(Map.of(RealtimeGrant.ATTRIBUTE,
                new RealtimeGrant.Operator(user, 0, Instant.now().plusSeconds(60)))));
        var entered = new java.util.concurrent.CountDownLatch(1);
        var release = new java.util.concurrent.CountDownLatch(1);
        var writes = new java.util.concurrent.atomic.AtomicInteger();
        doAnswer(call -> {
            if (writes.incrementAndGet() == 1) {
                entered.countDown();
                assertThat(release.await(5, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
            }
            return null;
        }).when(socket).sendMessage(any());
        class Transport extends WebSocketTransportRegistration {
            WebSocketHandler handler() { return getDecoratorFactories().getFirst().decorate(protocol); }
        }
        var transport = new Transport();
        config.configureWebSocketTransport(transport);
        var handler = transport.handler();
        handler.afterConnectionEstablished(socket);
        var allowed = new java.util.concurrent.atomic.AtomicBoolean(true);
        when(games.hasRealtimeOperator(game, user, 0)).thenAnswer(call -> allowed.get());
        Runnable send = () -> {
            var headers = SimpMessageHeaderAccessor.create(SimpMessageType.MESSAGE);
            headers.setSessionId("buffered");
            headers.setSubscriptionId("events");
            headers.setDestination("/topic/games/" + game);
            headers.setHeader(com.prayer.pointfinder.realtime.RealtimeDelivery.Recipients.HEADER, recipients);
            outbound.send(MessageBuilder.createMessage(new byte[]{42}, headers.getMessageHeaders()));
        };
        try (var executor = java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor()) {
            var first = executor.submit(send);
            try {
                assertThat(entered.await(5, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
                executor.submit(send).get(5, java.util.concurrent.TimeUnit.SECONDS);
                allowed.set(false);
            } finally { release.countDown(); }
            first.get(5, java.util.concurrent.TimeUnit.SECONDS);
            assertThat(writes.get()).isEqualTo(1);
        } finally { handler.afterConnectionClosed(socket, org.springframework.web.socket.CloseStatus.NORMAL); }
    }

    @Test
    void brokerDeliversOnlyToTheAuthorizedSessionForEachGame() {
        Viewer first = connectViewer("FIRST");
        Viewer second = connectViewer("SECOND");

        subscribe(first, first.topic(), "own-game");
        subscribe(second, second.topic(), "own-game");
        assertThatThrownBy(() -> subscribe(first, first.topic() + "/unused/?", "nonliteral"))
                .hasRootCauseInstanceOf(AccessDeniedException.class);
        assertThatThrownBy(() -> subscribe(first, second.topic(), "other-game"))
                .hasRootCauseInstanceOf(AccessDeniedException.class);

        var recipients = new ArrayList<String>();
        MessageHandler capture = message -> {
            if (SimpMessageHeaderAccessor.getMessageType(message.getHeaders()) == SimpMessageType.MESSAGE) {
                recipients.add(SimpMessageHeaderAccessor.getSessionId(message.getHeaders()));
            }
        };
        outbound.subscribe(capture);
        try {
            publish(second, "game_status", Map.of("status", "live"));
            assertThat(recipients).containsExactly(second.session());
            publish(first, "game_status", Map.of("status", "live"));
            assertThat(recipients).containsExactly(second.session(), first.session());
            when(games.findByBroadcastCodeAndBroadcastEnabledTrue(first.session())).thenReturn(Optional.empty());
            publish(first, "game_status", Map.of("status", "ended"));
            assertThat(recipients).containsExactly(second.session(), first.session());
        } finally {
            outbound.unsubscribe(capture);
        }
    }

    private record Viewer(String session, String topic, Principal principal) { }

    private void publish(Viewer viewer, String type, Map<String, Object> data) {
        UUID game = UUID.fromString(viewer.topic().substring("/topic/games/".length()));
        new RealtimeDispatcher(publisher, mock()).dispatch(RealtimeEvent.all(game, type,
                Map.of("gameId", game, "type", type, "data", data)));
    }

    @Test
    void viewerReceivesOnlyPublicRefreshesWhileItsGrantExists() {
        Viewer viewer = connectViewer("BROADCAST");
        subscribe(viewer, viewer.topic(), "game");
        var messages = new ArrayList<String>();
        MessageHandler capture = message -> {
            if (SimpMessageHeaderAccessor.getMessageType(message.getHeaders()) == SimpMessageType.MESSAGE) {
                messages.add(new String((byte[]) message.getPayload(), java.nio.charset.StandardCharsets.UTF_8));
            }
        };
        outbound.subscribe(capture);
        try {
            publish(viewer, "activity", Map.of("teamId", UUID.randomUUID(), "message", "staff note"));
            publish(viewer, "location", Map.of("displayName", "Scout", "lat", 1.25));
            publish(viewer, "notification", Map.of("targetTeamId", UUID.randomUUID(), "message", "team note"));
            assertThat(messages).hasSize(2).allSatisfy(body -> assertThat(body).contains("\"data\":{}").doesNotContain("note", "Scout"));
            when(games.findByBroadcastCodeAndBroadcastEnabledTrue(viewer.session())).thenReturn(Optional.empty());
            publish(viewer, "game_status", Map.of("status", "ended"));
            assertThat(messages).hasSize(2);
        } finally {
            outbound.unsubscribe(capture);
        }
    }

    private Viewer connectViewer(String session) {
        UUID game = UUID.randomUUID();
        when(games.findByBroadcastCodeAndBroadcastEnabledTrue(session))
                .thenReturn(Optional.of(Game.builder().id(game).build()));
        return connect(game, session, "X-Broadcast-Code", session);
    }

    private Viewer connect(UUID game, String session, String header, String value) {
        var socket = mock(WebSocketSession.class);
        when(socket.getId()).thenReturn(session);
        var attributes = new HashMap<String, Object>();
        when(socket.getAttributes()).thenReturn(attributes);
        class Transport extends WebSocketTransportRegistration {
            WebSocketHandler handler() { return getDecoratorFactories().getFirst().decorate(mock(WebSocketHandler.class)); }
        }
        var transport = new Transport();
        config.configureWebSocketTransport(transport);
        try {
            transport.handler().afterConnectionEstablished(socket);
        } catch (Exception ex) {
            throw new AssertionError(ex);
        }
        var headers = StompHeaderAccessor.create(StompCommand.CONNECT);
        headers.setSessionId(session);
        headers.setSessionAttributes(attributes);
        headers.setNativeHeader(header, value);
        headers.setLeaveMutable(true);
        inbound.send(MessageBuilder.createMessage(new byte[0], headers.getMessageHeaders()));
        return new Viewer(session, RealtimeEvent.all(game, "game_config", Map.of()).destination(), headers.getUser());
    }

    @Test
    void existingGameSubscriptionsAndNativeSocketsReceiveTheSameAudienceViews() throws Exception {
        UUID game = UUID.randomUUID(), team = UUID.randomUUID(), otherTeam = UUID.randomUUID();
        UUID operator = UUID.randomUUID(), owner = UUID.randomUUID(), other = UUID.randomUUID();
        var operatorRow = User.builder().id(operator).role(UserRole.operator).build();
        when(users.findById(operator)).thenReturn(Optional.of(operatorRow));
        when(tokens.isCurrentFor("staff", operatorRow)).thenReturn(true);
        when(games.isUserOperator(game, operator)).thenReturn(true);
        when(games.hasRealtimeOperator(game, operator, 0)).thenReturn(true);
        when(players.hasRealtimeParticipation(owner, game, team)).thenReturn(true);
        when(players.hasRealtimeParticipation(other, game, otherTeam)).thenReturn(true);
        var hub = new MobileRealtimeHub(new ObjectMapper(), mock(), access);
        var mobile = new HashMap<String, List<String>>();
        var stomp = new HashMap<String, List<String>>();
        var requests = new HashMap<String, ServerHttpRequest>();
        for (var name : List.of("staff", "owner", "other")) {
            var isOperator = name.equals("staff");
            var claims = Jwts.claims().expiration(Date.from(Instant.now().plusSeconds(120)))
                    .add("teamId", (name.equals("owner") ? team : otherTeam).toString()).add("gameId", game.toString()).build();
            when(tokens.validateToken(name)).thenReturn(true);
            when(tokens.getTokenType(name)).thenReturn(isOperator ? "user" : "player");
            when(tokens.getClaims(name)).thenReturn(claims);
            when(tokens.getUserIdFromToken(name)).thenReturn(isOperator ? operator : name.equals("owner") ? owner : other);
            var connection = connect(game, name, "Authorization", "Bearer " + name);
            subscribe(connection, connection.topic(), "game");
            stomp.put(name, new ArrayList<>());
            var request = mock(ServerHttpRequest.class);
            var headers = new HttpHeaders();
            headers.setBearerAuth(name);
            when(request.getHeaders()).thenReturn(headers);
            when(request.getURI()).thenReturn(URI.create("http://localhost/ws/mobile?gameId=" + game));
            requests.put(name, request);
            var attrs = new HashMap<String, Object>();
            assertThat(handshake.beforeHandshake(request, mock(), null, attrs)).isTrue();
            var socket = mock(WebSocketSession.class);
            when(socket.getAttributes()).thenReturn(attrs);
            when(socket.isOpen()).thenReturn(true);
            var bodies = new ArrayList<String>();
            mobile.put(name, bodies);
            doAnswer(call -> bodies.add(call.<TextMessage>getArgument(0).getPayload())).when(socket).sendMessage(any());
            hub.register(game, socket);
        }
        MessageHandler capture = message -> {
            if (SimpMessageHeaderAccessor.getMessageType(message.getHeaders()) == SimpMessageType.MESSAGE) {
                stomp.get(SimpMessageHeaderAccessor.getSessionId(message.getHeaders())).add(
                        new String((byte[]) message.getPayload(), java.nio.charset.StandardCharsets.UTF_8));
            }
        };
        outbound.subscribe(capture);
        try {
            var dispatcher = new RealtimeDispatcher(publisher, hub);
            java.util.function.BiConsumer<String, Object> send = (type, data) -> dispatcher.dispatch(
                    RealtimeEvent.all(game, type, Map.of("type", type, "data", data, "stateVersion", 42)));
            send.accept("notification", Map.of("targetTeamId", team.toString(), "message", "team update"));
            send.accept("activity", Map.of("teamId", team, "message", "staff detail", "metadata", Map.of("field", 3)));
            send.accept("location", Map.of("playerId", owner, "lat", 2.5));
            for (var deliveries : List.of(stomp, mobile)) {
                assertThat(deliveries.get("staff")).hasSize(3);
                assertThat(deliveries.get("staff").get(0)).contains("team update");
                assertThat(deliveries.get("staff").get(1)).contains("staff detail", "metadata");
                assertThat(deliveries.get("staff").get(2)).contains("playerId", "2.5");
                assertThat(deliveries.get("owner")).hasSize(2);
                assertThat(deliveries.get("owner").get(0)).contains("team update");
                assertThat(deliveries.get("owner").get(1)).contains("\"data\":{}", "stateVersion").doesNotContain("metadata", "staff detail");
                assertThat(deliveries.get("other")).isEmpty();
            }
            when(players.hasRealtimeParticipation(owner, game, team)).thenReturn(false);
            when(games.hasRealtimeOperator(game, operator, 0)).thenReturn(false);
            send.accept("game_status", Map.of("status", "ended"));
            for (var deliveries : List.of(stomp, mobile)) {
                assertThat(deliveries.get("staff")).hasSize(3);
                assertThat(deliveries.get("owner")).hasSize(2);
                assertThat(deliveries.get("other")).singleElement().asString().contains("ended");
            }
            assertThat(handshake.beforeHandshake(requests.get("owner"), mock(), null, new HashMap<>())).isFalse();
            assertThat(handshake.beforeHandshake(requests.get("staff"), mock(), null, new HashMap<>())).isFalse();
        } finally {
            outbound.unsubscribe(capture);
        }
    }

    private void subscribe(Viewer viewer, String destination, String subscriptionId) {
        var headers = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
        headers.setSessionId(viewer.session());
        headers.setSubscriptionId(subscriptionId);
        headers.setDestination(destination);
        headers.setUser(viewer.principal());
        inbound.send(MessageBuilder.createMessage(new byte[0], headers.getMessageHeaders()));
    }

    @TestConfiguration(proxyBeanMethods = false)
    static class SynchronousChannels implements WebSocketMessageBrokerConfigurer {
        @Override public void configureClientInboundChannel(ChannelRegistration registration) {
            registration.executor(new SyncTaskExecutor());
        }
        @Override public void configureClientOutboundChannel(ChannelRegistration registration) {
            registration.executor(new SyncTaskExecutor());
        }
    }
}
