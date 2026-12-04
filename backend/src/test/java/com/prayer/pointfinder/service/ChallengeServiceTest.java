package com.prayer.pointfinder.service;

import com.prayer.pointfinder.dto.request.CreateChallengeRequest;
import com.prayer.pointfinder.dto.request.UpdateChallengeRequest;
import com.prayer.pointfinder.dto.response.ChallengeResponse;
import com.prayer.pointfinder.entity.Base;
import com.prayer.pointfinder.entity.Challenge;
import com.prayer.pointfinder.entity.Game;
import com.prayer.pointfinder.exception.BadRequestException;
import com.prayer.pointfinder.repository.BaseRepository;
import com.prayer.pointfinder.repository.ChallengeRepository;
import com.prayer.pointfinder.repository.SubmissionRepository;
import com.prayer.pointfinder.websocket.GameEventBroadcaster;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class ChallengeServiceTest {
    @org.mockito.Mock private com.prayer.pointfinder.quiz.QuizCatalog quizCatalog;

    @Mock
    private ChallengeRepository challengeRepository;
    @Mock
    private BaseRepository baseRepository;
    @Mock
    private SubmissionRepository submissionRepository;
    @Mock
    private GameAccessService gameAccessService;
    @Mock
    private GameEventBroadcaster eventBroadcaster;
    @Mock
    private com.prayer.pointfinder.repository.GameTagRepository gameTagRepository;
    @Mock
    private ResourceEmbedService resourceEmbedService;

    @InjectMocks
    private ChallengeService challengeService;

    private UUID gameId;
    private UUID challengeId;
    private Game game;
    private Challenge challenge;

    @BeforeEach
    void setUp() {
        gameId = UUID.randomUUID();
        challengeId = UUID.randomUUID();
        game = Game.builder().id(gameId).name("Game").description("Desc").build();
        challenge = Challenge.builder()
                .id(challengeId)
                .game(game)
                .title("Challenge")
                .description("Desc")
                .content("Content")
                .completionContent("Completion")
                .answerType(com.prayer.pointfinder.entity.AnswerType.text)
                .autoValidate(false)
                .correctAnswer(null)
                .points(100)
                .locationBound(true)
                .build();
    }

    @Test
    void updateChallengeUsesExistingFixedBaseWhenFixedBaseIdOmitted() {
        UUID fixedBaseId = UUID.randomUUID();
        UUID unlockTargetId = UUID.randomUUID();
        Base fixedBase = Base.builder().id(fixedBaseId).game(game).hidden(false).build();
        Base unlockTarget = Base.builder().id(unlockTargetId).game(game).hidden(true).build();

        UpdateChallengeRequest request = baseRequest();
        request.setLocationBound(true);
        request.setFixedBaseId(null); // omitted in request
        request.setUnlocksBaseIds(List.of(unlockTargetId));

        when(challengeRepository.findById(challengeId)).thenReturn(Optional.of(challenge));
        when(challengeRepository.save(any(Challenge.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(baseRepository.findByFixedChallengeId(challengeId)).thenReturn(List.of(fixedBase));
        when(baseRepository.findById(unlockTargetId)).thenReturn(Optional.of(unlockTarget));
        when(challengeRepository.findByUnlocksBasesContaining(unlockTargetId)).thenReturn(Optional.empty());

        ChallengeResponse response = challengeService.updateChallenge(gameId, challengeId, request);

        assertTrue(response.unlocksBaseIds().contains(unlockTargetId));
        assertTrue(challenge.getUnlocksBases().stream().anyMatch(b -> b.getId().equals(unlockTargetId)));
    }

    @Test
    void updateChallengeWithMultipleUnlockBasesRecordsAllInJunctionTable() {
        UUID fixedBaseId = UUID.randomUUID();
        UUID unlockTargetId1 = UUID.randomUUID();
        UUID unlockTargetId2 = UUID.randomUUID();
        Base fixedBase = Base.builder().id(fixedBaseId).game(game).hidden(false).build();
        Base unlockTarget1 = Base.builder().id(unlockTargetId1).game(game).hidden(true).build();
        Base unlockTarget2 = Base.builder().id(unlockTargetId2).game(game).hidden(true).build();

        UpdateChallengeRequest request = baseRequest();
        request.setLocationBound(true);
        request.setFixedBaseId(null);
        request.setUnlocksBaseIds(List.of(unlockTargetId1, unlockTargetId2));

        when(challengeRepository.findById(challengeId)).thenReturn(Optional.of(challenge));
        when(challengeRepository.save(any(Challenge.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(baseRepository.findByFixedChallengeId(challengeId)).thenReturn(List.of(fixedBase));
        when(baseRepository.findById(unlockTargetId1)).thenReturn(Optional.of(unlockTarget1));
        when(baseRepository.findById(unlockTargetId2)).thenReturn(Optional.of(unlockTarget2));
        when(challengeRepository.findByUnlocksBasesContaining(unlockTargetId1)).thenReturn(Optional.empty());
        when(challengeRepository.findByUnlocksBasesContaining(unlockTargetId2)).thenReturn(Optional.empty());

        ChallengeResponse response = challengeService.updateChallenge(gameId, challengeId, request);

        assertEquals(2, response.unlocksBaseIds().size());
        assertTrue(response.unlocksBaseIds().contains(unlockTargetId1));
        assertTrue(response.unlocksBaseIds().contains(unlockTargetId2));
        assertEquals(2, challenge.getUnlocksBases().size());
    }

    @Test
    void updateChallengeRejectsUnlockWithoutLocationBound() {
        UUID fixedBaseId = UUID.randomUUID();
        UUID unlockTargetId = UUID.randomUUID();
        Base fixedBase = Base.builder().id(fixedBaseId).game(game).hidden(false).build();

        UpdateChallengeRequest request = baseRequest();
        request.setLocationBound(false);
        request.setUnlocksBaseIds(List.of(unlockTargetId));

        when(challengeRepository.findById(challengeId)).thenReturn(Optional.of(challenge));
        when(challengeRepository.save(any(Challenge.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(baseRepository.findByFixedChallengeId(challengeId)).thenReturn(List.of(fixedBase));

        BadRequestException ex = assertThrows(
                BadRequestException.class,
                () -> challengeService.updateChallenge(gameId, challengeId, request)
        );

        assertEquals("Unlock target requires challenge to be location-bound and fixed to a base", ex.getMessage());
    }

    @Test
    void updateChallengeRejectsUnlockWithoutFixedBase() {
        UUID unlockTargetId = UUID.randomUUID();
        UpdateChallengeRequest request = baseRequest();
        request.setLocationBound(true);
        request.setFixedBaseId(null);
        request.setUnlocksBaseIds(List.of(unlockTargetId));

        when(challengeRepository.findById(challengeId)).thenReturn(Optional.of(challenge));
        when(challengeRepository.save(any(Challenge.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(baseRepository.findByFixedChallengeId(challengeId)).thenReturn(List.of());

        BadRequestException ex = assertThrows(
                BadRequestException.class,
                () -> challengeService.updateChallenge(gameId, challengeId, request)
        );

        assertEquals("Unlock target requires challenge to be location-bound and fixed to a base", ex.getMessage());
    }

    @Test
    void updateChallengeClearsUnlockWhenLocationBoundDisabled() {
        UUID fixedBaseId = UUID.randomUUID();
        Base fixedBase = Base.builder().id(fixedBaseId).game(game).hidden(false).build();
        Base unlockTarget = Base.builder().id(UUID.randomUUID()).game(game).hidden(true).build();
        challenge.getUnlocksBases().add(unlockTarget);

        UpdateChallengeRequest request = baseRequest();
        request.setLocationBound(false);
        request.setUnlocksBaseIds(null);

        when(challengeRepository.findById(challengeId)).thenReturn(Optional.of(challenge));
        when(challengeRepository.save(any(Challenge.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(baseRepository.findByFixedChallengeId(challengeId)).thenReturn(List.of(fixedBase));

        ChallengeResponse response = challengeService.updateChallenge(gameId, challengeId, request);

        assertTrue(response.unlocksBaseIds().isEmpty());
        assertTrue(challenge.getUnlocksBases().isEmpty());
    }

    @Test
    void updateChallengeRejectsUnlockTargetThatIsNotHidden() {
        UUID fixedBaseId = UUID.randomUUID();
        UUID unlockTargetId = UUID.randomUUID();
        Base fixedBase = Base.builder().id(fixedBaseId).game(game).hidden(false).build();
        Base nonHiddenTarget = Base.builder().id(unlockTargetId).game(game).hidden(false).build();

        UpdateChallengeRequest request = baseRequest();
        request.setLocationBound(true);
        request.setFixedBaseId(null);
        request.setUnlocksBaseIds(List.of(unlockTargetId));

        when(challengeRepository.findById(challengeId)).thenReturn(Optional.of(challenge));
        when(challengeRepository.save(any(Challenge.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(baseRepository.findByFixedChallengeId(challengeId)).thenReturn(List.of(fixedBase));
        when(baseRepository.findById(unlockTargetId)).thenReturn(Optional.of(nonHiddenTarget));

        BadRequestException ex = assertThrows(
                BadRequestException.class,
                () -> challengeService.updateChallenge(gameId, challengeId, request)
        );

        assertEquals("Target base must be hidden to be used as an unlock target", ex.getMessage());
    }

    @Test
    void updateChallengeRejectsUnlockTargetFromDifferentGame() {
        UUID fixedBaseId = UUID.randomUUID();
        UUID unlockTargetId = UUID.randomUUID();
        UUID otherGameId = UUID.randomUUID();
        Game otherGame = Game.builder().id(otherGameId).name("Other Game").description("").build();
        Base fixedBase = Base.builder().id(fixedBaseId).game(game).hidden(false).build();
        Base foreignBase = Base.builder().id(unlockTargetId).game(otherGame).hidden(true).build();

        UpdateChallengeRequest request = baseRequest();
        request.setLocationBound(true);
        request.setFixedBaseId(null);
        request.setUnlocksBaseIds(List.of(unlockTargetId));

        when(challengeRepository.findById(challengeId)).thenReturn(Optional.of(challenge));
        when(challengeRepository.save(any(Challenge.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(baseRepository.findByFixedChallengeId(challengeId)).thenReturn(List.of(fixedBase));
        when(baseRepository.findById(unlockTargetId)).thenReturn(Optional.of(foreignBase));

        BadRequestException ex = assertThrows(
                BadRequestException.class,
                () -> challengeService.updateChallenge(gameId, challengeId, request)
        );

        assertEquals("Target base does not belong to this game", ex.getMessage());
    }

    @Test
    void updateChallengeRejectsUnlockingOwnFixedBase() {
        UUID fixedBaseId = UUID.randomUUID();
        Base fixedBase = Base.builder().id(fixedBaseId).game(game).hidden(true).build();

        UpdateChallengeRequest request = baseRequest();
        request.setLocationBound(true);
        request.setFixedBaseId(fixedBaseId);
        request.setUnlocksBaseIds(List.of(fixedBaseId));

        when(challengeRepository.findById(challengeId)).thenReturn(Optional.of(challenge));
        when(challengeRepository.save(any(Challenge.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(baseRepository.findById(fixedBaseId)).thenReturn(Optional.of(fixedBase));
        when(baseRepository.findByFixedChallengeId(challengeId)).thenReturn(List.of());

        BadRequestException ex = assertThrows(
                BadRequestException.class,
                () -> challengeService.updateChallenge(gameId, challengeId, request)
        );

        assertEquals("Cannot unlock the same base the challenge is fixed to", ex.getMessage());
    }

    @Test
    void updateChallengeRejectsUnlockTargetAlreadyClaimedByAnotherChallenge() {
        UUID fixedBaseId = UUID.randomUUID();
        UUID unlockTargetId = UUID.randomUUID();
        UUID otherChallengeId = UUID.randomUUID();
        Base fixedBase = Base.builder().id(fixedBaseId).game(game).hidden(false).build();
        Base unlockTarget = Base.builder().id(unlockTargetId).game(game).hidden(true).build();
        Challenge otherChallenge = Challenge.builder().id(otherChallengeId).game(game).build();

        UpdateChallengeRequest request = baseRequest();
        request.setLocationBound(true);
        request.setFixedBaseId(null);
        request.setUnlocksBaseIds(List.of(unlockTargetId));

        when(challengeRepository.findById(challengeId)).thenReturn(Optional.of(challenge));
        when(challengeRepository.save(any(Challenge.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(baseRepository.findByFixedChallengeId(challengeId)).thenReturn(List.of(fixedBase));
        when(baseRepository.findById(unlockTargetId)).thenReturn(Optional.of(unlockTarget));
        when(challengeRepository.findByUnlocksBasesContaining(unlockTargetId)).thenReturn(Optional.of(otherChallenge));

        BadRequestException ex = assertThrows(
                BadRequestException.class,
                () -> challengeService.updateChallenge(gameId, challengeId, request)
        );

        assertEquals("Another challenge already unlocks this base", ex.getMessage());
    }

    @Test
    void updateChallengeReplacesExistingUnlockBasesWithNewList() {
        UUID fixedBaseId = UUID.randomUUID();
        UUID oldUnlockId = UUID.randomUUID();
        UUID newUnlockId = UUID.randomUUID();
        Base fixedBase = Base.builder().id(fixedBaseId).game(game).hidden(false).build();
        Base oldUnlock = Base.builder().id(oldUnlockId).game(game).hidden(true).build();
        Base newUnlock = Base.builder().id(newUnlockId).game(game).hidden(true).build();
        Set<Base> existing = new HashSet<>();
        existing.add(oldUnlock);
        challenge.getUnlocksBases().addAll(existing);

        UpdateChallengeRequest request = baseRequest();
        request.setLocationBound(true);
        request.setFixedBaseId(null);
        request.setUnlocksBaseIds(List.of(newUnlockId));

        when(challengeRepository.findById(challengeId)).thenReturn(Optional.of(challenge));
        when(challengeRepository.save(any(Challenge.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(baseRepository.findByFixedChallengeId(challengeId)).thenReturn(List.of(fixedBase));
        when(baseRepository.findById(newUnlockId)).thenReturn(Optional.of(newUnlock));
        when(challengeRepository.findByUnlocksBasesContaining(newUnlockId)).thenReturn(Optional.empty());

        ChallengeResponse response = challengeService.updateChallenge(gameId, challengeId, request);

        assertEquals(1, response.unlocksBaseIds().size());
        assertTrue(response.unlocksBaseIds().contains(newUnlockId));
        assertNotNull(challenge.getUnlocksBases());
        assertEquals(1, challenge.getUnlocksBases().size());
        assertTrue(challenge.getUnlocksBases().stream().anyMatch(b -> b.getId().equals(newUnlockId)));
    }

    @Test
    void deleteChallengeRejectsWhenSubmissionsExist() {
        when(challengeRepository.findById(challengeId)).thenReturn(Optional.of(challenge));
        when(submissionRepository.countByChallengeId(challengeId)).thenReturn(1L);

        assertThrows(BadRequestException.class, () -> challengeService.deleteChallenge(gameId, challengeId));
        verify(challengeRepository, never()).delete(any(Challenge.class));
    }

    // ── P1 Phase 4 W2: operator-only challenge notes ──────────────────

    @Test
    void createChoiceChallengeValidatesOptionsAndKeepsTheKeyOnTheOperatorDto() {
        CreateChallengeRequest request = new CreateChallengeRequest();
        request.setTitle("Which tree?");
        request.setContent("");
        request.setCompletionContent("");
        request.setAnswerType("single_choice");
        request.setAutoValidate(false);
        request.setPoints(20);
        request.setCorrectAnswer(List.of("stale free-text key"));
        com.prayer.pointfinder.dto.request.ChoiceOptionRequest oak = new com.prayer.pointfinder.dto.request.ChoiceOptionRequest();
        oak.setText("Oak"); oak.setCorrect(true);
        com.prayer.pointfinder.dto.request.ChoiceOptionRequest pine = new com.prayer.pointfinder.dto.request.ChoiceOptionRequest();
        pine.setText("Pine"); pine.setCorrect(false);
        request.setChoiceOptions(List.of(oak, pine));
        when(gameAccessService.getAccessibleGameForEdit(gameId)).thenReturn(game);
        when(challengeRepository.save(any(Challenge.class))).thenAnswer(invocation -> {
            Challenge saved = invocation.getArgument(0);
            if (saved.getId() == null) saved.setId(UUID.randomUUID());
            return saved;
        });
        when(baseRepository.findByFixedChallengeId(any(UUID.class))).thenReturn(List.of());

        ChallengeResponse response = challengeService.createChallenge(gameId, request);

        assertEquals(2, response.choiceOptions().size());
        assertNotNull(response.choiceOptions().get(0).id());
        assertEquals(true, response.choiceOptions().get(0).correct());
        assertEquals(true, response.autoValidate(), "choice challenges are always graded by the server");
        assertEquals(null, response.correctAnswer(), "no free-text key on a choice challenge");

        request.setChoiceOptions(List.of(oak));
        assertEquals(com.prayer.pointfinder.exception.ErrorCode.CHOICE_OPTIONS_INVALID,
                assertThrows(BadRequestException.class, () -> challengeService.createChallenge(gameId, request)).getErrorCode());
    }

    @Test
    void createChallengePersistsOperatorNotes() {
        CreateChallengeRequest request = new CreateChallengeRequest();
        request.setTitle("Hidden treasure");
        request.setDescription("Short");
        request.setContent("");
        request.setCompletionContent("");
        request.setAnswerType("text");
        request.setAutoValidate(false);
        request.setPoints(100);
        request.setLocationBound(false);
        request.setOperatorNotes("Key is under the third rock. Tell the scouts only in person.");

        when(gameAccessService.getAccessibleGameForEdit(gameId)).thenReturn(game);
        when(challengeRepository.save(any(Challenge.class))).thenAnswer(invocation -> {
            Challenge saved = invocation.getArgument(0);
            saved.setId(UUID.randomUUID());
            return saved;
        });
        when(baseRepository.findByFixedChallengeId(any(UUID.class))).thenReturn(List.of());

        ChallengeResponse response = challengeService.createChallenge(gameId, request);

        assertNotNull(response);
        assertEquals(
                "Key is under the third rock. Tell the scouts only in person.",
                response.operatorNotes()
        );
    }

    @Test
    void createChallengeTrimsAndCollapsesBlankOperatorNotesToNull() {
        CreateChallengeRequest request = new CreateChallengeRequest();
        request.setTitle("Blank notes");
        request.setAnswerType("text");
        request.setPoints(50);
        request.setOperatorNotes("   \n\t  ");

        when(gameAccessService.getAccessibleGameForEdit(gameId)).thenReturn(game);
        when(challengeRepository.save(any(Challenge.class))).thenAnswer(invocation -> {
            Challenge saved = invocation.getArgument(0);
            saved.setId(UUID.randomUUID());
            return saved;
        });
        when(baseRepository.findByFixedChallengeId(any(UUID.class))).thenReturn(List.of());

        ChallengeResponse response = challengeService.createChallenge(gameId, request);

        assertNull(response.operatorNotes());
    }

    @Test
    void updateChallengeOverwritesOperatorNotes() {
        // Start with existing notes on the entity.
        challenge.setOperatorNotes("Old notes that need to be replaced");

        UUID fixedBaseId = UUID.randomUUID();
        Base fixedBase = Base.builder().id(fixedBaseId).game(game).hidden(false).build();

        UpdateChallengeRequest request = baseRequest();
        request.setLocationBound(false);
        request.setOperatorNotes("Fresh replacement notes for the operator team");

        when(challengeRepository.findById(challengeId)).thenReturn(Optional.of(challenge));
        when(challengeRepository.save(any(Challenge.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(baseRepository.findByFixedChallengeId(challengeId)).thenReturn(List.of(fixedBase));

        ChallengeResponse response = challengeService.updateChallenge(gameId, challengeId, request);

        assertEquals("Fresh replacement notes for the operator team", response.operatorNotes());
        assertEquals("Fresh replacement notes for the operator team", challenge.getOperatorNotes());
    }

    @Test
    void updateChallengeClearsOperatorNotesWhenRequestNotesAreNull() {
        // Entity had notes; incoming request omits them (null).
        challenge.setOperatorNotes("Notes to clear");

        UUID fixedBaseId = UUID.randomUUID();
        Base fixedBase = Base.builder().id(fixedBaseId).game(game).hidden(false).build();

        UpdateChallengeRequest request = baseRequest();
        request.setLocationBound(false);
        request.setOperatorNotes(null);

        when(challengeRepository.findById(challengeId)).thenReturn(Optional.of(challenge));
        when(challengeRepository.save(any(Challenge.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(baseRepository.findByFixedChallengeId(challengeId)).thenReturn(List.of(fixedBase));

        ChallengeResponse response = challengeService.updateChallenge(gameId, challengeId, request);

        assertNull(response.operatorNotes());
        assertNull(challenge.getOperatorNotes());
    }

    @Test
    void toResponseExposesOperatorNotesOnOperatorDto() {
        // Sanity check: the operator-facing DTO MUST carry operatorNotes so
        // the web admin edit dialog can round-trip the field. Player DTOs
        // omit it by construction (see PlayerChallengeResponse) — that
        // invariant is asserted in PlayerControllerTest.
        challenge.setOperatorNotes("Operator-only hint");

        UUID fixedBaseId = UUID.randomUUID();
        Base fixedBase = Base.builder().id(fixedBaseId).game(game).hidden(false).build();

        UpdateChallengeRequest request = baseRequest();
        request.setLocationBound(false);
        request.setOperatorNotes("Operator-only hint");

        when(challengeRepository.findById(challengeId)).thenReturn(Optional.of(challenge));
        when(challengeRepository.save(any(Challenge.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(baseRepository.findByFixedChallengeId(challengeId)).thenReturn(List.of(fixedBase));

        ChallengeResponse response = challengeService.updateChallenge(gameId, challengeId, request);

        assertNotNull(response.operatorNotes());
        assertFalse(response.operatorNotes().isBlank());
    }

    private UpdateChallengeRequest baseRequest() {
        UpdateChallengeRequest request = new UpdateChallengeRequest();
        request.setTitle("Updated challenge");
        request.setDescription("Updated description");
        request.setContent("Updated content");
        request.setCompletionContent("Updated completion");
        request.setAnswerType("text");
        request.setAutoValidate(false);
        request.setCorrectAnswer(null);
        request.setPoints(100);
        request.setLocationBound(true);
        return request;
    }

    // ── Tags (game-scoped tag IDs) ─────────────────────────────────

    @Test
    void createChallengeWithTagIdsLinksTagsToChallenge() {
        UUID tagId1 = UUID.randomUUID();
        UUID tagId2 = UUID.randomUUID();
        com.prayer.pointfinder.entity.GameTag tag1 = com.prayer.pointfinder.entity.GameTag.builder()
                .id(tagId1).game(game).label("easy").color("#8b5cf6").build();
        com.prayer.pointfinder.entity.GameTag tag2 = com.prayer.pointfinder.entity.GameTag.builder()
                .id(tagId2).game(game).label("scout").color("#3b82f6").build();

        CreateChallengeRequest request = new CreateChallengeRequest();
        request.setTitle("Tagged challenge");
        request.setDescription("Short");
        request.setContent("");
        request.setCompletionContent("");
        request.setAnswerType("text");
        request.setAutoValidate(false);
        request.setPoints(75);
        request.setLocationBound(false);
        request.setTagIds(List.of(tagId1, tagId2));

        when(gameAccessService.getAccessibleGameForEdit(gameId)).thenReturn(game);
        when(gameTagRepository.findById(tagId1)).thenReturn(Optional.of(tag1));
        when(gameTagRepository.findById(tagId2)).thenReturn(Optional.of(tag2));
        when(challengeRepository.save(any(Challenge.class))).thenAnswer(invocation -> {
            Challenge saved = invocation.getArgument(0);
            saved.setId(UUID.randomUUID());
            return saved;
        });
        when(baseRepository.findByFixedChallengeId(any(UUID.class))).thenReturn(List.of());

        ChallengeResponse response = challengeService.createChallenge(gameId, request);

        assertNotNull(response);
        assertNotNull(response.tagIds());
        assertEquals(2, response.tagIds().size());
        assertTrue(response.tagIds().containsAll(List.of(tagId1, tagId2)));
    }

    @Test
    void updateChallengeUpdatesTagIds() {
        UUID tagId = UUID.randomUUID();
        com.prayer.pointfinder.entity.GameTag tag = com.prayer.pointfinder.entity.GameTag.builder()
                .id(tagId).game(game).label("refreshed").color("#14b8a6").build();

        UUID fixedBaseId = UUID.randomUUID();
        Base fixedBase = Base.builder().id(fixedBaseId).game(game).hidden(false).build();

        UpdateChallengeRequest request = baseRequest();
        request.setLocationBound(false);
        request.setTagIds(List.of(tagId));

        when(challengeRepository.findById(challengeId)).thenReturn(Optional.of(challenge));
        when(gameTagRepository.findById(tagId)).thenReturn(Optional.of(tag));
        when(challengeRepository.save(any(Challenge.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(baseRepository.findByFixedChallengeId(challengeId)).thenReturn(List.of(fixedBase));

        ChallengeResponse response = challengeService.updateChallenge(gameId, challengeId, request);

        assertNotNull(response.tagIds());
        assertTrue(response.tagIds().contains(tagId));
    }

    @Test
    void createChallengeWithNoTagIdsReturnsNullTagIds() {
        CreateChallengeRequest request = new CreateChallengeRequest();
        request.setTitle("Untagged");
        request.setAnswerType("text");
        request.setPoints(50);
        request.setLocationBound(false);
        // tagIds not set — null clears all tags

        when(gameAccessService.getAccessibleGameForEdit(gameId)).thenReturn(game);
        when(challengeRepository.save(any(Challenge.class))).thenAnswer(invocation -> {
            Challenge saved = invocation.getArgument(0);
            saved.setId(UUID.randomUUID());
            return saved;
        });
        when(baseRepository.findByFixedChallengeId(any(UUID.class))).thenReturn(List.of());

        ChallengeResponse response = challengeService.createChallenge(gameId, request);

        assertNull(response.tagIds());
    }
}
