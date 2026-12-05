package com.prayer.pointfinder.service;

import java.util.Map;
import java.util.UUID;

sealed interface PushNotice {
    enum Kind { CHECK_IN, PENDING, SUBMISSION }
    String title();
    String body();
    Map<String, String> data();

    record Operator(UUID gameId, Kind kind, String title, String body, Map<String, String> data) implements PushNotice {}

    record Player(UUID noticeId, UUID gameId, UUID teamId, String title, String body) implements PushNotice {
        public Map<String, String> data() { return Map.of("gameId", gameId.toString()); }
    }
}
