package com.prayer.pointfinder.service;

import com.prayer.pointfinder.dto.request.CreateNotificationRequest;
import com.prayer.pointfinder.dto.response.NotificationResponse;
import com.prayer.pointfinder.entity.Game;
import com.prayer.pointfinder.entity.GameNotification;
import com.prayer.pointfinder.entity.Team;
import com.prayer.pointfinder.entity.User;
import com.prayer.pointfinder.exception.BadRequestException;
import com.prayer.pointfinder.exception.ResourceNotFoundException;
import com.prayer.pointfinder.repository.GameNotificationRepository;
import com.prayer.pointfinder.repository.TeamRepository;
import com.prayer.pointfinder.repository.UserRepository;
import com.prayer.pointfinder.security.SecurityUtils;
import com.prayer.pointfinder.util.NotificationMapper;
import com.prayer.pointfinder.websocket.GameEventBroadcaster;
import lombok.RequiredArgsConstructor;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import org.springframework.data.domain.PageRequest;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class NotificationService {

    private final GameNotificationRepository notificationRepository;
    private final TeamRepository teamRepository;
    private final UserRepository userRepository;
    private final GameEventBroadcaster eventBroadcaster;
    private final ApplicationEventPublisher events;
    private final GameAccessService gameAccessService;

    @Transactional(readOnly = true)
    public List<NotificationResponse> getNotificationsByGame(UUID gameId) {
        gameAccessService.ensureCurrentUserCanAccessGame(gameId);
        return notificationRepository.findByGameIdOrderBySentAtDesc(gameId, PageRequest.of(0, 500)).stream()
                .map(this::toResponse)
                .toList();
    }

    @Transactional(timeout = 10)
    public NotificationResponse createNotification(UUID gameId, CreateNotificationRequest request) {
        Game game = gameAccessService.getAccessibleGame(gameId);
        User currentUser = SecurityUtils.getCurrentUser();
        // Re-fetch user within transaction to get fresh entity with proper session
        UUID userId = currentUser.getId();
        currentUser = userRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("User", userId));

        Team targetTeam = null;
        if (request.getTargetTeamId() != null) {
            targetTeam = teamRepository.findById(request.getTargetTeamId())
                    .orElseThrow(() -> new ResourceNotFoundException("Team", request.getTargetTeamId()));
            if (!targetTeam.getGame().getId().equals(gameId)) {
                throw new BadRequestException("Target team does not belong to this game");
            }
        }

        GameNotification notification = GameNotification.builder()
                .game(game)
                .message(request.getMessage())
                .targetTeam(targetTeam)
                .sentAt(Instant.now())
                .sentBy(currentUser)
                .build();

        notification = notificationRepository.save(notification);

        // Broadcast via WebSocket
        NotificationResponse response = toResponse(notification);
        eventBroadcaster.broadcastNotification(gameId, response);

        events.publishEvent(new PushNotice.Player(notification.getId(), gameId, request.getTargetTeamId(),
                game.getName(), notification.getMessage()));
        return response;
    }

    private NotificationResponse toResponse(GameNotification n) {
        return NotificationMapper.toResponse(n);
    }
}
