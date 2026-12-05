package com.prayer.pointfinder.websocket;

import com.prayer.pointfinder.realtime.RealtimeDelivery.Recipients;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.SubscribableChannel;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.web.socket.WebSocketMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;
import org.springframework.web.socket.handler.WebSocketSessionDecorator;
import org.springframework.web.socket.messaging.SubProtocolWebSocketHandler;
import org.springframework.web.socket.sockjs.transport.session.AbstractSockJsSession;

import java.io.IOException;

public final class StompDeliveryGate extends SubProtocolWebSocketHandler {
    private final RealtimeAccess access;
    record Audience(Recipients recipients, ReadyGrantChecks checks, StompWriterBatch.Slot slot) {
        Audience(Recipients recipients, ReadyGrantChecks checks) { this(recipients, checks, null); }

        boolean allowed(RealtimeAccess access, WebSocketSession session) {
            return session.isOpen() && access.maySend(session, recipients, grant -> checks == null
                    ? access.current(grant, recipients.gameId()) : checks.forReadyCohort(grant, access, recipients.gameId()));
        }

        boolean atFinalWriter(RealtimeAccess access, WebSocketSession session) {
            if (slot != null && slot.atReadyWriter()) return allowed(access, session);
            return session.isOpen() && access.maySend(session, recipients);
        }
    }
    private final ThreadLocal<Audience> encoding = new ThreadLocal<>();

    public StompDeliveryGate(MessageChannel inbound, SubscribableChannel outbound, RealtimeAccess access) {
        super(inbound, outbound);
        this.access = access;
    }

    @Override public void handleMessage(Message<?> message) {
        var headers = message.getHeaders();
        var previous = encoding.get();
        try {
            if (SimpMessageHeaderAccessor.getMessageType(headers) == SimpMessageType.MESSAGE) {
                var recipients = headers.get(Recipients.HEADER, Recipients.class);
                if (recipients == null) return;
                var slot = StompWriterBatch.current();
                encoding.set(new Audience(recipients, slot == null ? null : slot.checks, slot));
            } else {
                encoding.remove();
            }
            super.handleMessage(message);
        } finally {
            if (previous == null) encoding.remove(); else encoding.set(previous);
        }
    }

    private record Pending(WebSocketMessage<?> frame, Audience audience) implements WebSocketMessage<Object> {
        @Override public Object getPayload() { return frame.getPayload(); }
        @Override public int getPayloadLength() { return frame.getPayloadLength(); }
        @Override public boolean isLast() { return frame.isLast(); }
    }

    @Override protected WebSocketSession decorateSession(WebSocketSession session) {
        var writer = new WebSocketSessionDecorator(session) {
            @Override public void sendMessage(WebSocketMessage<?> message) throws IOException {
                if (message instanceof Pending pending) {
                    var audience = pending.audience();
                    if (WebSocketSessionDecorator.unwrap(session) instanceof AbstractSockJsSession sockJs) {
                        if (pending.frame() instanceof TextMessage text && sockJs.getSockJsServiceConfig().getMessageCodec() instanceof SockJsDeliveryCodec codec) {
                            super.sendMessage(codec.defer(text, audience, access, session));
                        }
                    } else if (audience.atFinalWriter(access, session)) {
                        super.sendMessage(pending.frame());
                    }
                } else {
                    super.sendMessage(message);
                }
            }
        };
        return new ConcurrentWebSocketSessionDecorator(writer, getSendTimeLimit(), getSendBufferSizeLimit()) {
            @Override public void sendMessage(WebSocketMessage<?> frame) throws IOException {
                var audience = encoding.get();
                if (audience == null) super.sendMessage(frame);
                else if (session.getAttributes().get(RealtimeGrant.ATTRIBUTE) instanceof RealtimeGrant grant
                        && grant.receives(audience.recipients())) super.sendMessage(new Pending(frame, audience));
            }
        };
    }
}
