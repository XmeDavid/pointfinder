package com.prayer.pointfinder.integration;

import com.prayer.pointfinder.IntegrationTestBase;
import com.prayer.pointfinder.dto.request.CreateAssignmentRequest;
import com.prayer.pointfinder.dto.request.CreateStageRequest;
import com.prayer.pointfinder.dto.request.ReorderRequest;
import com.prayer.pointfinder.dto.request.UpdateBaseRequest;
import com.prayer.pointfinder.dto.request.UpdateStageRequest;
import com.prayer.pointfinder.entity.AnswerType;
import com.prayer.pointfinder.entity.Game;
import com.prayer.pointfinder.entity.GameStatus;
import com.prayer.pointfinder.entity.Stage;
import com.prayer.pointfinder.exception.BadRequestException;
import com.prayer.pointfinder.exception.ResourceNotFoundException;
import com.prayer.pointfinder.repository.StageRepository;
import com.prayer.pointfinder.service.AssignmentService;
import com.prayer.pointfinder.service.BaseService;
import com.prayer.pointfinder.service.ChallengeService;
import com.prayer.pointfinder.service.StageService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;

class GameStructureScopeIntegrationTest extends IntegrationTestBase {
    @Autowired private StageService stages;
    @Autowired private BaseService bases;
    @Autowired private ChallengeService challenges;
    @Autowired private AssignmentService assignments;
    @Autowired private StageRepository stageRepository;
    private Game game;
    private Game other;

    @BeforeEach
    void setUpGames() {
        var operator = createOperator("structure-" + java.util.UUID.randomUUID() + "@example.test", "Password1");
        game = createGame(operator, "First", GameStatus.setup);
        other = createGame(operator, "Second", GameStatus.setup);
        SecurityContextHolder.getContext().setAuthentication(new TestingAuthenticationToken(operator, null));
    }

    @AfterEach
    void clearPrincipal() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void stageMembershipAndTriggerMustBelongToTheEditedGame() {
        var gate = createBase(game, "Gate");
        var otherGate = createBase(other, "Gate");
        var otherStage = stageRepository.save(Stage.builder().game(other).name("Other stage").build());
        var create = new CreateStageRequest();
        create.setName("Local stage");
        create.setTransitionType("manual");
        create.setTriggerBaseId(otherGate.getId());
        assertThrows(BadRequestException.class, () -> stages.createStage(game.getId(), create));
        create.setTriggerBaseId(gate.getId());
        var stage = stages.createStage(game.getId(), create);
        assertThat(stage.triggerBaseId()).isEqualTo(gate.getId());
        assertThat(stage.baseIds()).containsExactly(gate.getId());

        var update = new UpdateStageRequest();
        update.setName("Local stage");
        update.setTransitionType("trigger");
        update.setTriggerBaseId(otherGate.getId());
        assertThrows(BadRequestException.class, () -> stages.updateStage(game.getId(), stage.id(), update));
        update.setTriggerBaseId(gate.getId());
        assertThat(stages.updateStage(game.getId(), stage.id(), update).triggerBaseId()).isEqualTo(gate.getId());

        var edit = new UpdateBaseRequest();
        edit.setName("Gate");
        edit.setLat(47.0);
        edit.setLng(8.0);
        edit.setStageId(otherStage.getId());
        assertThrows(BadRequestException.class, () -> bases.updateBase(game.getId(), gate.getId(), edit));
        edit.setStageId(stage.id());
        assertThat(bases.updateBase(game.getId(), gate.getId(), edit).stageId()).isEqualTo(stage.id());
    }

    @Test
    void historicalLinksAreNotProjectedOrFollowedByReverseLookups() {
        var localBase = createBase(game, "Local");
        var otherBase = createBase(other, "Other");
        var stage = stageRepository.save(Stage.builder().game(game).name("Route").triggerBaseId(otherBase.getId()).build());
        var localChallenge = createChallenge(game, "Task", AnswerType.text, 1);
        localBase.setStageId(stage.getId());
        baseRepository.save(localBase);
        otherBase.setStageId(stage.getId());
        otherBase.setFixedChallenge(localChallenge);
        baseRepository.save(otherBase);
        localChallenge.getUnlocksBases().add(otherBase);
        challengeRepository.save(localChallenge);

        var response = stages.getStages(game.getId()).getFirst();
        assertThat(response.baseIds()).containsExactly(localBase.getId());
        assertThat(response.triggerBaseId()).isNull();
        var otherResponse = bases.getBasesByGame(other.getId()).getFirst();
        assertThat(otherResponse.stageId()).isNull();
        assertThat(otherResponse.fixedChallengeId()).isNull();
        assertThat(challenges.getChallengesByGame(game.getId()).getFirst().unlocksBaseIds()).isEmpty();
        assertThat(baseRepository.findByFixedChallengeId(localChallenge.getId())).isEmpty();
        assertThat(challengeRepository.findByUnlocksBasesContaining(otherBase.getId())).isEmpty();
        assertThrows(BadRequestException.class, () -> stages.deleteStage(game.getId(), stage.getId()));
        assertThrows(BadRequestException.class, () -> bases.deleteBase(other.getId(), otherBase.getId()));
        assertThat(stageRepository.findById(stage.getId()).orElseThrow().getTriggerBaseId()).isEqualTo(otherBase.getId());
        assertThat(baseRepository.findById(otherBase.getId()).orElseThrow().getStageId()).isEqualTo(stage.getId());
    }

    @Test
    void deletingLocalStageAndTriggerKeepsExistingNullingBehavior() {
        var trigger = createBase(game, "Trigger");
        var stage = stageRepository.save(Stage.builder().game(game).name("Local").triggerBaseId(trigger.getId()).build());
        var member = createBase(game, "Member");
        member.setStageId(stage.getId());
        baseRepository.save(member);
        bases.deleteBase(game.getId(), trigger.getId());
        assertThat(stageRepository.findById(stage.getId()).orElseThrow().getTriggerBaseId()).isNull();
        stages.deleteStage(game.getId(), stage.getId());
        assertThat(baseRepository.findById(member.getId()).orElseThrow().getStageId()).isNull();
    }

    @Test
    void mixedGameReordersRollBackEarlierPositions() {
        var stage = stageRepository.save(Stage.builder().game(game).name("Local").orderIndex(4).build());
        var otherStage = stageRepository.save(Stage.builder().game(other).name("Other").build());
        var reorder = new ReorderRequest();
        reorder.setIds(List.of(stage.getId(), otherStage.getId()));
        assertThrows(ResourceNotFoundException.class, () -> stages.reorderStages(game.getId(), reorder));
        assertThat(stageRepository.findById(stage.getId()).orElseThrow().getOrderIndex()).isEqualTo(4);
        var local = createChallenge(game, "Local", AnswerType.text, 1);
        local.setOrderIndex(4);
        challengeRepository.save(local);
        var foreign = createChallenge(other, "Other", AnswerType.text, 1);
        reorder.setIds(List.of(local.getId(), foreign.getId()));
        assertThrows(ResourceNotFoundException.class, () -> challenges.reorderChallenges(game.getId(), reorder));
        assertThat(challengeRepository.findById(local.getId()).orElseThrow().getOrderIndex()).isEqualTo(4);
    }

    @Test
    void bothAssignmentWritersCheckEveryReferenceBeforeReplacingTheGrid() {
        var base = createBase(game, "Local");
        var challenge = createChallenge(game, "Local", AnswerType.text, 1);
        var team = createTeam(game, "Local", "SCOPE1");
        var otherBase = createBase(other, "Other");
        var otherChallenge = createChallenge(other, "Other", AnswerType.text, 1);
        var otherTeam = createTeam(other, "Other", "SCOPE2");
        var request = new CreateAssignmentRequest();
        request.setBaseId(base.getId());
        request.setChallengeId(challenge.getId());
        request.setTeamId(team.getId());
        assertThat(assignments.createAssignment(game.getId(), request).teamId()).isEqualTo(team.getId());
        var original = assignments.bulkSetAssignments(game.getId(), List.of(request)).getFirst();
        for (var field : List.of("base", "challenge", "team")) {
            request.setBaseId(field.equals("base") ? otherBase.getId() : base.getId());
            request.setChallengeId(field.equals("challenge") ? otherChallenge.getId() : challenge.getId());
            request.setTeamId(field.equals("team") ? otherTeam.getId() : team.getId());
            assertThrows(BadRequestException.class, () -> assignments.createAssignment(game.getId(), request));
            assertThrows(BadRequestException.class, () -> assignments.bulkSetAssignments(game.getId(), List.of(request)));
        }
        assertThat(assignments.getAssignmentsByGame(game.getId())).containsExactly(original);
    }
}
