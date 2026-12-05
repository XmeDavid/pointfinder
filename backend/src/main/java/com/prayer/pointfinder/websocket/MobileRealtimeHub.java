package com.prayer.pointfinder.websocket;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.prayer.pointfinder.realtime.RealtimeDelivery;
import com.prayer.pointfinder.service.RealtimeMetricsService;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;

import java.io.IOException;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.Phaser;
import java.util.concurrent.Semaphore;
import java.util.function.Predicate;

/**
 * Tracks mobile-native websocket sessions per game and broadcasts JSON payloads.
 *
 * <p>P0 Track 2 Slice 5 — every register/unregister call also emits the
 * corresponding {@code realtime.mobile.*} Micrometer events through
 * {@link RealtimeMetricsService}. {@code clientId} is the authenticated
 * principal id captured by {@code MobileWebSocketAuthHandshakeInterceptor}
 * in the session attributes; connect/disconnect from the same principal
 * within the metrics service reconnect window is classified as a
 * reconnect. See docs/product/contracts.md section "Realtime, audit and operations".
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class MobileRealtimeHub {

    private final ObjectMapper objectMapper;
    private final RealtimeMetricsService realtimeMetricsService;
    private final RealtimeAccess access;

    private static final int MAX_SESSIONS_PER_GAME = 200;

    private final Map<UUID, Set<WebSocketSession>> sessionsByGame = new ConcurrentHashMap<>();
    // Reverse mapping for O(1) lookup during unregister
    private record Writer(UUID game, Semaphore permit) {}
    private final Map<WebSocketSession, Writer> gameBySession = new ConcurrentHashMap<>();

    public void register(UUID gameId, WebSocketSession session) {
        Set<WebSocketSession> sessions = sessionsByGame.computeIfAbsent(gameId, ignored -> ConcurrentHashMap.newKeySet());
        if (sessions.size() >= MAX_SESSIONS_PER_GAME) {
            log.warn("WebSocket connection limit reached for game {} ({} sessions), rejecting", gameId, sessions.size());
            // Still record the rejected connect so dashboards surface capacity
            // ceilings — tagged as a disconnect with reason=limit_exceeded so
            // the raw connect counter is not over-reported.
            realtimeMetricsService.recordMobileDisconnect(gameId, extractClientId(session), "limit_exceeded");
            try { session.close(); } catch (IOException ignored2) {}
            return;
        }
        sessions.add(session);
        gameBySession.put(session, new Writer(gameId, new Semaphore(1)));
        realtimeMetricsService.recordMobileConnect(gameId, extractClientId(session));
        log.debug("Mobile realtime session connected for game {} (sessions={})", gameId, sessions.size());
    }

    public void unregister(WebSocketSession session) {
        unregister(session, "client_close");
    }

    public void unregister(WebSocketSession session, String reason) {
        Writer writer = gameBySession.remove(session);
        if (writer != null) {
            UUID gameId = writer.game();
            Set<WebSocketSession> sessions = sessionsByGame.get(gameId);
            if (sessions != null) {
                sessions.remove(session);
                if (sessions.isEmpty()) {
                    sessionsByGame.remove(gameId);
                }
            }
            realtimeMetricsService.recordMobileDisconnect(gameId, extractClientId(session), reason);
        }
    }

    private static String extractClientId(WebSocketSession session) {
        Object principalId = session.getAttributes().get("principalId");
        if (principalId == null) {
            return null;
        }
        return principalId.toString();
    }

    public void deliver(RealtimeDelivery delivery) {
        UUID gameId = delivery.recipients().gameId();
        Set<WebSocketSession> sessions = sessionsByGame.get(gameId);
        if (sessions == null || sessions.isEmpty()) {
            return;
        }

        final String json;
        try {
            json = objectMapper.writeValueAsString(delivery.envelope());
        } catch (JsonProcessingException e) {
            log.warn("Failed to serialize mobile realtime payload for game {}: {}", gameId, e.getMessage());
            return;
        }

        TextMessage message = new TextMessage(json);
        var recipients = delivery.recipients();
        var ready = new ReadyGrantChecks();
        var targets = List.copyOf(sessions);
        if (targets.size() == 1) {
            var session = targets.getFirst();
            var writer = gameBySession.get(session);
            if (writer != null) {
                writer.permit().acquireUninterruptibly();
                write(writer, session, recipients, message, grant -> access.current(grant, gameId));
            }
            return;
        }
        var arrived = new Phaser(targets.size() + 1);
        try (var writers = Executors.newVirtualThreadPerTaskExecutor()) {
            for (var session : targets) {
                var writer = gameBySession.get(session);
                if (writer == null || !(session.getAttributes().get(RealtimeGrant.ATTRIBUTE) instanceof RealtimeGrant grant)
                        || !grant.receives(recipients)) {
                    arrived.arriveAndDeregister();
                    continue;
                }
                if (writer.permit().tryAcquire()) {
                    writers.execute(() -> {
                        var decision = ready.register(grant);
                        arrived.arriveAndDeregister();
                        write(writer, session, recipients, message, current -> current.equals(grant) && decision.join());
                    });
                } else {
                    arrived.arriveAndDeregister();
                    writers.execute(() -> {
                        writer.permit().acquireUninterruptibly();
                        write(writer, session, recipients, message, current -> access.current(current, gameId));
                    });
                }
            }
            arrived.arriveAndAwaitAdvance();
            ready.flush(access, gameId);
        }
    }

    @Scheduled(fixedRate = 60000)
    public void cleanupStaleSessions() {
        // Iterate the reverse map so we still have the (session, gameId)
        // pair and can emit a disconnect event for each swept session.
        // sessionsByGame may still contain the entry; unregister removes
        // it idempotently.
        gameBySession.entrySet().stream()
                .filter(entry -> !entry.getKey().isOpen())
                .toList()
                .forEach(entry -> unregister(entry.getKey(), "stale_cleanup"));
        sessionsByGame.entrySet().removeIf(entry -> entry.getValue().isEmpty());
    }

    private void write(Writer writer, WebSocketSession session, RealtimeDelivery.Recipients recipients,
                       TextMessage message, Predicate<RealtimeGrant> check) {
        try {
            if (!session.isOpen()) unregister(session, "socket_closed");
            else if (access.maySend(session, recipients, check)) session.sendMessage(message);
        } catch (IOException e) {
            log.debug("Failed to send mobile realtime message for game {}: {}", recipients.gameId(), e.getMessage());
            unregister(session, "send_failure");
        } finally {
            writer.permit().release();
        }
    }
}

