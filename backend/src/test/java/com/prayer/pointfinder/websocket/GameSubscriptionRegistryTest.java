package com.prayer.pointfinder.websocket;

import org.junit.jupiter.api.Test;
import org.springframework.messaging.Message;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.security.access.AccessDeniedException;

import java.util.UUID;

import static org.assertj.core.api.Assertions.*;

class GameSubscriptionRegistryTest {
    @Test void limitCoversAllDestinationsForOneGameAndReleasesOnUnsubscribeOrClose() {
        var registry = new GameSubscriptionRegistry(2);
        var topic = "/topic/games/" + UUID.randomUUID();
        var unrelated = "/topic/games/" + UUID.randomUUID();
        var first = frame(SimpMessageType.SUBSCRIBE, "one", "map", topic);
        var second = frame(SimpMessageType.SUBSCRIBE, "one", "quiz", topic + "/operator/quiz_state_changed");
        var third = frame(SimpMessageType.SUBSCRIBE, "two", "map", topic);
        registry.registerSubscription(first);
        registry.registerSubscription(first);
        registry.registerSubscription(second);
        assertThatThrownBy(() -> registry.registerSubscription(third)).isInstanceOf(AccessDeniedException.class);
        registry.registerSubscription(frame(SimpMessageType.SUBSCRIBE, "three", "map", unrelated));
        registry.unregisterSubscription(frame(SimpMessageType.UNSUBSCRIBE, "one", "map", topic));
        registry.registerSubscription(third);
        registry.unregisterAllSubscriptions("two");
        registry.registerSubscription(first);
        assertThat(registry.findSubscriptions(frame(SimpMessageType.MESSAGE, "", "", topic))).containsOnlyKeys("one");
    }

    private Message<?> frame(SimpMessageType type, String session, String id, String destination) {
        var headers = SimpMessageHeaderAccessor.create(type);
        headers.setSessionId(session);
        headers.setSubscriptionId(id);
        headers.setDestination(destination);
        return MessageBuilder.createMessage(new byte[0], headers.getMessageHeaders());
    }
}
