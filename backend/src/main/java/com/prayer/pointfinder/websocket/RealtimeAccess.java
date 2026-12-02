package com.prayer.pointfinder.websocket;

import com.prayer.pointfinder.repository.GameRepository;
import com.prayer.pointfinder.repository.PlayerRepository;
import com.prayer.pointfinder.realtime.RealtimeDelivery.Recipients;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketSession;

import java.io.IOException;
import java.time.Instant;
import java.util.UUID;

@Component
@Slf4j
@RequiredArgsConstructor
public class RealtimeAccess {
    private final GameRepository games;
    private final PlayerRepository players;

    public boolean maySend(WebSocketSession session, Recipients recipients) {
        if (!(session.getAttributes().get(RealtimeGrant.ATTRIBUTE) instanceof RealtimeGrant grant)
                || !grant.receives(recipients)) return false;
        try {
            if (current(grant, recipients.gameId())) return true;
            session.close(CloseStatus.POLICY_VIOLATION);
        } catch (IOException | RuntimeException ex) {
            log.warn("Realtime grant check or session close failed for game {} ({})", recipients.gameId(), ex.getClass().getSimpleName());
        }
        return false;
    }

    public boolean current(RealtimeGrant grant, UUID gameId) {
        return switch (grant) {
            case RealtimeGrant.Player player -> player.game().equals(gameId) && Instant.now().isBefore(player.expires())
                    && players.hasRealtimeParticipation(player.id(), gameId, player.team());
            case RealtimeGrant.Operator operator -> Instant.now().isBefore(operator.expires())
                    && games.hasRealtimeOperator(gameId, operator.id(), operator.version());
            case RealtimeGrant.Viewer viewer -> viewer.game().equals(gameId)
                    && games.findByBroadcastCodeAndBroadcastEnabledTrue(viewer.code())
                            .filter(game -> gameId.equals(game.getId())).isPresent();
        };
    }
}
