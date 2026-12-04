package com.prayer.pointfinder.websocket;

import com.prayer.pointfinder.entity.UserRole;
import com.prayer.pointfinder.repository.GameRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.context.event.EventListener;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.messaging.SessionDisconnectEvent;

import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

@Component
@RequiredArgsConstructor
public class OrgCreatorDeliveryGuard implements ChannelInterceptor {
    private final GameRepository games;
    private final Map<String, Map<UUID, UUID>> creatorGames = new ConcurrentHashMap<>();

    @Override
    public Message<?> preSend(Message<?> message, MessageChannel channel) {
        var headers = message.getHeaders();
        var type = SimpMessageHeaderAccessor.getMessageType(headers);
        String session = SimpMessageHeaderAccessor.getSessionId(headers);
        if (session == null) return message;
        if (type == SimpMessageType.SUBSCRIBE && SimpMessageHeaderAccessor.getUser(headers) instanceof Authentication auth
                && auth.getPrincipal() instanceof WebSocketPrincipals.UserPrincipal user && user.role() != UserRole.admin) {
            UUID game = gameId(SimpMessageHeaderAccessor.getDestination(headers));
            if (game != null && games.existsByIdAndCreatedByIdAndOrganizationIsNotNull(game, user.userId())) {
                creatorGames.computeIfAbsent(session, ignored -> new ConcurrentHashMap<>()).put(game, user.userId());
            }
        } else if (type == SimpMessageType.MESSAGE) {
            var watched = creatorGames.get(session);
            if (watched != null) {
                UUID game = gameId(SimpMessageHeaderAccessor.getDestination(headers));
                UUID user = game == null ? null : watched.get(game);
                if (user != null && games.isDepartedImplicitCreator(game, user)) return null;
            }
        }
        return message;
    }

    @EventListener
    public void disconnected(SessionDisconnectEvent event) { creatorGames.remove(event.getSessionId()); }

    private UUID gameId(String destination) {
        String prefix = "/topic/games/";
        if (destination == null || !destination.startsWith(prefix)) return null;
        String id = destination.substring(prefix.length()).split("/", 2)[0];
        try { return UUID.fromString(id); } catch (IllegalArgumentException invalid) { return null; }
    }
}
