package com.prayer.pointfinder.websocket;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.prayer.pointfinder.realtime.RealtimeDelivery;
import com.prayer.pointfinder.realtime.RealtimeDelivery.Group;
import com.prayer.pointfinder.realtime.RealtimeDelivery.Recipients;
import com.prayer.pointfinder.repository.GameRepository;
import com.prayer.pointfinder.repository.PlayerRepository;

import org.junit.jupiter.api.Test;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

class RealtimeAccessTest {
    private final GameRepository games = mock();
    private final PlayerRepository players = mock();
    private final RealtimeAccess access = new RealtimeAccess(games, players);
    private final UUID game = UUID.randomUUID();
    private final UUID account = UUID.randomUUID();
    private final UUID team = UUID.randomUUID();
    private final Recipients everyone = new Recipients(game, Group.EVERYONE, null);

    @Test
    void aLaterWriterCannotReuseAnEarlierReadEvenWithinOneDispatch() throws Exception {
        var audience = new StompDeliveryGate.Audience(everyone, new ReadyGrantChecks());
        var grant = new RealtimeGrant.Operator(account, 0, Instant.now().plusSeconds(60));
        var session = socket(grant);
        when(session.isOpen()).thenReturn(true);
        var firstRead = new AtomicBoolean(true);
        var reading = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        when(games.hasRealtimeOperator(game, account, 0)).thenAnswer(call -> {
            if (!firstRead.getAndSet(false)) return false;
            reading.countDown();
            assertThat(release.await(5, TimeUnit.SECONDS)).isTrue();
            return true;
        });
        try (var workers = Executors.newVirtualThreadPerTaskExecutor()) {
            var first = workers.submit(() -> audience.atFinalWriter(access, session));
            try {
                assertThat(reading.await(5, TimeUnit.SECONDS)).isTrue();
                assertThat(workers.submit(() -> audience.atFinalWriter(access, session)).get(5, TimeUnit.SECONDS)).isFalse();
            } finally { release.countDown(); }
            assertThat(first.get(5, TimeUnit.SECONDS)).isTrue();
        }
        verify(games, times(2)).hasRealtimeOperator(game, account, 0);
    }

    @Test
    void sockJsPollingValidatesAtResponseEncoding() {
        var codec = new SockJsDeliveryCodec();
        var session = socket(new RealtimeGrant.Operator(account, 0, Instant.now().plusSeconds(60)));
        when(session.isOpen()).thenReturn(true);
        var audience = new StompDeliveryGate.Audience(everyone, null);
        var frame = new TextMessage("fixture");
        var first = codec.defer(frame, audience, access, session).getPayload();
        var second = codec.defer(frame, audience, access, session).getPayload();
        when(games.hasRealtimeOperator(game, account, 0)).thenReturn(true, false);
        assertThat(codec.encode(first)).isEqualTo("a[\"fixture\"]");
        assertThat(codec.encode(second)).isEqualTo("h");
        assertThat(codec.encode(first)).isEqualTo("h");
    }

    @Test
    void fourReadyNativeWritersShareOneCheckButTheNextEventChecksAgain() throws Exception {
        var hub = new MobileRealtimeHub(new ObjectMapper(), mock(), access);
        var sockets = IntStream.range(0, 4).mapToObj(index ->
                socket(new RealtimeGrant.Operator(account, 0, Instant.now().plusSeconds(60 + index)))).toList();
        for (var socket : sockets) {
            when(socket.isOpen()).thenReturn(true);
            hub.register(game, socket);
        }
        when(games.hasRealtimeOperator(game, account, 0)).thenReturn(true);
        var delivery = new RealtimeDelivery(everyone, Map.of("type", "game_status"));
        hub.deliver(delivery);
        verify(games).hasRealtimeOperator(game, account, 0);
        when(games.hasRealtimeOperator(game, account, 0)).thenReturn(false);
        hub.deliver(delivery);
        for (var socket : sockets) {
            verify(socket).sendMessage(any());
            verify(socket).close(CloseStatus.POLICY_VIOLATION);
        }
    }

    @Test
    void expiredCredentialsCloseForReconnectBeforeDelivery() throws Exception {
        for (RealtimeGrant grant : List.of(new RealtimeGrant.Operator(account, 0, Instant.EPOCH),
                new RealtimeGrant.Player(account, game, team, Instant.EPOCH))) {
            var socket = socket(grant);
            assertThat(access.maySend(socket, everyone)).isFalse();
            verify(socket).close(CloseStatus.POLICY_VIOLATION);
        }
        verifyNoInteractions(games, players);
    }

    @Test
    void unavailableGrantStoreDropsTheFrameWithoutUsingPreviousSuccess() {
        var socket = socket(new RealtimeGrant.Operator(account, 1, Instant.now().plusSeconds(60)));
        when(games.hasRealtimeOperator(game, account, 1)).thenReturn(true).thenThrow(new IllegalStateException());
        assertThat(access.maySend(socket, everyone)).isTrue();
        assertThat(access.maySend(socket, everyone)).isFalse();
    }

    private WebSocketSession socket(RealtimeGrant grant) {
        WebSocketSession socket = mock();
        when(socket.getAttributes()).thenReturn(Map.of(RealtimeGrant.ATTRIBUTE, grant));
        return socket;
    }
}
