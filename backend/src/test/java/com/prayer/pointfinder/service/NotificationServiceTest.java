package com.prayer.pointfinder.service;

import com.prayer.pointfinder.dto.request.CreateNotificationRequest;
import com.prayer.pointfinder.dto.response.NotificationResponse;
import com.prayer.pointfinder.entity.*;
import com.prayer.pointfinder.exception.BadRequestException;
import com.prayer.pointfinder.exception.ResourceNotFoundException;
import com.prayer.pointfinder.repository.*;
import com.prayer.pointfinder.websocket.GameEventBroadcaster;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.context.ApplicationEventPublisher;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

import java.time.Instant;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class NotificationServiceTest {

    @Mock
    private GameNotificationRepository notificationRepository;
    @Mock
    private TeamRepository teamRepository;
    @Mock
    private UserRepository userRepository;
    @Mock
    private GameEventBroadcaster eventBroadcaster;
    @Mock
    private GameAccessService gameAccessService;

    @Mock private ApplicationEventPublisher events;

    @InjectMocks
    private NotificationService notificationService;

    private UUID gameId;
    private UUID teamId;
    private UUID userId;
    private User operator;
    private Game game;
    private Team team;

    @BeforeEach
    void setUp() {
        gameId = UUID.randomUUID();
        teamId = UUID.randomUUID();
        userId = UUID.randomUUID();

        operator = User.builder()
                .id(userId)
                .email("operator@example.com")
                .name("Operator")
                .passwordHash("hash")
                .role(UserRole.operator)
                .build();

        game = Game.builder()
                .id(gameId)
                .name("Test Game")
                .description("Desc")
                .status(GameStatus.live)
                .build();

        team = Team.builder()
                .id(teamId)
                .game(game)
                .name("Pathfinders")
                .joinCode("ABC1234")
                .color("#123456")
                .build();

        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(operator, null)
        );
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    // --- getNotificationsByGame ---

    @Test
    void getNotificationsByGameReturnsNotifications() {
        GameNotification notification = GameNotification.builder()
                .id(UUID.randomUUID())
                .game(game)
                .message("Hello teams!")
                .sentAt(Instant.now())
                .sentBy(operator)
                .build();

        when(notificationRepository.findByGameIdOrderBySentAtDesc(eq(gameId), any()))
                .thenReturn(List.of(notification));

        List<NotificationResponse> result = notificationService.getNotificationsByGame(gameId);

        assertEquals(1, result.size());
        assertEquals("Hello teams!", result.get(0).message());
        assertEquals(gameId, result.get(0).gameId());
        verify(gameAccessService).ensureCurrentUserCanAccessGame(gameId);
    }

    // --- createNotification: send to specific team ---

    @Test
    void createNotificationSendsToSpecificTeam() {
        CreateNotificationRequest request = new CreateNotificationRequest();
        request.setMessage("Go to base 3!");
        request.setTargetTeamId(teamId);

        when(gameAccessService.getAccessibleGame(gameId)).thenReturn(game);
        when(userRepository.findById(userId)).thenReturn(Optional.of(operator));
        when(teamRepository.findById(teamId)).thenReturn(Optional.of(team));
        when(notificationRepository.save(any(GameNotification.class))).thenAnswer(invocation -> {
            GameNotification saved = invocation.getArgument(0);
            saved.setId(UUID.randomUUID());
            return saved;
        });

        NotificationResponse response = notificationService.createNotification(gameId, request);

        assertNotNull(response.id());
        assertEquals("Go to base 3!", response.message());
        assertEquals(teamId, response.targetTeamId());
        verify(eventBroadcaster).broadcastNotification(eq(gameId), any(NotificationResponse.class));
        verify(events).publishEvent(new PushNotice.Player(response.id(), gameId, teamId, game.getName(), response.message()));
    }

    // --- createNotification: send to all teams (broadcast) ---

    @Test
    void createNotificationBroadcastsToAllTeams() {
        CreateNotificationRequest request = new CreateNotificationRequest();
        request.setMessage("Game starts now!");
        request.setTargetTeamId(null);

        when(gameAccessService.getAccessibleGame(gameId)).thenReturn(game);
        when(userRepository.findById(userId)).thenReturn(Optional.of(operator));
        when(notificationRepository.save(any(GameNotification.class))).thenAnswer(invocation -> {
            GameNotification saved = invocation.getArgument(0);
            saved.setId(UUID.randomUUID());
            return saved;
        });

        NotificationResponse response = notificationService.createNotification(gameId, request);

        assertNotNull(response.id());
        assertNull(response.targetTeamId());
        verify(eventBroadcaster).broadcastNotification(eq(gameId), any(NotificationResponse.class));
        verify(events).publishEvent(new PushNotice.Player(response.id(), gameId, null, game.getName(), response.message()));
    }

    // --- createNotification: target team validation ---

    @Test
    void createNotificationRejectsTeamNotFound() {
        UUID nonExistentTeamId = UUID.randomUUID();

        CreateNotificationRequest request = new CreateNotificationRequest();
        request.setMessage("Hello");
        request.setTargetTeamId(nonExistentTeamId);

        when(gameAccessService.getAccessibleGame(gameId)).thenReturn(game);
        when(userRepository.findById(userId)).thenReturn(Optional.of(operator));
        when(teamRepository.findById(nonExistentTeamId)).thenReturn(Optional.empty());

        assertThrows(ResourceNotFoundException.class,
                () -> notificationService.createNotification(gameId, request));
    }

    @Test
    void createNotificationRejectsTeamFromDifferentGame() {
        UUID otherGameId = UUID.randomUUID();
        Game otherGame = Game.builder()
                .id(otherGameId)
                .name("Other Game")
                .description("Desc")
                .status(GameStatus.live)
                .build();

        Team otherTeam = Team.builder()
                .id(UUID.randomUUID())
                .game(otherGame)
                .name("Other Team")
                .joinCode("XYZ9999")
                .color("#654321")
                .build();

        CreateNotificationRequest request = new CreateNotificationRequest();
        request.setMessage("Hello");
        request.setTargetTeamId(otherTeam.getId());

        when(gameAccessService.getAccessibleGame(gameId)).thenReturn(game);
        when(userRepository.findById(userId)).thenReturn(Optional.of(operator));
        when(teamRepository.findById(otherTeam.getId())).thenReturn(Optional.of(otherTeam));

        BadRequestException ex = assertThrows(BadRequestException.class,
                () -> notificationService.createNotification(gameId, request));
        assertTrue(ex.getMessage().contains("does not belong"));
    }

    // --- createNotification: null pushPlatform skips push ---

}
