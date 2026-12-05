package com.prayer.pointfinder.websocket;

import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.sockjs.frame.Jackson2SockJsMessageCodec;

import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Map;
import java.util.UUID;
import java.util.WeakHashMap;

public final class SockJsDeliveryCodec extends Jackson2SockJsMessageCodec {
    private static final String PREFIX = "pf-pending:";
    private record Deferred(String payload, StompDeliveryGate.Audience audience, RealtimeAccess access,
                            WeakReference<WebSocketSession> session) {}
    private final Map<String, Deferred> pending = Collections.synchronizedMap(new WeakHashMap<>());

    TextMessage defer(TextMessage frame, StompDeliveryGate.Audience audience, RealtimeAccess access, WebSocketSession session) {
        String ticket = PREFIX + UUID.randomUUID();
        pending.put(ticket, new Deferred(frame.getPayload(), audience, access, new WeakReference<>(session)));
        return new TextMessage(ticket);
    }

    @Override public String encode(String... messages) {
        var allowed = new ArrayList<String>(messages.length);
        for (String message : messages) {
            if (!message.startsWith(PREFIX)) {
                allowed.add(message);
                continue;
            }
            var deferred = pending.remove(message);
            if (deferred == null) continue;
            var session = deferred.session().get();
            if (session != null && deferred.audience().atFinalWriter(deferred.access(), session)) allowed.add(deferred.payload());
        }
        return allowed.isEmpty() ? "h" : super.encode(allowed.toArray(String[]::new));
    }
}
