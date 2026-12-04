package com.prayer.pointfinder.websocket;

import com.prayer.pointfinder.entity.UserRole;
import com.prayer.pointfinder.repository.GameRepository;
import org.junit.jupiter.api.Test;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;

import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class OrgCreatorDeliveryGuardTest {
    @Test void existingSubscriptionStopsReceivingWhenTheImplicitGrantEnds() {
        var games = mock(GameRepository.class);
        var guard = new OrgCreatorDeliveryGuard(games);
        UUID user = UUID.randomUUID(), game = UUID.randomUUID();
        when(games.existsByIdAndCreatedByIdAndOrganizationIsNotNull(game, user)).thenReturn(true);
        var subscription = SimpMessageHeaderAccessor.create(SimpMessageType.SUBSCRIBE);
        subscription.setSessionId("session");
        subscription.setUser(new UsernamePasswordAuthenticationToken(new WebSocketPrincipals.UserPrincipal(user, UserRole.operator), null));
        subscription.setDestination("/topic/games/" + game + "/operator/config");
        guard.preSend(MessageBuilder.createMessage("", subscription.getMessageHeaders()), null);
        var outbound = SimpMessageHeaderAccessor.create(SimpMessageType.MESSAGE);
        outbound.setSessionId("session");
        outbound.setDestination(subscription.getDestination());
        var message = MessageBuilder.createMessage("refresh", outbound.getMessageHeaders());
        when(games.isDepartedImplicitCreator(game, user)).thenReturn(false, true);
        assertSame(message, guard.preSend(message, null));
        assertNull(guard.preSend(message, null));
    }
}
