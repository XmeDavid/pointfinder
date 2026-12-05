package com.prayer.pointfinder.websocket;

import com.prayer.pointfinder.realtime.RealtimeDelivery.Recipients;
import com.prayer.pointfinder.repository.GameRepository;
import com.prayer.pointfinder.repository.PlayerRepository;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketSession;

import java.io.IOException;
import java.util.UUID;
import java.util.function.Predicate;

@Component
@Slf4j
@RequiredArgsConstructor
public class RealtimeAccess {
    private final GameRepository games;
    private final PlayerRepository players;

    public boolean maySend(WebSocketSession session, Recipients recipients) {
        return maySend(session, recipients, grant -> current(grant, recipients.gameId()));
    }

    boolean maySend(WebSocketSession session, Recipients recipients, Predicate<RealtimeGrant> check) {
        if (!(session.getAttributes().get(RealtimeGrant.ATTRIBUTE) instanceof RealtimeGrant grant)
                || !grant.receives(recipients)) return false;
        try {
            if (grant.unexpired() && check.test(grant) && grant.unexpired()) return true;
            session.close(CloseStatus.POLICY_VIOLATION);
        } catch (IOException | RuntimeException ex) {
            log.warn("Realtime grant check or session close failed for game {} ({})", recipients.gameId(), ex.getClass().getSimpleName());
        }
        return false;
    }

    public boolean current(RealtimeGrant grant, UUID gameId) {
        return grant.unexpired() && currentScope(grant.scope(), gameId);
    }

    boolean currentScope(RealtimeGrant.Scope scope, UUID gameId) {
        return switch (scope) {
            case RealtimeGrant.Scope.Participation player -> player.game().equals(gameId)
                    && players.hasRealtimeParticipation(player.id(), gameId, player.team());
            case RealtimeGrant.Scope.Account operator -> games.hasRealtimeOperator(gameId, operator.id(), operator.version());
            case RealtimeGrant.Scope.Broadcast viewer -> viewer.game().equals(gameId)
                    && games.existsByIdAndBroadcastCodeAndBroadcastEnabledTrue(gameId, viewer.code());
        };
    }
}
