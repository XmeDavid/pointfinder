package com.prayer.pointfinder.websocket;

import org.springframework.messaging.Message;
import org.springframework.messaging.simp.broker.DefaultSubscriptionRegistry;
import org.springframework.security.access.AccessDeniedException;

import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

public final class GameSubscriptionRegistry extends DefaultSubscriptionRegistry {
    private final Map<String, Map<String, UUID>> sessions = new HashMap<>();
    private final Map<UUID, Integer> counts = new HashMap<>();
    private final int limit;

    public GameSubscriptionRegistry(int limit) { this.limit = limit; }

    @Override protected synchronized void addSubscriptionInternal(String sessionId, String subscriptionId, String destination, Message<?> message) {
        var game = WebSocketAuthChannelInterceptor.GameTopic.parse(destination).gameId();
        if (sessions.getOrDefault(sessionId, Map.of()).containsKey(subscriptionId)) return;
        if (counts.getOrDefault(game, 0) >= limit) throw new AccessDeniedException("Game subscription limit reached");
        super.addSubscriptionInternal(sessionId, subscriptionId, destination, message);
        sessions.computeIfAbsent(sessionId, ignored -> new HashMap<>()).put(subscriptionId, game);
        counts.merge(game, 1, Integer::sum);
    }

    @Override protected synchronized void removeSubscriptionInternal(String sessionId, String subscriptionId, Message<?> message) {
        super.removeSubscriptionInternal(sessionId, subscriptionId, message);
        var subscriptions = sessions.get(sessionId);
        if (subscriptions == null) return;
        var game = subscriptions.remove(subscriptionId);
        if (game != null) release(game);
        if (subscriptions.isEmpty()) sessions.remove(sessionId);
    }

    @Override public synchronized void unregisterAllSubscriptions(String sessionId) {
        super.unregisterAllSubscriptions(sessionId);
        var subscriptions = sessions.remove(sessionId);
        if (subscriptions != null) subscriptions.values().forEach(this::release);
    }

    private void release(UUID game) { counts.computeIfPresent(game, (ignored, count) -> count == 1 ? null : count - 1); }
}
