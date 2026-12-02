package com.prayer.pointfinder.websocket;

import com.prayer.pointfinder.realtime.RealtimeDelivery.Recipients;

import java.time.Instant;
import java.util.UUID;

public sealed interface RealtimeGrant {
    String ATTRIBUTE = RealtimeGrant.class.getName();

    record Operator(UUID id, int version, Instant expires) implements RealtimeGrant {}
    record Player(UUID id, UUID game, UUID team, Instant expires) implements RealtimeGrant {}
    record Viewer(UUID game, String code) implements RealtimeGrant {
        @Override public String toString() { return "Viewer[game=" + game + "]"; }
    }

    default boolean receives(Recipients recipients) {
        return switch (recipients.group()) {
            case EVERYONE -> true;
            case OPERATORS -> this instanceof Operator;
            case PARTICIPANTS -> this instanceof Operator || (this instanceof Player player
                    && (recipients.teamId() == null || player.team().equals(recipients.teamId())));
            case TEAM_PLAYERS -> this instanceof Player player && player.team().equals(recipients.teamId());
            case VIEWERS -> this instanceof Viewer;
        };
    }
}
