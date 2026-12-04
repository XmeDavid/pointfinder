package com.prayer.pointfinder.websocket;

import com.prayer.pointfinder.realtime.RealtimeDelivery.Group;
import com.prayer.pointfinder.realtime.RealtimeDelivery.Recipients;
import com.prayer.pointfinder.repository.GameRepository;
import com.prayer.pointfinder.repository.PlayerRepository;
import org.junit.jupiter.api.Test;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketSession;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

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
    void fourReadyNativeWritersShareOneCheckButTheNextEventChecksAgain() throws Exception {
        var grant = new RealtimeGrant.Operator(account, 0, Instant.now().plusSeconds(60));
        var hub = new MobileRealtimeHub(new com.fasterxml.jackson.databind.ObjectMapper(), mock(), access);
        var sockets = java.util.stream.IntStream.range(0, 4).mapToObj(index -> socket(grant)).toList();
        for (var socket : sockets) {
            when(socket.isOpen()).thenReturn(true);
            hub.register(game, socket);
        }
        when(games.hasRealtimeOperator(game, account, 0)).thenReturn(true);
        var delivery = new com.prayer.pointfinder.realtime.RealtimeDelivery(everyone, Map.of("type", "game_status"));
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
