package com.prayer.pointfinder.service;

import com.prayer.pointfinder.dto.export.BaseExportDto;
import com.prayer.pointfinder.dto.export.ChallengeExportDto;
import com.prayer.pointfinder.dto.export.GameExportDto;
import com.prayer.pointfinder.dto.export.GameMetadataDto;
import com.prayer.pointfinder.dto.request.GameImportRequest;
import com.prayer.pointfinder.dto.response.GameResponse;
import com.prayer.pointfinder.dto.response.GameReadinessResponse.Code;
import com.prayer.pointfinder.dto.response.GameReadinessResponse.Issue;
import com.prayer.pointfinder.controller.GameController;
import com.prayer.pointfinder.entity.*;
import com.prayer.pointfinder.exception.BadRequestException;
import com.prayer.pointfinder.exception.ErrorCode;
import com.prayer.pointfinder.repository.*;
import com.prayer.pointfinder.websocket.GameEventBroadcaster;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class GameServiceTest {

    @Mock
    private GameRepository gameRepository;
    @Mock
    private PlayerRepository playerRepository;
    @Mock
    private com.prayer.pointfinder.xp.XpService xpService;
    @Mock
    private com.prayer.pointfinder.service.OrganizationService organizationService;
    @Mock
    private UserRepository userRepository;
    @Mock
    private BaseRepository baseRepository;
    @Mock
    private ChallengeRepository challengeRepository;
    @Mock
    private TeamRepository teamRepository;
    @Mock
    private AssignmentRepository assignmentRepository;
    @Mock
    private CheckInRepository checkInRepository;
    @Mock
    private SubmissionRepository submissionRepository;
    @Mock
    private TeamLocationRepository teamLocationRepository;
    @Mock
    private ActivityEventRepository activityEventRepository;
    @Mock
    private UploadSessionRepository uploadSessionRepository;
    @Mock
    private GameAccessService gameAccessService;
    @Mock
    private FileStorageService fileStorageService;
    @Mock
    private GameEventBroadcaster eventBroadcaster;
    @Mock
    private ChallengeAssignmentService challengeAssignmentService;
    @Mock
    private TeamVariableService teamVariableService;
    @Mock
    private com.prayer.pointfinder.service.QuotaService quotaService;
    @Mock
    private com.prayer.pointfinder.repository.GameLifecycleEventRepository lifecycleEventRepository;
    @Mock
    private BaseOrderService baseOrderService;
    @Mock
    private com.prayer.pointfinder.repository.UserTutorialProgressRepository progressRepository;
    @Mock
    private TeamVariableRepository teamVariableRepository;
    @Mock
    private ChallengeTeamVariableRepository challengeTeamVariableRepository;
    @Mock
    private GameTagRepository gameTagRepository;
    @Mock
    private StageRepository stageRepository;

    private GameService gameService;
    private GameImportExportService gameImportExportService;

    private User authenticatedUser;

    @BeforeEach
    void setUp() {
        authenticatedUser = User.builder()
                .id(UUID.randomUUID())
                .email("operator@example.com")
                .name("Operator")
                .passwordHash("hash")
                .role(UserRole.operator)
                .build();
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(authenticatedUser, null)
        );

        gameImportExportService = new GameImportExportService(
                gameRepository,
                userRepository,
                baseRepository,
                challengeRepository,
                teamRepository,
                assignmentRepository,
                teamVariableRepository,
                challengeTeamVariableRepository,
                gameAccessService,
                gameTagRepository,
                stageRepository,
                quotaService,
                organizationService, org.mockito.Mockito.mock(com.prayer.pointfinder.quiz.QuizCatalog.class)
        );

        gameService = new GameService(
                gameRepository, userRepository,
                gameAccessService, fileStorageService,
                eventBroadcaster, challengeAssignmentService,
                new GameProgressResetService(submissionRepository, checkInRepository,
                        activityEventRepository, uploadSessionRepository, teamLocationRepository, org.mockito.Mockito.mock(), stageRepository),
                new GameReadinessValidator(baseRepository, challengeRepository,
                        teamRepository, assignmentRepository, teamVariableService, stageRepository,
                        quotaService),
                quotaService, progressRepository, organizationService,
                xpService, submissionRepository, teamRepository, playerRepository, lifecycleEventRepository, baseOrderService,
                new GameListSummaryService(baseRepository, challengeRepository, teamRepository, submissionRepository)
        );

        // Default stub: exportGame calls this to build the tags section
        org.mockito.Mockito.lenient()
                .when(gameTagRepository.findByGameIdOrderByCreatedAtAsc(any()))
                .thenReturn(java.util.List.of());
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void personalDashboardForAdminListsOnlyTheirGames() {
        authenticatedUser.setRole(UserRole.admin);
        when(userRepository.findById(authenticatedUser.getId())).thenReturn(Optional.of(authenticatedUser));
        Game own = Game.builder().id(UUID.randomUUID()).name("My game")
                .createdBy(authenticatedUser).status(GameStatus.setup).build();
        when(gameRepository.findPersonalByOperatorOrCreator(authenticatedUser.getId())).thenReturn(List.of(own));

        assertEquals(List.of("My game"), gameService.getAllGames(null).stream().map(GameResponse::name).toList());
        verify(gameRepository, never()).findAll();
    }

    @Test
    void exportGameIncludesRequirePresenceToSubmitInChallengePayload() {
        UUID gameId = UUID.randomUUID();
        Game game = Game.builder()
                .id(gameId)
                .name("Game")
                .description("Desc")
                .status(GameStatus.setup)
                .createdBy(authenticatedUser)
                .build();

        Challenge challenge = Challenge.builder()
                .id(UUID.randomUUID())
                .game(game)
                .title("Challenge A")
                .description("Desc")
                .content("content")
                .completionContent("done")
                .answerType(AnswerType.text)
                .autoValidate(false)
                .points(10)
                .locationBound(false)
                .requirePresenceToSubmit(true)
                .build();

        when(gameAccessService.getAccessibleGame(gameId)).thenReturn(game);
        when(baseRepository.findByGameId(gameId)).thenReturn(List.of());
        when(challengeRepository.findByGameId(gameId)).thenReturn(List.of(challenge));
        when(teamRepository.findByGameId(gameId)).thenReturn(List.of());
        when(assignmentRepository.findByGameId(gameId)).thenReturn(List.of());

        GameExportDto exported = gameImportExportService.exportGame(gameId);

        assertEquals(1, exported.getChallenges().size());
        assertTrue(exported.getChallenges().get(0).getRequirePresenceToSubmit());
    }

    @Test
    void importGamePreservesRequirePresenceAndDefaultsOptionalChallengeFields() {
        UUID importedGameId = UUID.randomUUID();
        UUID importedChallengeId = UUID.randomUUID();

        when(userRepository.findById(authenticatedUser.getId())).thenReturn(Optional.of(authenticatedUser));
        when(gameRepository.save(any(Game.class))).thenAnswer(invocation -> {
            Game game = invocation.getArgument(0);
            game.setId(importedGameId);
            return game;
        });
        when(challengeRepository.save(any(Challenge.class))).thenAnswer(invocation -> {
            Challenge challenge = invocation.getArgument(0);
            challenge.setId(importedChallengeId);
            return challenge;
        });
        when(baseRepository.save(any(Base.class))).thenAnswer(invocation -> invocation.getArgument(0));

        GameImportRequest request = new GameImportRequest();
        request.setGameData(GameExportDto.builder()
                .exportVersion("1.0")
                .game(GameMetadataDto.builder()
                        .name("Imported Game")
                        .description("Imported description")
                        .uniformAssignment(false)
                        .build())
                .bases(List.of(BaseExportDto.builder()
                        .tempId("base_1")
                        .name("Base 1")
                        .description(null)
                        .lat(11.0)
                        .lng(12.0)
                        .hidden(false)
                        .build()))
                .challenges(List.of(ChallengeExportDto.builder()
                        .tempId("challenge_1")
                        .title("Challenge 1")
                        .description(null)
                        .content(null)
                        .completionContent(null)
                        .answerType(AnswerType.text)
                        .autoValidate(null)
                        .points(100)
                        .locationBound(null)
                        .requirePresenceToSubmit(true)
                        .build()))
                .assignments(List.of())
                .teams(List.of())
                .build());

        GameResponse imported = gameImportExportService.importGame(request);

        ArgumentCaptor<Base> baseCaptor = ArgumentCaptor.forClass(Base.class);
        verify(baseRepository).save(baseCaptor.capture());
        Base savedBase = baseCaptor.getValue();
        assertEquals("", savedBase.getDescription());

        ArgumentCaptor<Challenge> challengeCaptor = ArgumentCaptor.forClass(Challenge.class);
        verify(challengeRepository).save(challengeCaptor.capture());
        Challenge savedChallenge = challengeCaptor.getValue();
        assertEquals("", savedChallenge.getDescription());
        assertEquals("", savedChallenge.getContent());
        assertEquals("", savedChallenge.getCompletionContent());
        assertFalse(savedChallenge.getAutoValidate());
        assertFalse(savedChallenge.getLocationBound());
        assertTrue(savedChallenge.getRequirePresenceToSubmit());

        assertEquals(importedGameId, imported.id());
    }

    @Test
    void importGameRejectsUnsupportedExportVersion() {
        when(userRepository.findById(authenticatedUser.getId())).thenReturn(Optional.of(authenticatedUser));

        GameImportRequest request = new GameImportRequest();
        request.setGameData(GameExportDto.builder()
                .exportVersion("2.0")
                .game(GameMetadataDto.builder().name("Game").description("").uniformAssignment(false).build())
                .bases(List.of())
                .challenges(List.of())
                .assignments(List.of())
                .build());

        BadRequestException ex = assertThrows(BadRequestException.class, () -> gameImportExportService.importGame(request));
        assertTrue(ex.getMessage().contains("Unsupported export version"));
        verify(gameRepository, never()).save(any(Game.class));
    }

    @Test
    void importGameRejectsMalformedChallengeMissingPoints() {
        when(userRepository.findById(authenticatedUser.getId())).thenReturn(Optional.of(authenticatedUser));

        GameImportRequest request = new GameImportRequest();
        request.setGameData(GameExportDto.builder()
                .exportVersion("1.0")
                .game(GameMetadataDto.builder().name("Game").description("").uniformAssignment(false).build())
                .bases(List.of(BaseExportDto.builder()
                        .tempId("base_1")
                        .name("Base")
                        .description("")
                        .lat(1.0)
                        .lng(2.0)
                        .hidden(false)
                        .build()))
                .challenges(List.of(ChallengeExportDto.builder()
                        .tempId("challenge_1")
                        .title("Challenge")
                        .answerType(AnswerType.text)
                        .points(null)
                        .build()))
                .assignments(List.of())
                .teams(List.of())
                .build());

        BadRequestException ex = assertThrows(BadRequestException.class, () -> gameImportExportService.importGame(request));
        assertEquals("challenges[0].points is required", ex.getMessage());
        verify(gameRepository, never()).save(any(Game.class));
    }

    @Test
    void importGameRejectsUnlockTargetThatIsNotHidden() {
        when(userRepository.findById(authenticatedUser.getId())).thenReturn(Optional.of(authenticatedUser));

        GameImportRequest request = new GameImportRequest();
        request.setGameData(GameExportDto.builder()
                .exportVersion("1.0")
                .game(GameMetadataDto.builder().name("Game").description("").uniformAssignment(false).build())
                .bases(List.of(
                        BaseExportDto.builder()
                                .tempId("base_1")
                                .name("Source")
                                .description("")
                                .lat(1.0)
                                .lng(2.0)
                                .hidden(false)
                                .fixedChallengeTempId("challenge_1")
                                .build(),
                        BaseExportDto.builder()
                                .tempId("base_2")
                                .name("Target")
                                .description("")
                                .lat(3.0)
                                .lng(4.0)
                                .hidden(false)
                                .build()
                ))
                .challenges(List.of(ChallengeExportDto.builder()
                        .tempId("challenge_1")
                        .title("Challenge")
                        .answerType(AnswerType.text)
                        .points(100)
                        .locationBound(true)
                        .unlocksBaseTempIds(List.of("base_2"))
                        .build()))
                .assignments(List.of())
                .teams(List.of())
                .build());

        BadRequestException ex = assertThrows(BadRequestException.class, () -> gameImportExportService.importGame(request));
        assertTrue(ex.getMessage().contains("hidden base"));
        verify(gameRepository, never()).save(any(Game.class));
    }

    @Test
    void importGameRejectsDuplicateUnlockTargets() {
        when(userRepository.findById(authenticatedUser.getId())).thenReturn(Optional.of(authenticatedUser));

        GameImportRequest request = new GameImportRequest();
        request.setGameData(GameExportDto.builder()
                .exportVersion("1.0")
                .game(GameMetadataDto.builder().name("Game").description("").uniformAssignment(false).build())
                .bases(List.of(
                        BaseExportDto.builder()
                                .tempId("base_1")
                                .name("Source 1")
                                .description("")
                                .lat(1.0)
                                .lng(2.0)
                                .hidden(false)
                                .fixedChallengeTempId("challenge_1")
                                .build(),
                        BaseExportDto.builder()
                                .tempId("base_2")
                                .name("Source 2")
                                .description("")
                                .lat(5.0)
                                .lng(6.0)
                                .hidden(false)
                                .fixedChallengeTempId("challenge_2")
                                .build(),
                        BaseExportDto.builder()
                                .tempId("base_3")
                                .name("Hidden target")
                                .description("")
                                .lat(3.0)
                                .lng(4.0)
                                .hidden(true)
                                .build()
                ))
                .challenges(List.of(
                        ChallengeExportDto.builder()
                                .tempId("challenge_1")
                                .title("Challenge 1")
                                .answerType(AnswerType.text)
                                .points(100)
                                .locationBound(true)
                                .unlocksBaseTempIds(List.of("base_3"))
                                .build(),
                        ChallengeExportDto.builder()
                                .tempId("challenge_2")
                                .title("Challenge 2")
                                .answerType(AnswerType.text)
                                .points(100)
                                .locationBound(true)
                                .unlocksBaseTempIds(List.of("base_3"))
                                .build()
                ))
                .assignments(List.of())
                .teams(List.of())
                .build());

        BadRequestException ex = assertThrows(BadRequestException.class, () -> gameImportExportService.importGame(request));
        assertTrue(ex.getMessage().contains("Multiple challenges cannot unlock the same base"));
        verify(gameRepository, never()).save(any(Game.class));
    }

    @Test
    void importGameRejectsUnlockingOwnFixedBase() {
        when(userRepository.findById(authenticatedUser.getId())).thenReturn(Optional.of(authenticatedUser));

        GameImportRequest request = new GameImportRequest();
        request.setGameData(GameExportDto.builder()
                .exportVersion("1.0")
                .game(GameMetadataDto.builder().name("Game").description("").uniformAssignment(false).build())
                .bases(List.of(
                        BaseExportDto.builder()
                                .tempId("base_1")
                                .name("Source")
                                .description("")
                                .lat(1.0)
                                .lng(2.0)
                                .hidden(true)
                                .fixedChallengeTempId("challenge_1")
                                .build()
                ))
                .challenges(List.of(ChallengeExportDto.builder()
                        .tempId("challenge_1")
                        .title("Challenge")
                        .answerType(AnswerType.text)
                        .points(100)
                        .locationBound(true)
                        .unlocksBaseTempIds(List.of("base_1"))
                        .build()))
                .assignments(List.of())
                .teams(List.of())
                .build());

        BadRequestException ex = assertThrows(BadRequestException.class, () -> gameImportExportService.importGame(request));
        assertTrue(ex.getMessage().contains("cannot unlock its own fixed base"));
        verify(gameRepository, never()).save(any(Game.class));
    }

    // ── Status transition tests ──────────────────────────────────────
    //
    // NOTE: updateStatus now calls gameRepository.findByIdForUpdate (pessimistic
    // write lock — CRITICAL-2 fix) instead of gameAccessService.getAccessibleGame,
    // so tests must stub findByIdForUpdate. gameAccessService.ensureCurrentUserCanAccessGame
    // is stubbed as a no-op (void method) automatically by Mockito.

    @Test
    void updateStatusRejectsInvalidStatusString() {
        UUID gameId = UUID.randomUUID();
        Game game = Game.builder().id(gameId).name("G").description("").status(GameStatus.setup)
                .createdBy(authenticatedUser).build();
        when(gameRepository.findByIdForUpdate(gameId)).thenReturn(Optional.of(game));

        BadRequestException ex = assertThrows(BadRequestException.class,
                () -> gameService.updateStatus(gameId, "invalid_status", false));
        assertTrue(ex.getMessage().contains("Invalid status"));
    }

    @Test
    void updateStatusRejectsSameStatus() {
        UUID gameId = UUID.randomUUID();
        Game game = Game.builder().id(gameId).name("G").description("").status(GameStatus.setup)
                .createdBy(authenticatedUser).build();
        when(gameRepository.findByIdForUpdate(gameId)).thenReturn(Optional.of(game));

        BadRequestException ex = assertThrows(BadRequestException.class,
                () -> gameService.updateStatus(gameId, "setup", false));
        assertTrue(ex.getMessage().contains("already in"));
    }

    @Test
    void updateStatusRejectsGoingLiveWithNoBases() {
        UUID gameId = UUID.randomUUID();
        Game game = Game.builder().id(gameId).name("G").description("").status(GameStatus.setup)
                .createdBy(authenticatedUser).build();
        when(gameRepository.findByIdForUpdate(gameId)).thenReturn(Optional.of(game));
        when(baseRepository.findByGameId(gameId)).thenReturn(List.of());

        BadRequestException ex = assertThrows(BadRequestException.class,
                () -> gameService.updateStatus(gameId, "live", false));
        assertTrue(ex.getMessage().contains("at least one base"));
    }

    @Test
    void updateStatusThrowsWhenGameNotFound() {
        // Verifies that the pessimistic-lock path (findByIdForUpdate returning empty)
        // produces a ResourceNotFoundException rather than a NullPointerException.
        UUID gameId = UUID.randomUUID();
        when(gameRepository.findByIdForUpdate(gameId)).thenReturn(Optional.empty());

        assertThrows(com.prayer.pointfinder.exception.ResourceNotFoundException.class,
                () -> gameService.updateStatus(gameId, "live", false));
    }

    @Test
    void transitionToLive_throwsWithVariableReferenceUndefined_whenChallengeHasUndefinedKey() {
        // Wave A gap closure: the go-live readiness check must surface
        // VARIABLE_REFERENCE_UNDEFINED when a challenge references a
        // {{key}} that no team has defined. TeamVariableServiceTest covers
        // the scan itself; this test proves GameService wraps the error
        // list into a BadRequestException carrying the new error code.
        UUID gameId = UUID.randomUUID();
        Game game = Game.builder().id(gameId).name("G").description("").status(GameStatus.setup)
                .createdBy(authenticatedUser).build();

        when(gameRepository.findByIdForUpdate(gameId)).thenReturn(Optional.of(game));
        // All structural readiness checks must pass so that validation
        // reaches the variable-completeness check.
        // Readiness now walks the bases per check-in method; a linked NFC base
        // keeps the structural checks green.
        when(baseRepository.findByGameId(gameId)).thenReturn(List.of(
                Base.builder().id(UUID.randomUUID()).game(game).name("B").lat(41.1).lng(-8.6)
                        .nfcLinked(true).build()));
        when(teamRepository.findByGameId(gameId)).thenReturn(List.of(Team.builder().id(UUID.randomUUID()).build()));
        var challenge = Challenge.builder().id(UUID.randomUUID()).title("Find it").build();
        when(challengeRepository.findByGameId(gameId)).thenReturn(List.of(challenge));
        // Challenge content "Find {{missing}}" with no team variable named
        // "missing" — TeamVariableService returns an error entry.
        when(teamVariableService.variableIssues(eq(gameId), any(), any())).thenReturn(List.of(new Issue(
                Code.variableReference, challenge.getId(),
                java.util.Map.of("variable", "missing"), "Challenge 'Find it' references undefined variable {{missing}}")));

        BadRequestException ex = assertThrows(BadRequestException.class,
                () -> gameService.updateStatus(gameId, "live", false));

        assertEquals(ErrorCode.VARIABLE_REFERENCE_UNDEFINED, ex.getErrorCode());
        assertTrue(ex.getMessage().contains("Team variables incomplete"));
    }

    @Test
    void operatorReadinessAndStatusUseOneDecisionWithoutPersistingThePreview() {
        UUID gameId = UUID.randomUUID();
        Game game = Game.builder().id(gameId).status(GameStatus.setup).createdBy(authenticatedUser).build();
        var base = Base.builder().id(UUID.randomUUID()).game(game).name("Oak").nfcLinked(false).build();
        var challenge = Challenge.builder().id(UUID.randomUUID()).title("Clue").build();
        when(gameAccessService.getAccessibleGame(gameId)).thenReturn(game);
        when(gameRepository.findByIdForUpdate(gameId)).thenReturn(Optional.of(game));
        when(baseRepository.findByGameId(gameId)).thenReturn(List.of(base));
        when(teamRepository.findByGameId(gameId)).thenReturn(List.of(Team.builder().id(UUID.randomUUID()).build()));
        when(challengeRepository.findByGameId(gameId)).thenReturn(List.of(challenge));
        var controller = new GameController(null, gameService, null);
        var launch = new com.prayer.pointfinder.dto.request.UpdateGameStatusRequest();
        launch.setStatus("live");
        var blocker = controller.readiness(gameId).issues().getFirst();
        assertEquals(base.getId(), blocker.entityId());
        var rejection = assertThrows(BadRequestException.class, () -> controller.updateStatus(gameId, launch));
        assertEquals(blocker.code().name(), rejection.getErrors().get("readinessCode"));
        base.setNfcLinked(true);
        assertTrue(controller.readiness(gameId).issues().isEmpty());
        verify(challengeAssignmentService, never()).savePlan(any());
        when(gameRepository.save(game)).thenReturn(game);
        assertEquals("live", controller.updateStatus(gameId, launch).getBody().status());
        verify(challengeAssignmentService).savePlan(org.mockito.ArgumentMatchers.argThat(rows -> rows.size() == 1
                && rows.getFirst().getBase() == base && rows.getFirst().getChallenge() == challenge));
    }

    @Test
    void updateStatusUsesLockBeforeReadinessCheck() {
        // CRITICAL-2 regression guard: findByIdForUpdate must be called BEFORE
        // any readiness check. We stub it to return a setup game and verify the
        // lock call happens before the base count query, confirming the ordering.
        UUID gameId = UUID.randomUUID();
        Game game = Game.builder().id(gameId).name("G").description("").status(GameStatus.setup)
                .createdBy(authenticatedUser).build();
        when(gameRepository.findByIdForUpdate(gameId)).thenReturn(Optional.of(game));
        // Readiness check: 0 bases → BadRequest (proves we reached the check under the lock)
        when(baseRepository.findByGameId(gameId)).thenReturn(List.of());

        BadRequestException ex = assertThrows(BadRequestException.class,
                () -> gameService.updateStatus(gameId, "live", false));

        // Lock was acquired before the readiness check fired
        var order = org.mockito.Mockito.inOrder(gameRepository, baseRepository);
        order.verify(gameRepository).findByIdForUpdate(gameId);
        order.verify(baseRepository).findByGameId(gameId);
        assertTrue(ex.getMessage().contains("at least one base"));
    }

    @Test
    void enforceBaseOrderCannotChangeAfterSetupButUnchangedValueIsAccepted() {
        UUID id = UUID.randomUUID();
        User creator = User.builder().id(UUID.randomUUID()).build();
        Game game = Game.builder().id(id).createdBy(creator).status(GameStatus.live).enforceBaseOrder(true).build();
        when(gameRepository.findByIdForUpdate(id)).thenReturn(Optional.of(game));
        var request = new com.prayer.pointfinder.dto.request.UpdateGameRequest();
        request.setName("Game");
        request.setEnforceBaseOrder(false);
        assertEquals(com.prayer.pointfinder.exception.ErrorCode.BASE_ORDER_LOCKED,
                assertThrows(BadRequestException.class, () -> gameService.updateGame(id, request)).getErrorCode());
        assertTrue(game.getEnforceBaseOrder());
        request.setEnforceBaseOrder(true);
        when(gameRepository.save(game)).thenReturn(game);
        assertTrue(gameService.updateGame(id, request).enforceBaseOrder());
        game.setStatus(GameStatus.setup);
        request.setEnforceBaseOrder(false);
        org.junit.jupiter.api.Assertions.assertFalse(gameService.updateGame(id, request).enforceBaseOrder());
    }

}
