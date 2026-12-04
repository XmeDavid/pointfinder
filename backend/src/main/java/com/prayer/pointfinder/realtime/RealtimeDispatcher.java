package com.prayer.pointfinder.realtime;

import com.prayer.pointfinder.websocket.MobileRealtimeHub;
import com.prayer.pointfinder.websocket.ReadyGrantChecks;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Component;

/**
 * Delivers one {@link RealtimeEvent} to the sockets attached to <em>this</em>
 * process: the STOMP simple broker (web, native STOMP) and the plain mobile
 * websocket hub. Used by {@code GameEventBroadcaster} for the instance that
 * produced the event and by {@link RealtimeOutboxConsumer} for every other
 * instance.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class RealtimeDispatcher {

    private final SimpMessagingTemplate messagingTemplate;
    private final MobileRealtimeHub mobileRealtimeHub;

    public void dispatch(RealtimeEvent event) {
        String destination = event.destination();
        log.debug("Dispatching {} ({}) to {}", event.type(), event.audience(), destination);
        for (var delivery : RealtimeDelivery.project(event)) {
            var headers = SimpMessageHeaderAccessor.create(SimpMessageType.MESSAGE);
            headers.setHeader(RealtimeDelivery.Recipients.HEADER, delivery.recipients());
            headers.setHeader(ReadyGrantChecks.HEADER, new ReadyGrantChecks());
            headers.setLeaveMutable(true);
            messagingTemplate.convertAndSend(destination, delivery.envelope(), headers.getMessageHeaders());
            mobileRealtimeHub.deliver(delivery);
        }
    }
}
