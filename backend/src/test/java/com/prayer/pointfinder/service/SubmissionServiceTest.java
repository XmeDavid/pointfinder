package com.prayer.pointfinder.service;

import com.prayer.pointfinder.dto.request.CreateSubmissionRequest;
import com.prayer.pointfinder.dto.response.SubmissionResponse;
import com.prayer.pointfinder.entity.*;
import com.prayer.pointfinder.exception.BadRequestException;
import com.prayer.pointfinder.repository.*;
import com.prayer.pointfinder.websocket.GameEventBroadcaster;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class SubmissionServiceTest {
    @org.mockito.Mock private com.prayer.pointfinder.quiz.QuizCatalog quizCatalog;
    @org.mockito.Mock private com.prayer.pointfinder.quiz.QuizPlay quizPlay;

    @Mock
    private com.prayer.pointfinder.xp.XpService xpService;
    @Mock
    private SubmissionRepository submissionRepository;
    @Mock
    private GameRepository gameRepository;
    @Mock
    private TeamRepository teamRepository;
    @Mock
    private ChallengeRepository challengeRepository;
    @Mock
    private BaseRepository baseRepository;
    @Mock
    private UserRepository userRepository;
    @Mock
    private ActivityEventRepository activityEventRepository;
    @Mock
    private GameEventBroadcaster eventBroadcaster;
    @Mock
    private GameAccessService gameAccessService;
    @Mock
    private FileStorageService fileStorageService;
    @Mock
    private TeamUploadRepository teamUploads;
    @Mock
    private QuotaService quotaService;
    @Mock
    private PlayerRepository playerRepository;
    @Mock
    private OperatorPushNotificationService operatorPushNotificationService;
    @Mock
    private TemplateVariableService templateVariableService;
    @Mock
    private ThumbnailService thumbnailService;
    @Mock
    private MonitoringService monitoringService;

    @Mock
    private StageService stageService;

    @InjectMocks
    private SubmissionService submissionService;

    private UUID gameId;
    private UUID teamId;
    private UUID challengeId;
    private UUID baseId;
    private Team team;
    private Challenge challenge;
    private Base base;

    @BeforeEach
    void setUp() {
        gameId = UUID.randomUUID();
        teamId = UUID.randomUUID();
        challengeId = UUID.randomUUID();
        baseId = UUID.randomUUID();

        Game game = Game.builder()
                .id(gameId)
                .name("Camporee")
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

        challenge = Challenge.builder()
                .id(challengeId)
                .game(game)
                .title("Challenge")
                .description("Desc")
                .content("Content")
                .completionContent("Done")
                .answerType(AnswerType.text)
                .autoValidate(false)
                .points(50)
                .locationBound(false)
                .build();

        base = Base.builder()
                .id(baseId)
                .game(game)
                .name("Base")
                .description("Desc")
                .lat(1.0)
                .lng(2.0)
                .nfcLinked(true)
                .build();

        User operator = User.builder()
                .id(UUID.randomUUID())
                .email("operator@example.com")
                .name("Operator")
                .passwordHash("hash")
                .role(UserRole.operator)
                .build();
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(operator, null)
        );

        // Default: gameRepository returns the live game
        org.mockito.Mockito.lenient().when(gameRepository.findByIdForUpdate(gameId))
                .thenReturn(Optional.of(game));
        org.mockito.Mockito.lenient().when(challengeRepository.findById(challengeId)).thenReturn(Optional.of(challenge));

        // Default: resolveTemplates passes through the input list unchanged
        org.mockito.Mockito.lenient().when(templateVariableService.resolveTemplate(any(), any(), any(), any()))
                .thenAnswer(inv -> inv.getArgument(0));
        org.mockito.Mockito.lenient().when(templateVariableService.resolveTemplates(any(), any(), any(), any()))
                .thenAnswer(invocation -> invocation.getArgument(0));
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    /**
     * Stub the four repositories that almost every createSubmission call needs.
     * Accepts a nullable fileUrl override for the validateStoredFileUrl stub.
     */
    private void stubDefaultRepositories(String fileUrl) {
        when(fileStorageService.validateStoredFileUrl(fileUrl, gameId)).thenReturn(fileUrl);
        when(teamRepository.findById(teamId)).thenReturn(Optional.of(team));
        when(baseRepository.findById(baseId)).thenReturn(Optional.of(base));
    }

    /**
     * Stub submissionRepository.save to assign an ID and timestamp, mimicking
     * JPA auto-generation. Returns the ID that will be set on the saved entity.
     */
    private UUID stubSubmissionSave() {
        UUID id = UUID.randomUUID();
        when(submissionRepository.save(any(Submission.class))).thenAnswer(invocation -> {
            Submission saved = invocation.getArgument(0);
            saved.setId(id);
            saved.setSubmittedAt(Instant.now());
            return saved;
        });
        return id;
    }

    // -- Request / scenario builders (audit 9.9) ----------------------------

    /**
     * Build a standard CreateSubmissionRequest with the default team, challenge,
     * and base IDs. Callers can override the answer or set additional fields on
     * the returned object.
     */
    private CreateSubmissionRequest buildDefaultRequest(String answer) {
        CreateSubmissionRequest request = new CreateSubmissionRequest();
        request.setTeamId(teamId);
        request.setChallengeId(challengeId);
        request.setBaseId(baseId);
        request.setAnswer(answer);
        return request;
    }

    /**
     * Configure the challenge for auto-validation with the given correct
     * answers, stub repositories, and prepare the save mock.
     */
    private void givenAutoValidationChallenge(List<String> correctAnswers) {
        challenge.setAutoValidate(true);
        challenge.setCorrectAnswer(correctAnswers);
        stubDefaultRepositories(null);
        stubSubmissionSave();
    }

    /**
     * Submit with auto-validation and assert the resulting submission status.
     * Captures the saved Submission via ArgumentCaptor and verifies both the
     * entity status and the response DTO status string.
     */
    private void assertAutoValidationStatus(String answer, SubmissionStatus expectedStatus) {
        CreateSubmissionRequest request = buildDefaultRequest(answer);
        SubmissionResponse response = submissionService.createSubmission(gameId, request);

        ArgumentCaptor<Submission> captor = ArgumentCaptor.forClass(Submission.class);
        verify(submissionRepository).save(captor.capture());
        assertEquals(expectedStatus, captor.getValue().getStatus());
        assertEquals(expectedStatus.name(), response.status());
    }

    @Test
    void createSubmissionReturnsExistingRecordWhenIdempotencySaveRaces() {
        UUID idempotencyKey = UUID.randomUUID();
        UUID existingSubmissionId = UUID.randomUUID();

        CreateSubmissionRequest request = buildDefaultRequest("answer");
        request.setIdempotencyKey(idempotencyKey);

        Submission existing = Submission.builder()
                .id(existingSubmissionId)
                .team(team)
                .challenge(challenge)
                .base(base)
                .answer("answer")
                .status(SubmissionStatus.pending)
                .submittedAt(Instant.now())
                .idempotencyKey(idempotencyKey)
                .build();

        when(submissionRepository.findByTeamIdAndIdempotencyKeyWithAssociations(teamId, idempotencyKey))
                .thenReturn(Optional.empty(), Optional.of(existing));
        stubDefaultRepositories(null);
        when(submissionRepository.save(any(Submission.class)))
                .thenThrow(new DataIntegrityViolationException("duplicate key value"));

        SubmissionResponse response = submissionService.createSubmission(gameId, request);

        assertEquals(existingSubmissionId, response.id());
        verify(submissionRepository, times(2))
                .findByTeamIdAndIdempotencyKeyWithAssociations(teamId, idempotencyKey);
    }

    @Test
    void playerAttachmentRequiresReceiptsForEveryCanonicalUrl() {
        authenticatePlayer();
        String first = "/api/games/" + gameId + "/files/first.jpg";
        String second = "/api/games/" + gameId + "/files/second.jpg";
        String alias = "/uploads/" + gameId + "/first.jpg";
        CreateSubmissionRequest request = buildDefaultRequest("photos");
        request.setFileUrls(List.of(alias, second));
        when(fileStorageService.validateStoredFileUrl(alias, gameId)).thenReturn(first);
        when(fileStorageService.validateStoredFileUrl(second, gameId)).thenReturn(second);

        assertThrows(BadRequestException.class, () -> submissionService.createSubmission(gameId, request));
        verify(teamUploads).ownsAll(gameId, teamId, List.of(first, second));
        verify(submissionRepository, never()).save(any());
    }

    @Test
    void playerCanAttachReceiptedTeamMediaUsingTheSingleFileField() {
        authenticatePlayer();
        String url = "/api/games/" + gameId + "/files/photo.jpg";
        CreateSubmissionRequest request = buildDefaultRequest("photo");
        request.setFileUrl(url);
        stubDefaultRepositories(url);
        stubSubmissionSave();
        when(teamUploads.ownsAll(gameId, teamId, List.of(url))).thenReturn(true);

        assertEquals(List.of(url), submissionService.createSubmission(gameId, request).fileUrls());
    }

    @Test
    void multipartReplayReturnsExistingSubmissionWithoutStoringAnotherFile() {
        authenticatePlayer();
        var request = buildDefaultRequest("photo");
        request.setIdempotencyKey(UUID.randomUUID());
        Submission existing = Submission.builder().id(UUID.randomUUID()).team(team).base(base).challenge(challenge)
                .status(SubmissionStatus.pending).fileUrl("photo.jpg").build();
        when(submissionRepository.findByTeamIdAndIdempotencyKeyWithAssociations(teamId, request.getIdempotencyKey()))
                .thenReturn(Optional.of(existing));

        var result = submissionService.createSubmission(gameId, request, new MockMultipartFile("file", new byte[]{1}));

        assertEquals(existing.getId(), result.id());
        assertEquals(existing.getFileUrl(), result.fileUrl());
        org.mockito.Mockito.verifyNoInteractions(fileStorageService, quotaService, teamUploads);
    }

    @Test
    void directUploadRecordsTheTeamAfterAcceptingTheSubmission() {
        authenticatePlayer();
        var upload = new MockMultipartFile("file", new byte[]{1});
        String url = "/api/games/" + gameId + "/files/photo.jpg";
        stubDefaultRepositories(null);
        stubSubmissionSave();
        when(fileStorageService.store(upload, gameId)).thenReturn(url);
        var result = submissionService.createSubmission(gameId, buildDefaultRequest("photo"), upload);
        assertEquals(List.of(url), result.fileUrls());
        var order = org.mockito.Mockito.inOrder(quotaService, submissionRepository, fileStorageService, teamUploads);
        order.verify(quotaService).enforceFileSizeLimit(gameId, upload.getSize());
        order.verify(submissionRepository).flush();
        order.verify(fileStorageService).store(upload, gameId);
        order.verify(teamUploads).record(gameId, teamId, url);
    }

    private void authenticatePlayer() {
        Player player = Player.builder().id(UUID.randomUUID()).team(team).build();
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(player, null));
        when(playerRepository.findById(player.getId())).thenReturn(Optional.of(player));
    }

    @Test
    void createSubmissionPersistsValidatedFileUrl() {
        String rawFileUrl = "/uploads/" + gameId + "/" + UUID.randomUUID() + ".jpg";

        CreateSubmissionRequest request = buildDefaultRequest("answer");
        request.setFileUrl(rawFileUrl);

        stubDefaultRepositories(rawFileUrl);
        UUID createdSubmissionId = stubSubmissionSave();

        SubmissionResponse response = submissionService.createSubmission(gameId, request);

        ArgumentCaptor<Submission> submissionCaptor = ArgumentCaptor.forClass(Submission.class);
        verify(submissionRepository).save(submissionCaptor.capture());
        assertEquals(rawFileUrl, submissionCaptor.getValue().getFileUrl());
        assertEquals(createdSubmissionId, response.id());
        verify(fileStorageService).validateStoredFileUrl(eq(rawFileUrl), eq(gameId));
        verify(operatorPushNotificationService).notifyOperatorsForSubmission(any(Submission.class));
    }

    @Test
    void createSubmissionWithDetachedPlayerPrincipalRefetchesPlayerBeforeTeamAccess() {
        UUID playerId = UUID.randomUUID();

        Player detachedPrincipal = Player.builder()
                .id(playerId)
                .build();
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(detachedPrincipal, null)
        );

        Player hydratedPlayer = Player.builder()
                .id(playerId)
                .team(team)
                .deviceId("device-1")
                .displayName("Scout")
                .build();

        CreateSubmissionRequest request = buildDefaultRequest("answer");

        when(playerRepository.findById(playerId)).thenReturn(Optional.of(hydratedPlayer));
        stubDefaultRepositories(null);
        UUID createdSubmissionId = stubSubmissionSave();

        SubmissionResponse response = assertDoesNotThrow(() -> submissionService.createSubmission(gameId, request));
        assertEquals(createdSubmissionId, response.id());
        verify(playerRepository).findById(playerId);
    }

    @Test
    void createSubmissionAutoValidationStoresCorrectStatusWhenAnswerMatches() {
        givenAutoValidationChallenge(List.of("Open Sesame"));
        assertAutoValidationStatus("  open sesame  ", SubmissionStatus.correct);
        verify(eventBroadcaster).broadcastLeaderboardUpdate(eq(gameId), any());
    }

    @Test
    void createSubmissionAutoValidationStoresCorrectStatusWhenAnyAnswerMatches() {
        givenAutoValidationChallenge(List.of("Open Sesame", "Abracadabra", "Please"));
        assertAutoValidationStatus("abracadabra", SubmissionStatus.correct);
    }

    @Test
    void createSubmissionAutoValidationStoresRejectedStatusWhenAnswerDoesNotMatch() {
        givenAutoValidationChallenge(List.of("Open Sesame"));
        assertAutoValidationStatus("wrong answer", SubmissionStatus.rejected);
        verify(eventBroadcaster, never()).broadcastLeaderboardUpdate(any(), any());
    }

    @Test
    void createSubmissionAutoValidationStoresRejectedStatusWhenNoAnswerMatchesMultiple() {
        givenAutoValidationChallenge(List.of("Open Sesame", "Abracadabra"));
        assertAutoValidationStatus("wrong answer", SubmissionStatus.rejected);
    }

    @Test
    void createSubmissionGradesAChoiceOnTheServerAndKeepsTheSelection() {
        challenge.setAnswerType(AnswerType.multiple_choice);
        challenge.setChoiceOptions(List.of(
                new com.prayer.pointfinder.entity.ChoiceOption("a", "Oak", true),
                new com.prayer.pointfinder.entity.ChoiceOption("b", "Pine", true),
                new com.prayer.pointfinder.entity.ChoiceOption("c", "Fir", false)));
        CreateSubmissionRequest request = buildDefaultRequest("");
        request.setSelectedOptionIds(List.of("b", "a"));
        stubDefaultRepositories(null);
        stubSubmissionSave();

        SubmissionResponse response = submissionService.createSubmission(gameId, request);

        ArgumentCaptor<Submission> saved = ArgumentCaptor.forClass(Submission.class);
        verify(submissionRepository).save(saved.capture());
        assertEquals(SubmissionStatus.correct, saved.getValue().getStatus());
        assertEquals(List.of("b", "a"), saved.getValue().getSelectedOptionIds());
        assertEquals("Oak; Pine", saved.getValue().getAnswer(), "reviewers read the chosen texts");
        assertEquals(challenge.getPoints(), saved.getValue().getPoints());
        assertEquals(List.of("b", "a"), response.selectedOptionIds());
        verify(stageService).openTriggeredStagesAfterCommit(gameId, request.getBaseId());
    }

    @Test
    void createSubmissionRefusesASecondChoiceAttemptForTheSameTeamAndBase() {
        challenge.setAnswerType(AnswerType.single_choice);
        challenge.setChoiceOptions(List.of(
                new com.prayer.pointfinder.entity.ChoiceOption("a", "Oak", true),
                new com.prayer.pointfinder.entity.ChoiceOption("b", "Pine", false)));
        CreateSubmissionRequest request = buildDefaultRequest("");
        request.setSelectedOptionIds(List.of("a"));
        stubDefaultRepositories(null);
        when(submissionRepository.findByTeamIdAndChallengeIdAndBaseId(teamId, challengeId, baseId))
                .thenReturn(List.of(Submission.builder().status(SubmissionStatus.rejected).build()));

        com.prayer.pointfinder.exception.BadRequestException ex = assertThrows(
                com.prayer.pointfinder.exception.BadRequestException.class, () -> submissionService.createSubmission(gameId, request));
        assertEquals(com.prayer.pointfinder.exception.ErrorCode.CHOICE_ALREADY_ANSWERED, ex.getErrorCode());
        verify(submissionRepository, never()).save(any());
    }

    @Test
    void createSubmissionRejectsAWrongChoiceWithoutRevealingTheKey() {
        challenge.setAnswerType(AnswerType.single_choice);
        challenge.setChoiceOptions(List.of(
                new com.prayer.pointfinder.entity.ChoiceOption("a", "Oak", true),
                new com.prayer.pointfinder.entity.ChoiceOption("b", "Pine", false)));
        CreateSubmissionRequest request = buildDefaultRequest("");
        request.setSelectedOptionIds(List.of("b"));
        stubDefaultRepositories(null);
        stubSubmissionSave();

        SubmissionResponse response = submissionService.createSubmission(gameId, request);

        assertEquals(SubmissionStatus.rejected.name(), response.status());
        assertEquals("Pine", response.answer());
        verify(stageService, never()).openTriggeredStagesAfterCommit(any(), any());
    }

    @Test
    void createSubmissionWithAnswerTypeNoneAutoApproves() {
        challenge.setAnswerType(AnswerType.none);

        CreateSubmissionRequest request = buildDefaultRequest("");
        request.setIdempotencyKey(UUID.randomUUID());

        stubDefaultRepositories(null);
        stubSubmissionSave();

        SubmissionResponse response = submissionService.createSubmission(gameId, request);

        ArgumentCaptor<Submission> submissionCaptor = ArgumentCaptor.forClass(Submission.class);
        verify(submissionRepository).save(submissionCaptor.capture());
        assertEquals(SubmissionStatus.approved, submissionCaptor.getValue().getStatus());
        assertEquals(SubmissionStatus.approved.name(), response.status());
        assertNotEquals(request.getIdempotencyKey(), submissionCaptor.getValue().getIdempotencyKey());
        verify(submissionRepository, never()).findByTeamIdAndIdempotencyKeyWithAssociations(teamId, request.getIdempotencyKey());
        assertEquals(challenge.getPoints(), submissionCaptor.getValue().getPoints());
        // A completed base may open a trigger stage (OW-21).
        verify(stageService).openTriggeredStagesAfterCommit(gameId, request.getBaseId());
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.EnumSource(value = AnswerType.class, names = {"text", "file"})
    void separateManualAttemptsKeepTheirOwnKeys(AnswerType type) {
        authenticatePlayer();
        challenge.setAnswerType(type);
        String url = type == AnswerType.file ? "/api/games/" + gameId + "/files/photo.jpg" : null;
        stubDefaultRepositories(url);
        if (url != null) when(teamUploads.ownsAll(gameId, teamId, List.of(url))).thenReturn(true);
        stubSubmissionSave();
        var keys = List.of(UUID.randomUUID(), UUID.randomUUID());
        for (UUID key : keys) {
            var request = buildDefaultRequest("same answer");
            request.setIdempotencyKey(key);
            request.setFileUrl(url);
            submissionService.createSubmission(gameId, request);
        }
        var saved = ArgumentCaptor.forClass(Submission.class);
        verify(submissionRepository, times(2)).save(saved.capture());
        assertEquals(keys, saved.getAllValues().stream().map(Submission::getIdempotencyKey).toList());
    }

    @Test
    void createSubmissionLeftPendingDoesNotOpenTriggerStages() {
        CreateSubmissionRequest request = buildDefaultRequest("needs a look");

        stubDefaultRepositories(null);
        stubSubmissionSave();

        SubmissionResponse response = submissionService.createSubmission(gameId, request);

        assertEquals(SubmissionStatus.pending.name(), response.status());
        verify(stageService, never()).openTriggeredStagesAfterCommit(any(), any());
    }

    @Test
    void createSubmissionAutoValidationIsCaseInsensitive() {
        givenAutoValidationChallenge(List.of("Hello World"));
        assertAutoValidationStatus("  HELLO WORLD  ", SubmissionStatus.correct);
    }

    @Test
    void createSubmissionAutoValidationResolvesTemplateVariablesBeforeMatching() {
        givenAutoValidationChallenge(List.of("{{teamColor}}"));

        // Template resolution replaces {{teamColor}} with the actual team-specific value
        when(templateVariableService.resolveTemplates(
                eq(List.of("{{teamColor}}")), eq(gameId), eq(challengeId), eq(teamId)))
                .thenReturn(List.of("red"));

        assertAutoValidationStatus("red", SubmissionStatus.correct);
    }

    @Test
    void createSubmissionWithDuplicateIdempotencyKeyReturnsExisting() {
        UUID idempotencyKey = UUID.randomUUID();
        UUID existingSubmissionId = UUID.randomUUID();

        Submission existing = Submission.builder()
                .id(existingSubmissionId)
                .team(team)
                .challenge(challenge)
                .base(base)
                .answer("answer")
                .status(SubmissionStatus.pending)
                .submittedAt(Instant.now())
                .idempotencyKey(idempotencyKey)
                .build();

        CreateSubmissionRequest request = buildDefaultRequest("answer");
        request.setIdempotencyKey(idempotencyKey);

        // First call finds existing - returns it directly without saving
        when(submissionRepository.findByTeamIdAndIdempotencyKeyWithAssociations(teamId, idempotencyKey))
                .thenReturn(Optional.of(existing));

        SubmissionResponse response = submissionService.createSubmission(gameId, request);

        assertEquals(existingSubmissionId, response.id());
        // save() should never be called since we returned early
        verify(submissionRepository, times(0)).save(any(Submission.class));
    }

    @Test
    void createSubmissionAutoValidationWithNullCorrectAnswerStaysPending() {
        givenAutoValidationChallenge(null);
        assertAutoValidationStatus("any answer", SubmissionStatus.pending);
    }

    @Test
    void createSubmissionDataIntegrityWithoutIdempotencyKeyRethrows() {
        CreateSubmissionRequest request = buildDefaultRequest("answer");
        // No idempotencyKey set

        stubDefaultRepositories(null);
        when(submissionRepository.save(any(Submission.class)))
                .thenThrow(new DataIntegrityViolationException("some constraint"));

        assertThrows(DataIntegrityViolationException.class,
                () -> submissionService.createSubmission(gameId, request));
    }
}
