package com.prayer.pointfinder.integration;

import com.prayer.pointfinder.IntegrationTestBase;
import com.prayer.pointfinder.dto.request.CreateAssignmentRequest;
import com.prayer.pointfinder.dto.request.CreateBaseRequest;
import com.prayer.pointfinder.dto.request.CreateChallengeRequest;
import com.prayer.pointfinder.dto.request.UpdateChallengeRequest;
import com.prayer.pointfinder.dto.request.CreateStageRequest;
import com.prayer.pointfinder.dto.request.ReorderRequest;
import com.prayer.pointfinder.dto.request.UpdateBaseRequest;
import com.prayer.pointfinder.dto.request.UpdateStageRequest;
import com.prayer.pointfinder.entity.AnswerType;
import com.prayer.pointfinder.entity.Game;
import com.prayer.pointfinder.entity.GameStatus;
import com.prayer.pointfinder.entity.Stage;
import com.prayer.pointfinder.entity.Assignment;
import com.prayer.pointfinder.entity.Resource;
import com.prayer.pointfinder.entity.ResourceType;
import com.prayer.pointfinder.entity.Organization;
import com.prayer.pointfinder.entity.OrgMembership;
import com.prayer.pointfinder.exception.BadRequestException;
import com.prayer.pointfinder.exception.ResourceNotFoundException;
import com.prayer.pointfinder.repository.StageRepository;
import com.prayer.pointfinder.repository.ResourceRepository;
import com.prayer.pointfinder.repository.ResourceEmbedRepository;
import com.prayer.pointfinder.repository.OrganizationRepository;
import com.prayer.pointfinder.repository.OrgMembershipRepository;
import com.prayer.pointfinder.service.AssignmentService;
import com.prayer.pointfinder.service.BaseService;
import com.prayer.pointfinder.service.ChallengeService;
import com.prayer.pointfinder.service.StageService;
import com.prayer.pointfinder.service.GameService;
import com.prayer.pointfinder.service.TeamService;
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
    @Autowired private GameService games;
    @Autowired private TeamService teams;
    @Autowired private ResourceRepository resources;
    @Autowired private ResourceEmbedRepository embeds;
    @Autowired private OrganizationRepository organizations;
    @Autowired private OrgMembershipRepository memberships;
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
    void deletesOnlyCascadeWithinTheOwningGame() {
        var base = createBase(game, "Gate");
        var challenge = createChallenge(game, "Map", AnswerType.text, 1);
        var team = createTeam(game, "Hikers", "HIKERS");
        var otherBase = createBase(other, "Cabin");
        otherBase.setFixedChallenge(challenge);
        baseRepository.save(otherBase);
        assertThrows(BadRequestException.class, () -> challenges.deleteChallenge(game.getId(), challenge.getId()));
        assertThrows(BadRequestException.class, () -> games.deleteGame(game.getId()));
        assertThat(baseRepository.findById(otherBase.getId()).orElseThrow().getFixedChallenge().getId()).isEqualTo(challenge.getId());
        otherBase.setFixedChallenge(null);
        baseRepository.save(otherBase);

        var row = assignmentRepository.save(Assignment.builder().game(other).base(base).challenge(challenge).team(team).build());
        assertThrows(BadRequestException.class, () -> bases.deleteBase(game.getId(), base.getId()));
        assertThrows(BadRequestException.class, () -> challenges.deleteChallenge(game.getId(), challenge.getId()));
        assertThrows(BadRequestException.class, () -> teams.deleteTeam(game.getId(), team.getId()));
        assertThrows(BadRequestException.class, () -> games.deleteGame(game.getId()));
        assertThat(assignmentRepository.existsById(row.getId())).isTrue();
        assignmentRepository.deleteById(row.getId());

        var otherChallenge = createChallenge(other, "View", AnswerType.text, 1);
        otherChallenge.getUnlocksBases().add(base);
        challengeRepository.save(otherChallenge);
        assertThrows(BadRequestException.class, () -> bases.deleteBase(game.getId(), base.getId()));
        assertThrows(BadRequestException.class, () -> games.deleteGame(game.getId()));
        var repair = new UpdateChallengeRequest();
        repair.setTitle(otherChallenge.getTitle());
        repair.setAnswerType("text");
        repair.setPoints(1);
        repair.setUnlocksBaseIds(List.of());
        challenges.updateChallenge(other.getId(), otherChallenge.getId(), repair);
        assertThat(challengeRepository.findByGameIdAndUnlocksBasesNotEmpty(other.getId())).isEmpty();
        assertThat(gameRepository.hasIncomingForeignReferences(game.getId())).isFalse();

        base.setFixedChallenge(challenge);
        baseRepository.save(base);
        assignmentRepository.save(Assignment.builder().game(game).base(base).challenge(challenge).team(team).build());
        challenges.deleteChallenge(game.getId(), challenge.getId());
        assertThat(baseRepository.findById(base.getId()).orElseThrow().getFixedChallenge()).isNull();
        teams.deleteTeam(game.getId(), team.getId());
        games.deleteGame(game.getId());
        assertThat(gameRepository.existsById(game.getId())).isFalse();
        assertThat(baseRepository.existsById(otherBase.getId())).isTrue();
    }

    @Test
    void baseAndChallengeWritersOnlyLinkAvailableResources() {
        var local = resource(game, null);
        var foreign = resource(other, null);
        var base = new CreateBaseRequest();
        base.setName("Gate");
        base.setLat(47.0);
        base.setLng(8.0);
        base.setDescription(placeholder(foreign));
        assertThrows(BadRequestException.class, () -> bases.createBase(game.getId(), base));
        base.setDescription(placeholder(local) + placeholder(local));
        var baseId = bases.createBase(game.getId(), base).id();
        var edit = new UpdateBaseRequest();
        edit.setName(base.getName());
        edit.setLat(base.getLat());
        edit.setLng(base.getLng());
        edit.setDescription(placeholder(foreign));
        assertThrows(BadRequestException.class, () -> bases.updateBase(game.getId(), baseId, edit));
        edit.setDescription(placeholder(local));
        bases.updateBase(game.getId(), baseId, edit);
        assertThat(embeds.findResourceIdsByBaseIdIn(List.of(baseId))).containsExactly(local.getId());

        var challenge = new CreateChallengeRequest();
        challenge.setTitle("Task");
        challenge.setAnswerType("text");
        challenge.setPoints(1);
        challenge.setDescription(placeholder(foreign));
        assertThrows(BadRequestException.class, () -> challenges.createChallenge(game.getId(), challenge));
        challenge.setDescription(placeholder(local));
        var challengeId = challenges.createChallenge(game.getId(), challenge).id();
        var change = new UpdateChallengeRequest();
        change.setTitle(challenge.getTitle());
        change.setAnswerType("text");
        change.setPoints(1);
        change.setDescription(placeholder(foreign));
        assertThrows(BadRequestException.class, () -> challenges.updateChallenge(game.getId(), challengeId, change));
        change.setDescription(placeholder(local));
        challenges.updateChallenge(game.getId(), challengeId, change);
        assertThat(embeds.findResourceIdsByChallengeIdIn(List.of(challengeId))).containsExactly(local.getId());

        var imported = createBase(game, "Imported");
        imported.setDescription(placeholder(foreign));
        baseRepository.save(imported);
        edit.setDescription(placeholder(foreign) + placeholder(local));
        bases.updateBase(game.getId(), imported.getId(), edit);
        assertThat(embeds.findResourceIdsByBaseIdIn(List.of(imported.getId()))).containsExactly(local.getId());
    }

    @Test
    void orgLibraryRequiresBothTheOwningWorkspaceAndLibraryAccess() {
        var user = game.getCreatedBy();
        var org = organizations.save(Organization.builder().name("Club").slug("club-" + game.getId()).createdBy(user).build());
        var libraryFile = resource(null, org);
        var ids = java.util.Set.of(libraryFile.getId());
        assertThat(resources.findEmbeddable(ids, game.getId(), org.getId(), user.getId(), false)).isEmpty();
        memberships.save(OrgMembership.builder().organization(org).user(user).build());
        assertThat(resources.findEmbeddable(ids, game.getId(), null, user.getId(), false)).isEmpty();
        game.setOrganization(org);
        gameRepository.save(game);
        var base = new CreateBaseRequest();
        base.setName("Library");
        base.setLat(47.0);
        base.setLng(8.0);
        base.setDescription(placeholder(libraryFile));
        var baseId = bases.createBase(game.getId(), base).id();
        assertThat(embeds.findResourceIdsByBaseIdIn(List.of(baseId))).containsExactly(libraryFile.getId());
    }

    private Resource resource(Game owner, Organization org) {
        return resources.save(Resource.builder().game(owner).organization(org).createdBy(game.getCreatedBy())
                .type(ResourceType.document).name("Fixture").contentType("text/html").build());
    }

    private String placeholder(Resource resource) {
        return "<span data-resource-id=\"" + resource.getId() + "\"></span>";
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
