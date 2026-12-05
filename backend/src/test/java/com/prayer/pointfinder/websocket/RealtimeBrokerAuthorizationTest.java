package com.prayer.pointfinder.websocket;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.prayer.pointfinder.config.WebSocketConfig;
import com.prayer.pointfinder.entity.Game;
import com.prayer.pointfinder.entity.User;
import com.prayer.pointfinder.entity.UserRole;
import com.prayer.pointfinder.realtime.RealtimeDelivery.Group;
import com.prayer.pointfinder.realtime.RealtimeDelivery.Recipients;
import com.prayer.pointfinder.realtime.RealtimeDispatcher;
import com.prayer.pointfinder.realtime.RealtimeEvent;
import com.prayer.pointfinder.repository.GameRepository;
import com.prayer.pointfinder.repository.PlayerRepository;
import com.prayer.pointfinder.repository.UserRepository;
import com.prayer.pointfinder.security.JwtTokenProvider;
import com.prayer.pointfinder.security.RateLimitClientAddress;

import io.jsonwebtoken.Jwts;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.core.task.SyncTaskExecutor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.SubscribableChannel;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.messaging.simp.config.ChannelRegistration;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.junit.jupiter.web.SpringJUnitWebConfig;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.config.annotation.WebSocketMessageBrokerConfigurer;

import java.net.URI;
import java.security.Principal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

@SpringJUnitWebConfig({WebSocketConfig.class, WebSocketAuthChannelInterceptor.class, StompAuthErrorHandler.class,
        RealtimeAccess.class, MobileWebSocketAuthHandshakeInterceptor.class,
        RealtimeBrokerAuthorizationTest.SynchronousChannels.class})
@TestPropertySource(properties = "app.cors.allowed-origins=http://localhost")
@MockitoBean(types = {BroadcastCodeThrottle.class, JwtTokenProvider.class, UserRepository.class,
        PlayerRepository.class, GameRepository.class})
class RealtimeBrokerAuthorizationTest {
    @Autowired @Qualifier("clientInboundChannel") MessageChannel inbound;
    @Autowired @Qualifier("clientOutboundChannel") SubscribableChannel outbound;
    @Autowired SimpMessagingTemplate publisher;
    @Autowired GameRepository games;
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
        var recipients = new Recipients(game,
                Group.OPERATORS, null);
        var socket = mock(WebSocketSession.class);
        when(socket.getId()).thenReturn("buffered");
        when(socket.getAcceptedProtocol()).thenReturn("v12.stomp");
        when(socket.isOpen()).thenReturn(true);
        when(socket.getAttributes()).thenReturn(new HashMap<>(Map.of(RealtimeGrant.ATTRIBUTE,
                new RealtimeGrant.Operator(user, 0, Instant.now().plusSeconds(60)))));
        var entered = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        var writes = new AtomicInteger();
        doAnswer(call -> {
            if (writes.incrementAndGet() == 1) {
                entered.countDown();
                assertThat(release.await(5, TimeUnit.SECONDS)).isTrue();
            }
            return null;
        }).when(socket).sendMessage(any());
        protocol.afterConnectionEstablished(socket);
        var allowed = new AtomicBoolean(true);
        when(games.hasRealtimeOperator(game, user, 0)).thenAnswer(call -> allowed.get());
        Runnable send = () -> {
            var headers = SimpMessageHeaderAccessor.create(SimpMessageType.MESSAGE);
            headers.setSessionId("buffered");
            headers.setSubscriptionId("events");
            headers.setDestination("/topic/games/" + game);
            headers.setHeader(Recipients.HEADER, recipients);
            outbound.send(MessageBuilder.createMessage(new byte[]{42}, headers.getMessageHeaders()));
        };
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            var first = executor.submit(send);
            try {
                assertThat(entered.await(5, TimeUnit.SECONDS)).isTrue();
                executor.submit(send).get(5, TimeUnit.SECONDS);
                allowed.set(false);
            } finally { release.countDown(); }
            first.get(5, TimeUnit.SECONDS);
            assertThat(writes.get()).isEqualTo(1);
        } finally { protocol.afterConnectionClosed(socket, CloseStatus.NORMAL); }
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

        publish(second, "game_status", Map.of("status", "live"));
        assertThat(second.frames()).hasSize(1);
        assertThat(first.frames()).isEmpty();
        publish(first, "game_status", Map.of("status", "live"));
        assertThat(first.frames()).hasSize(1);
        when(games.existsByIdAndBroadcastCodeAndBroadcastEnabledTrue(first.game(), first.session())).thenReturn(false);
        publish(first, "game_status", Map.of("status", "ended"));
        assertThat(first.frames()).hasSize(1);
        assertThat(second.frames()).hasSize(1);
    }

    private record Viewer(UUID game, String session, String topic, Principal principal, Map<String, Object> attributes, List<String> frames) { }

    private void publish(Viewer viewer, String type, Map<String, Object> data) {
        UUID game = UUID.fromString(viewer.topic().substring("/topic/games/".length()));
        new RealtimeDispatcher(publisher, mock()).dispatch(RealtimeEvent.all(game, type,
                Map.of("gameId", game, "type", type, "data", data)));
    }

    @Test
    void viewerReceivesOnlyPublicRefreshesWhileItsGrantExists() {
        Viewer viewer = connectViewer("BROADCAST");
        subscribe(viewer, viewer.topic(), "game");
        var messages = viewer.frames();
        publish(viewer, "activity", Map.of("teamId", UUID.randomUUID(), "message", "staff note"));
        publish(viewer, "location", Map.of("displayName", "Scout", "lat", 1.25));
        publish(viewer, "notification", Map.of("targetTeamId", UUID.randomUUID(), "message", "team note"));
        assertThat(messages).hasSize(2).allSatisfy(body -> assertThat(body).contains("\"data\":{}").doesNotContain("note", "Scout"));
        when(games.existsByIdAndBroadcastCodeAndBroadcastEnabledTrue(viewer.game(), viewer.session())).thenReturn(false);
        publish(viewer, "game_status", Map.of("status", "ended"));
        assertThat(messages).hasSize(2);
    }

    private Viewer connectViewer(String session) {
        UUID game = UUID.randomUUID();
        when(games.existsByIdAndBroadcastCodeAndBroadcastEnabledTrue(game, session)).thenReturn(true);
        when(games.findByBroadcastCodeAndBroadcastEnabledTrue(session))
                .thenReturn(Optional.of(Game.builder().id(game).build()));
        return connect(game, session, "X-Broadcast-Code", session);
    }

    @Test
    void readyViewerCohortUsesOneReadOnTheActualSingleWorkerBroker() {
        var original = connectViewer("COHORT");
        var group = new ArrayList<Viewer>();
        for (int index = 0; index < 16; index++) {
            var viewer = connect(original.game(), "screen-" + index, "X-Broadcast-Code", "COHORT");
            subscribe(viewer, viewer.topic(), "refresh");
            group.add(viewer);
        }
        var reads = new AtomicInteger();
        when(games.existsByIdAndBroadcastCodeAndBroadcastEnabledTrue(original.game(), "COHORT"))
                .thenAnswer(call -> reads.incrementAndGet() == 1);
        publish(original, "game_status", Map.of("status", "live"));
        publish(original, "game_status", Map.of("status", "ended"));
        assertThat(reads.get()).isEqualTo(2);
        for (var viewer : group) assertThat(viewer.frames()).singleElement().asString().contains("live");
    }

    private Viewer connect(UUID game, String session, String header, String value) {
        var socket = mock(WebSocketSession.class);
        when(socket.getId()).thenReturn(session);
        var attributes = new HashMap<String, Object>();
        when(socket.getAttributes()).thenReturn(attributes);
        when(socket.getAcceptedProtocol()).thenReturn("v12.stomp");
        when(socket.isOpen()).thenReturn(true);
        var frames = new ArrayList<String>();
        try {
            doAnswer(call -> {
                var frame = call.<TextMessage>getArgument(0).getPayload();
                if (frame.startsWith("MESSAGE\n")) frames.add(frame);
                return null;
            }).when(socket).sendMessage(any());
            protocol.afterConnectionEstablished(socket);
            connections.add(socket);
        } catch (Exception ex) {
            throw new AssertionError(ex);
        }
        var headers = StompHeaderAccessor.create(StompCommand.CONNECT);
        headers.setSessionId(session);
        new RateLimitClientAddress().beforeHandshake(new ServletServerHttpRequest(new MockHttpServletRequest()),
                null, null, attributes);
        headers.setSessionAttributes(attributes);
        headers.setNativeHeader(header, value);
        headers.setLeaveMutable(true);
        inbound.send(MessageBuilder.createMessage(new byte[0], headers.getMessageHeaders()));
        return new Viewer(game, session, RealtimeEvent.all(game, "game_config", Map.of()).destination(), headers.getUser(), attributes, frames);
    }

    private final List<WebSocketSession> connections = new ArrayList<>();

    @AfterEach
    void closeConnections() throws Exception {
        for (var socket : connections) protocol.afterConnectionClosed(socket, CloseStatus.NORMAL);
    }

    @Test
    void existingGameSubscriptionsAndNativeSocketsReceiveTheSameAudienceViews() throws Exception {
        UUID game = UUID.randomUUID(), team = UUID.randomUUID(), otherTeam = UUID.randomUUID();
        UUID operator = UUID.randomUUID(), owner = UUID.randomUUID(), other = UUID.randomUUID();
        var operatorRow = User.builder().id(operator).role(UserRole.operator).build();
        when(users.findById(operator)).thenReturn(Optional.of(operatorRow));
        when(tokens.isCurrentFor("staff", operatorRow)).thenReturn(true);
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
            stomp.put(name, connection.frames());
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
    }

    private void subscribe(Viewer viewer, String destination, String subscriptionId) {
        var headers = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
        headers.setSessionId(viewer.session());
        headers.setSubscriptionId(subscriptionId);
        headers.setDestination(destination);
        headers.setUser(viewer.principal());
        headers.setSessionAttributes(viewer.attributes());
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
