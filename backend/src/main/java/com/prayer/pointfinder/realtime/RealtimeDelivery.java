package com.prayer.pointfinder.realtime;

import com.prayer.pointfinder.dto.response.NotificationResponse;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

public record RealtimeDelivery(Recipients recipients, Map<String, Object> envelope) {
    public enum Group { EVERYONE, OPERATORS, PARTICIPANTS, TEAM_PLAYERS, VIEWERS }

    public record Recipients(UUID gameId, Group group, UUID teamId) {
        public static final String HEADER = "pointfinderRecipients";
    }

    public static List<RealtimeDelivery> project(RealtimeEvent event) {
        var full = event.envelope();
        var game = event.gameId();
        var operators = new RealtimeDelivery(new Recipients(game, Group.OPERATORS, null), full);
        if (event.audience() == RealtimeEvent.Audience.OPERATOR) return List.of(operators);
        if (event.audience() == RealtimeEvent.Audience.TEAM) {
            return List.of(new RealtimeDelivery(new Recipients(game, Group.PARTICIPANTS,
                    Objects.requireNonNull(event.teamId())), full));
        }
        return switch (event.type()) {
            case "notification" -> {
                Object data = full.get("data");
                if (!(data instanceof NotificationResponse) && (!(data instanceof Map<?, ?> fields)
                        || !fields.containsKey("targetTeamId"))) yield List.of(operators);
                UUID target = data instanceof NotificationResponse notification ? notification.targetTeamId()
                        : uuid(((Map<?, ?>) data).get("targetTeamId"));
                yield List.of(new RealtimeDelivery(new Recipients(game, Group.PARTICIPANTS, target), full));
            }
            case "activity" -> {
                UUID team = Objects.requireNonNull(uuid(((Map<?, ?>) full.get("data")).get("teamId")));
                var signal = signal(full);
                yield List.of(operators, new RealtimeDelivery(new Recipients(game, Group.TEAM_PLAYERS, team), signal),
                        new RealtimeDelivery(new Recipients(game, Group.VIEWERS, null), signal));
            }
            case "location", "presence" -> List.of(operators,
                    new RealtimeDelivery(new Recipients(game, Group.VIEWERS, null), signal(full)));
            case "game_config", "stage_unlock" -> List.of(
                    new RealtimeDelivery(new Recipients(game, Group.PARTICIPANTS, null), full),
                    new RealtimeDelivery(new Recipients(game, Group.VIEWERS, null), signal(full)));
            case "game_status" -> List.of(new RealtimeDelivery(new Recipients(game, Group.EVERYONE, null), full));
            default -> List.of(operators);
        };
    }

    private static UUID uuid(Object value) {
        return value == null ? null : UUID.fromString(value.toString());
    }

    private static Map<String, Object> signal(Map<String, Object> full) {
        var signal = new HashMap<String, Object>();
        for (String key : List.of("version", "type", "gameId", "emittedAt", "stateVersion")) {
            if (full.containsKey(key)) signal.put(key, full.get(key));
        }
        signal.put("data", Map.of());
        return signal;
    }
}
