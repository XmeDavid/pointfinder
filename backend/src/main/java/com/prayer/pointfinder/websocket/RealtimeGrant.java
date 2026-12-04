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

    default boolean unexpired() {
        return switch (this) {
            case Operator operator -> Instant.now().isBefore(operator.expires());
            case Player player -> Instant.now().isBefore(player.expires());
            case Viewer ignored -> true;
        };
    }

    sealed interface Scope {
        record Account(UUID id, int version) implements Scope {}
        record Participation(UUID id, UUID game, UUID team) implements Scope {}
        record Broadcast(UUID game, String code) implements Scope {
            @Override public String toString() { return "Broadcast[game=" + game + "]"; }
        }
    }

    default Scope scope() {
        return switch (this) {
            case Operator operator -> new Scope.Account(operator.id(), operator.version());
            case Player player -> new Scope.Participation(player.id(), player.game(), player.team());
            case Viewer viewer -> new Scope.Broadcast(viewer.game(), viewer.code());
        };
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
