package com.prayer.pointfinder.service;

import com.prayer.pointfinder.dto.request.CreateStageRequest;
import com.prayer.pointfinder.dto.request.ReorderRequest;
import com.prayer.pointfinder.dto.request.UpdateStageRequest;
import com.prayer.pointfinder.dto.response.StageResponse;
import com.prayer.pointfinder.entity.Base;
import com.prayer.pointfinder.entity.Game;
import com.prayer.pointfinder.entity.Stage;
import com.prayer.pointfinder.entity.TransitionType;
import com.prayer.pointfinder.exception.BadRequestException;
import com.prayer.pointfinder.exception.ErrorCode;
import com.prayer.pointfinder.exception.ResourceNotFoundException;
import com.prayer.pointfinder.repository.BaseRepository;
import com.prayer.pointfinder.repository.StageRepository;
import com.prayer.pointfinder.websocket.GameEventBroadcaster;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class StageServiceTest {

    @Mock private StageRepository stageRepository;
    @Mock private BaseRepository baseRepository;
    @Mock private GameAccessService gameAccessService;
    @Mock private GameEventBroadcaster broadcaster;
    @Mock private EntityManager entityManager;
    @Mock private org.springframework.transaction.PlatformTransactionManager transactionManager;
    @Mock private BaseOrderService baseOrderService;

    @InjectMocks private StageService stageService;

    private UUID gameId;
    private Game game;

    @BeforeEach
    void setUp() {
        gameId = UUID.randomUUID();
        game = Game.builder().id(gameId).name("Game").description("Desc").build();
    }

    // ── getStages ────────────────────────────────────────────────────

    @Test
    void getStages_returnsOrderedStages() {
        UUID stageId1 = UUID.randomUUID();
        UUID stageId2 = UUID.randomUUID();

        Stage stage1 = Stage.builder()
                .id(stageId1).game(game).name("Stage 1").description("")
                .orderIndex(0).transitionType(TransitionType.manual).isActive(true)
                .build();
        Stage stage2 = Stage.builder()
                .id(stageId2).game(game).name("Stage 2").description("")
                .orderIndex(1).transitionType(TransitionType.manual).isActive(false)
                .build();

        when(stageRepository.findByGameIdOrderByOrderIndexAsc(gameId))
                .thenReturn(List.of(stage1, stage2));
        Base localBase = Base.builder().id(UUID.randomUUID()).game(game).build();
        when(baseRepository.findByGameIdAndStageId(gameId, stageId1)).thenReturn(List.of(localBase));

        List<StageResponse> result = stageService.getStages(gameId);

        assertEquals(2, result.size());
        assertEquals("Stage 1", result.get(0).name());
        assertEquals(List.of(localBase.getId()), result.get(0).baseIds());
        assertEquals(0, result.get(0).orderIndex());
        assertTrue(result.get(0).isActive());
        assertEquals("Stage 2", result.get(1).name());
        assertEquals(1, result.get(1).orderIndex());
        assertFalse(result.get(1).isActive());

        verify(gameAccessService).ensureCurrentUserCanAccessGame(gameId);
    }

    // ── createStage ──────────────────────────────────────────────────

    @Test
    void createStageChecksAnySuppliedTriggerBase() {
        when(gameAccessService.getAccessibleGameForEdit(gameId)).thenReturn(game);
        var request = new CreateStageRequest();
        request.setName("Explore");
        request.setTriggerBaseId(UUID.randomUUID());
        for (var type : TransitionType.values()) {
            request.setTransitionType(type.name());
            var error = assertThrows(BadRequestException.class, () -> stageService.createStage(gameId, request));
            assertEquals(ErrorCode.STAGE_TRIGGER_BASE_NOT_FOUND, error.getErrorCode());
        }
        verify(stageRepository, never()).save(any());
    }

    @Test
    void updateStageChecksAnySuppliedTriggerBase() {
        var stage = Stage.builder().id(UUID.randomUUID()).game(game).transitionType(TransitionType.manual).build();
        when(stageRepository.findById(stage.getId())).thenReturn(Optional.of(stage));
        var request = new UpdateStageRequest();
        request.setTriggerBaseId(UUID.randomUUID());
        for (var type : TransitionType.values()) {
            request.setTransitionType(type.name());
            var error = assertThrows(BadRequestException.class, () -> stageService.updateStage(gameId, stage.getId(), request));
            assertEquals(ErrorCode.STAGE_TRIGGER_BASE_NOT_FOUND, error.getErrorCode());
        }
        verify(stageRepository, never()).save(any());
    }

    @Test
    void createStage_firstStage_autoAssignsBases() {
        when(gameAccessService.getAccessibleGameForEdit(gameId)).thenReturn(game);
        when(stageRepository.countByGameId(gameId)).thenReturn(0);
        when(stageRepository.save(any(Stage.class))).thenAnswer(inv -> {
            Stage saved = inv.getArgument(0);
            saved.setId(UUID.randomUUID());
            return saved;
        });
        when(stageRepository.findById(any(UUID.class))).thenAnswer(inv -> {
            UUID id = inv.getArgument(0);
            Stage s = Stage.builder().id(id).game(game).name("Stage 1").description("")
                    .orderIndex(0).transitionType(TransitionType.manual).isActive(true).build();
            return Optional.of(s);
        });

        CreateStageRequest request = new CreateStageRequest();
        request.setName("Stage 1");
        request.setTransitionType("manual");

        stageService.createStage(gameId, request);

        // Verify auto-assign was called for first stage
        verify(baseRepository).setStageIdForAllInGame(any(UUID.class), eq(gameId));
    }

    @Test
    void createStage_firstStage_isActive() {
        when(gameAccessService.getAccessibleGameForEdit(gameId)).thenReturn(game);
        when(stageRepository.countByGameId(gameId)).thenReturn(0);
        when(stageRepository.save(any(Stage.class))).thenAnswer(inv -> {
            Stage saved = inv.getArgument(0);
            saved.setId(UUID.randomUUID());
            return saved;
        });
        when(stageRepository.findById(any(UUID.class))).thenAnswer(inv -> {
            UUID id = inv.getArgument(0);
            Stage s = Stage.builder().id(id).game(game).name("Stage 1").description("")
                    .orderIndex(0).transitionType(TransitionType.manual).isActive(true).build();
            return Optional.of(s);
        });

        CreateStageRequest request = new CreateStageRequest();
        request.setName("Stage 1");
        request.setTransitionType("manual");

        StageResponse response = stageService.createStage(gameId, request);

        assertTrue(response.isActive());
    }

    @Test
    void createStage_subsequentStage_isNotActive() {
        when(gameAccessService.getAccessibleGameForEdit(gameId)).thenReturn(game);
        when(stageRepository.countByGameId(gameId)).thenReturn(2);
        when(stageRepository.save(any(Stage.class))).thenAnswer(inv -> {
            Stage saved = inv.getArgument(0);
            saved.setId(UUID.randomUUID());
            return saved;
        });
        when(stageRepository.findById(any(UUID.class))).thenAnswer(inv -> {
            UUID id = inv.getArgument(0);
            Stage s = Stage.builder().id(id).game(game).name("Stage 3").description("")
                    .orderIndex(2).transitionType(TransitionType.manual).isActive(false).build();
            return Optional.of(s);
        });
        UUID triggerBaseId = UUID.randomUUID();
        when(baseRepository.existsByIdAndGameId(triggerBaseId, gameId)).thenReturn(true);

        CreateStageRequest request = new CreateStageRequest();
        request.setName("Stage 3");
        request.setTransitionType("manual");
        request.setTriggerBaseId(triggerBaseId);

        StageResponse response = stageService.createStage(gameId, request);

        assertFalse(response.isActive());
        verify(stageRepository).save(argThat(saved -> triggerBaseId.equals(saved.getTriggerBaseId())));
        assertEquals(2, response.orderIndex());
        // Should NOT auto-assign bases for subsequent stages
        verify(baseRepository, never()).setStageIdForAllInGame(any(), any());
    }

    // ── deleteStage ──────────────────────────────────────────────────

    @Test
    void deleteStage_clearsBaseStageIds() {
        UUID stageId = UUID.randomUUID();
        Stage stage = Stage.builder()
                .id(stageId).game(game).name("Stage 1").description("")
                .orderIndex(0).transitionType(TransitionType.manual).isActive(true)
                .build();

        when(stageRepository.findById(stageId)).thenReturn(Optional.of(stage));

        stageService.deleteStage(gameId, stageId);

        // Verify bases are unlinked before deletion
        verify(baseRepository).clearStageId(gameId, stageId);
        verify(stageRepository).delete(stage);
        verify(broadcaster).broadcastGameConfig(gameId, "stages", "deleted");
    }

    @Test
    void deleteStage_lastStage_allBasesFlat() {
        UUID stageId = UUID.randomUUID();
        Stage stage = Stage.builder()
                .id(stageId).game(game).name("Only Stage").description("")
                .orderIndex(0).transitionType(TransitionType.manual).isActive(true)
                .build();

        when(stageRepository.findById(stageId)).thenReturn(Optional.of(stage));

        stageService.deleteStage(gameId, stageId);

        // clearStageId nullifies all bases that had this stage
        // After deleting the last stage, no bases have stageId set
        verify(baseRepository).clearStageId(gameId, stageId);
        verify(stageRepository).delete(stage);
    }

    // ── updateStage ──────────────────────────────────────────────────

    @Test
    void updateStage_triggerType_validatesBase() {
        UUID stageId = UUID.randomUUID();
        UUID triggerBaseId = UUID.randomUUID();
        Stage stage = Stage.builder()
                .id(stageId).game(game).name("Stage 1").description("")
                .orderIndex(0).transitionType(TransitionType.manual).isActive(true)
                .build();

        when(stageRepository.findById(stageId)).thenReturn(Optional.of(stage));

        UpdateStageRequest request = new UpdateStageRequest();
        request.setName("Stage 1 Updated");
        request.setTransitionType("trigger");
        request.setTriggerBaseId(triggerBaseId);

        BadRequestException ex = assertThrows(BadRequestException.class,
                () -> stageService.updateStage(gameId, stageId, request));

        assertEquals(ErrorCode.STAGE_TRIGGER_BASE_NOT_FOUND, ex.getErrorCode());
        verify(stageRepository, never()).save(any());
    }

    @Test
    void updateStage_triggerType_succeedsWhenBaseExists() {
        UUID stageId = UUID.randomUUID();
        UUID triggerBaseId = UUID.randomUUID();
        Stage stage = Stage.builder()
                .id(stageId).game(game).name("Stage 1").description("")
                .orderIndex(0).transitionType(TransitionType.manual).isActive(true)
                .build();

        when(stageRepository.findById(stageId)).thenReturn(Optional.of(stage));
        when(baseRepository.existsByIdAndGameId(triggerBaseId, gameId)).thenReturn(true);
        when(stageRepository.save(any(Stage.class))).thenAnswer(inv -> inv.getArgument(0));

        UpdateStageRequest request = new UpdateStageRequest();
        request.setName("Stage 1 Updated");
        request.setTransitionType("trigger");
        request.setTriggerBaseId(triggerBaseId);

        StageResponse response = stageService.updateStage(gameId, stageId, request);

        assertEquals("Stage 1 Updated", response.name());
        assertEquals("trigger", response.transitionType());
        assertEquals(triggerBaseId, response.triggerBaseId());
    }

    // ── enforceBaseOrder (OW-40) ─────────────────────────────────────

    @Test
    void createStage_firstStageInheritsTheGameRouteRule() {
        Game ordered = Game.builder().id(gameId).name("Game").status(com.prayer.pointfinder.entity.GameStatus.setup).enforceBaseOrder(true).build();
        when(gameAccessService.getAccessibleGameForEdit(gameId)).thenReturn(ordered);
        when(stageRepository.countByGameId(gameId)).thenReturn(0);
        when(stageRepository.save(any(Stage.class))).thenAnswer(inv -> { Stage s = inv.getArgument(0); s.setId(UUID.randomUUID()); return s; });
        when(stageRepository.findById(any())).thenAnswer(inv -> Optional.of(Stage.builder().id(inv.getArgument(0)).game(ordered)
                .name("Explore").description("").orderIndex(0).transitionType(TransitionType.manual).isActive(true).enforceBaseOrder(true).build()));
        CreateStageRequest request = new CreateStageRequest();
        request.setName("Explore");
        request.setTransitionType("manual");

        StageResponse response = stageService.createStage(gameId, request);

        org.mockito.ArgumentCaptor<Stage> saved = org.mockito.ArgumentCaptor.forClass(Stage.class);
        verify(stageRepository).save(saved.capture());
        assertEquals(true, saved.getValue().getEnforceBaseOrder(), "the captured default route stays ordered");
        assertEquals(true, response.enforceBaseOrder());
    }

    @Test
    void createStage_isSetupOnlyOnceAnyRouteIsEnforced() {
        Game live = Game.builder().id(gameId).name("Game").status(com.prayer.pointfinder.entity.GameStatus.live).build();
        when(gameAccessService.getAccessibleGameForEdit(gameId)).thenReturn(live);
        when(baseOrderService.anyRouteEnforced(live)).thenReturn(true);
        CreateStageRequest request = new CreateStageRequest();
        request.setName("Race");
        request.setTransitionType("manual");

        com.prayer.pointfinder.exception.BadRequestException ex = org.junit.jupiter.api.Assertions.assertThrows(
                com.prayer.pointfinder.exception.BadRequestException.class, () -> stageService.createStage(gameId, request));
        assertEquals(com.prayer.pointfinder.exception.ErrorCode.BASE_ORDER_LOCKED, ex.getErrorCode());
        verify(stageRepository, never()).save(any());
    }

    @Test
    void updateStage_baseOrderFlagIsSetupOnly() {
        UUID stageId = UUID.randomUUID();
        Game live = Game.builder().id(gameId).name("Game").status(com.prayer.pointfinder.entity.GameStatus.live).build();
        Stage stage = Stage.builder().id(stageId).game(live).name("Race").description("")
                .orderIndex(1).transitionType(TransitionType.manual).isActive(false).enforceBaseOrder(false).build();
        when(stageRepository.findById(stageId)).thenReturn(Optional.of(stage));
        UpdateStageRequest request = new UpdateStageRequest();
        request.setName("Race");
        request.setTransitionType("manual");
        request.setEnforceBaseOrder(true);

        com.prayer.pointfinder.exception.BadRequestException ex = org.junit.jupiter.api.Assertions.assertThrows(
                com.prayer.pointfinder.exception.BadRequestException.class, () -> stageService.updateStage(gameId, stageId, request));
        assertEquals(com.prayer.pointfinder.exception.ErrorCode.BASE_ORDER_LOCKED, ex.getErrorCode());
    }

    @Test
    void updateStage_baseOrderFlagRoundTripsDuringSetup() {
        UUID stageId = UUID.randomUUID();
        Game setup = Game.builder().id(gameId).name("Game").status(com.prayer.pointfinder.entity.GameStatus.setup).build();
        Stage stage = Stage.builder().id(stageId).game(setup).name("Race").description("")
                .orderIndex(1).transitionType(TransitionType.manual).isActive(false).enforceBaseOrder(false).build();
        when(stageRepository.findById(stageId)).thenReturn(Optional.of(stage));
        when(stageRepository.save(any(Stage.class))).thenAnswer(inv -> inv.getArgument(0));
        UpdateStageRequest request = new UpdateStageRequest();
        request.setName("Race");
        request.setTransitionType("manual");
        request.setEnforceBaseOrder(true);

        StageResponse response = stageService.updateStage(gameId, stageId, request);

        assertEquals(true, response.enforceBaseOrder());
    }

    // ── activateTriggeredStages ──────────────────────────────────────

    @Test
    void activateTriggeredStages_opensTheStageWaitingOnTheBaseAndBroadcastsOnce() {
        UUID baseId = UUID.randomUUID();
        Stage waiting = Stage.builder().id(UUID.randomUUID()).game(game).name("Stage 2")
                .transitionType(TransitionType.trigger).triggerBaseId(baseId).isActive(false).build();
        when(stageRepository.findByGameIdAndTransitionTypeAndTriggerBaseIdAndIsActiveFalse(gameId, TransitionType.trigger, baseId))
                .thenReturn(List.of(waiting));
        when(stageRepository.activateIfTriggeredBy(eq(waiting.getId()), eq(baseId), any())).thenReturn(1);

        stageService.activateTriggeredStages(gameId, baseId);

        verify(broadcaster).broadcastStageUnlock(gameId, waiting.getId());
        verify(broadcaster).broadcastGameConfig(gameId, "stages", "activated");
    }

    @Test
    void activateTriggeredStages_staysQuietWhenAnotherCompletionAlreadyOpenedIt() {
        UUID baseId = UUID.randomUUID();
        Stage waiting = Stage.builder().id(UUID.randomUUID()).game(game).name("Stage 2")
                .transitionType(TransitionType.trigger).triggerBaseId(baseId).isActive(false).build();
        when(stageRepository.findByGameIdAndTransitionTypeAndTriggerBaseIdAndIsActiveFalse(gameId, TransitionType.trigger, baseId))
                .thenReturn(List.of(waiting));
        when(stageRepository.activateIfTriggeredBy(eq(waiting.getId()), eq(baseId), any())).thenReturn(0);

        stageService.activateTriggeredStages(gameId, baseId);

        verify(broadcaster, never()).broadcastStageUnlock(any(), any());
        verify(broadcaster, never()).broadcastGameConfig(any(), any(), any());
    }

    // ── reorderStages ────────────────────────────────────────────────

    @Test
    void reorderStagesRejectsAnIdOutsideTheGame() {
        ReorderRequest request = new ReorderRequest();
        request.setIds(List.of(UUID.randomUUID()));
        assertThrows(ResourceNotFoundException.class, () -> stageService.reorderStages(gameId, request));
        verifyNoInteractions(broadcaster);
    }

    @Test
    void reorderStages_updatesOrderIndex() {
        UUID id1 = UUID.randomUUID();
        UUID id2 = UUID.randomUUID();
        UUID id3 = UUID.randomUUID();

        ReorderRequest request = new ReorderRequest();
        request.setIds(List.of(id3, id1, id2));
        when(stageRepository.updateOrderIndex(any(), eq(gameId), anyInt())).thenReturn(1);

        stageService.reorderStages(gameId, request);

        verify(gameAccessService).getAccessibleGameForEdit(gameId);
        verify(stageRepository).updateOrderIndex(id3, gameId, 0);
        verify(stageRepository).updateOrderIndex(id1, gameId, 1);
        verify(stageRepository).updateOrderIndex(id2, gameId, 2);
        verify(broadcaster).broadcastGameConfig(gameId, "stages", "reordered");
    }
}
