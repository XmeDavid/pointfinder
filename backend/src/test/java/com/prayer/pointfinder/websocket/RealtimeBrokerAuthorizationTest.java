package com.prayer.pointfinder.websocket;

import com.prayer.pointfinder.config.WebSocketConfig;
import com.prayer.pointfinder.entity.Game;
import com.prayer.pointfinder.realtime.RealtimeEvent;
import com.prayer.pointfinder.repository.GameRepository;
import com.prayer.pointfinder.repository.PlayerRepository;
import com.prayer.pointfinder.repository.UserRepository;
import com.prayer.pointfinder.security.JwtTokenProvider;
import com.prayer.pointfinder.security.RateLimitClientAddress;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.core.task.SyncTaskExecutor;
import org.springframework.http.server.ServletServerHttpRequest;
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
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.junit.jupiter.web.SpringJUnitWebConfig;
import org.springframework.web.socket.config.annotation.WebSocketMessageBrokerConfigurer;

import java.security.Principal;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.when;

@SpringJUnitWebConfig({WebSocketConfig.class, WebSocketAuthChannelInterceptor.class, StompAuthErrorHandler.class, OrgCreatorDeliveryGuard.class,
        RealtimeBrokerAuthorizationTest.SynchronousChannels.class})
@TestPropertySource(properties = "app.cors.allowed-origins=http://localhost")
@MockitoBean(types = {BroadcastCodeThrottle.class, JwtTokenProvider.class, UserRepository.class,
        PlayerRepository.class, GameRepository.class})
class RealtimeBrokerAuthorizationTest {
    @Autowired @Qualifier("clientInboundChannel") MessageChannel inbound;
    @Autowired @Qualifier("clientOutboundChannel") SubscribableChannel outbound;
    @Autowired SimpMessagingTemplate publisher;
    @Autowired GameRepository games;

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
            publisher.convertAndSend(second.topic(), "second game");
            assertThat(recipients).containsExactly(second.session());
            publisher.convertAndSend(first.topic(), "first game");
            assertThat(recipients).containsExactly(second.session(), first.session());
        } finally {
            outbound.unsubscribe(capture);
        }
    }

    private record Viewer(String session, String topic, Principal principal) { }

    private Viewer connectViewer(String session) {
        UUID game = UUID.randomUUID();
        when(games.findByBroadcastCodeAndBroadcastEnabledTrue(session))
                .thenReturn(Optional.of(Game.builder().id(game).build()));
        var headers = StompHeaderAccessor.create(StompCommand.CONNECT);
        headers.setSessionId(session);
        var attributes = new HashMap<String, Object>();
        new RateLimitClientAddress().beforeHandshake(new ServletServerHttpRequest(new MockHttpServletRequest()),
                null, null, attributes);
        headers.setSessionAttributes(attributes);
        headers.setNativeHeader("X-Broadcast-Code", session);
        headers.setLeaveMutable(true);
        inbound.send(MessageBuilder.createMessage(new byte[0], headers.getMessageHeaders()));
        return new Viewer(session, RealtimeEvent.all(game, "game_config", Map.of()).destination(), headers.getUser());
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
