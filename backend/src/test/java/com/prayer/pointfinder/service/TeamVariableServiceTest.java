package com.prayer.pointfinder.service;

import com.prayer.pointfinder.dto.request.TeamVariablesBulkRequest;
import com.prayer.pointfinder.dto.response.TeamVariablesResponse;
import com.prayer.pointfinder.dto.response.VariableCompletenessResponse;
import com.prayer.pointfinder.entity.*;
import com.prayer.pointfinder.exception.BadRequestException;
import com.prayer.pointfinder.exception.ResourceNotFoundException;
import com.prayer.pointfinder.repository.ChallengeRepository;
import com.prayer.pointfinder.repository.ChallengeTeamVariableRepository;
import com.prayer.pointfinder.repository.TeamRepository;
import com.prayer.pointfinder.repository.TeamVariableRepository;
import com.prayer.pointfinder.websocket.GameEventBroadcaster;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class TeamVariableServiceTest {

    @Mock
    private TeamVariableRepository teamVariableRepository;
    @Mock
    private ChallengeTeamVariableRepository challengeTeamVariableRepository;
    @Mock
    private TeamRepository teamRepository;
    @Mock
    private ChallengeRepository challengeRepository;
    @Mock
    private GameAccessService gameAccessService;
    @Mock
    private GameEventBroadcaster eventBroadcaster;

    @InjectMocks
    private TeamVariableService teamVariableService;

    private UUID gameId;
    private UUID challengeId;
    private UUID teamId1;
    private UUID teamId2;
    private Game game;
    private Team team1;
    private Team team2;
    private Challenge challenge;

    @BeforeEach
    void setUp() {
        gameId = UUID.randomUUID();
        challengeId = UUID.randomUUID();
        teamId1 = UUID.randomUUID();
        teamId2 = UUID.randomUUID();

        game = Game.builder()
                .id(gameId)
                .name("Test Game")
                .description("Desc")
                .status(GameStatus.setup)
                .build();

        team1 = Team.builder()
                .id(teamId1)
                .game(game)
                .name("Team Alpha")
                .joinCode("ALPHA1")
                .color("#FF0000")
                .build();

        team2 = Team.builder()
                .id(teamId2)
                .game(game)
                .name("Team Beta")
                .joinCode("BETA1")
                .color("#00FF00")
                .build();

        challenge = Challenge.builder()
                .id(challengeId)
                .game(game)
                .title("Challenge One")
                .description("Desc")
                .content("Content")
                .completionContent("Done")
                .answerType(AnswerType.text)
                .autoValidate(false)
                .points(10)
                .locationBound(false)
                .build();
    }

    // ── getGameVariables ──────────────────────────────────────────────

    @Test
    void getGameVariables_returnsEmptyResponseWhenNoVariablesExist() {
        when(teamVariableRepository.findByGameId(gameId)).thenReturn(List.of());

        TeamVariablesResponse response = teamVariableService.getGameVariables(gameId);

        verify(gameAccessService).ensureCurrentUserCanAccessGame(gameId);
        assertTrue(response.variables().isEmpty());
    }

    @Test
    void getGameVariables_groupsVariablesByKeyWithTeamValues() {
        TeamVariable var1 = TeamVariable.builder()
                .game(game).team(team1).variableKey("city").variableValue("Lisbon").build();
        TeamVariable var2 = TeamVariable.builder()
                .game(game).team(team2).variableKey("city").variableValue("Porto").build();

        when(teamVariableRepository.findByGameId(gameId)).thenReturn(List.of(var1, var2));

        TeamVariablesResponse response = teamVariableService.getGameVariables(gameId);

        verify(gameAccessService).ensureCurrentUserCanAccessGame(gameId);
        assertEquals(1, response.variables().size());
        TeamVariablesResponse.VariableDefinition def = response.variables().get(0);
        assertEquals("city", def.key());
        assertEquals("Lisbon", def.teamValues().get(teamId1));
        assertEquals("Porto", def.teamValues().get(teamId2));
    }

    @Test
    void getGameVariables_groupsMultipleDistinctKeysIntoSeparateDefinitions() {
        TeamVariable var1 = TeamVariable.builder()
                .game(game).team(team1).variableKey("city").variableValue("Lisbon").build();
        TeamVariable var2 = TeamVariable.builder()
                .game(game).team(team1).variableKey("code").variableValue("ALPHA").build();

        when(teamVariableRepository.findByGameId(gameId)).thenReturn(List.of(var1, var2));

        TeamVariablesResponse response = teamVariableService.getGameVariables(gameId);

        assertEquals(2, response.variables().size());
        List<String> keys = response.variables().stream()
                .map(TeamVariablesResponse.VariableDefinition::key).toList();
        assertTrue(keys.contains("city"));
        assertTrue(keys.contains("code"));
    }

    @Test
    void getGameVariables_delegatesAccessCheckBeforeFetchingData() {
        when(teamVariableRepository.findByGameId(gameId)).thenReturn(List.of());

        teamVariableService.getGameVariables(gameId);

        // Access check must be called with the exact gameId
        verify(gameAccessService).ensureCurrentUserCanAccessGame(gameId);
    }

    // ── saveGameVariables ─────────────────────────────────────────────

    @Test
    void saveGameVariables_persistsNewVariablesAfterDeletingExisting() {
        TeamVariablesBulkRequest request = buildBulkRequest("score",
                Map.of(teamId1, "100", teamId2, "200"));

        when(gameAccessService.getAccessibleGameForEdit(gameId)).thenReturn(game);
        when(teamRepository.findByGameId(gameId)).thenReturn(List.of(team1, team2));
        when(teamVariableRepository.findByGameId(gameId)).thenReturn(List.of());

        teamVariableService.saveGameVariables(gameId, request);

        verify(teamVariableRepository).deleteByGameId(gameId);
        verify(teamVariableRepository).flush();
        ArgumentCaptor<List<TeamVariable>> captor = ArgumentCaptor.forClass(List.class);
        verify(teamVariableRepository).saveAll(captor.capture());
        List<TeamVariable> saved = captor.getValue();
        assertEquals(2, saved.size());
        assertTrue(saved.stream().allMatch(v -> v.getVariableKey().equals("score")));
        assertTrue(saved.stream().anyMatch(v -> v.getVariableValue().equals("100")));
        assertTrue(saved.stream().anyMatch(v -> v.getVariableValue().equals("200")));
    }

    @Test
    void saveGameVariables_treatsNullTeamValueAsEmptyString() {
        TeamVariablesBulkRequest request = buildBulkRequest("hint",
                Map.of(teamId1, "value"));

        // Override to also include a null-value entry
        TeamVariablesBulkRequest.TeamVariableEntry entry = new TeamVariablesBulkRequest.TeamVariableEntry();
        entry.setKey("hint");
        Map<UUID, String> values = new java.util.HashMap<>();
        values.put(teamId1, null);
        entry.setTeamValues(values);
        request.setVariables(List.of(entry));

        when(gameAccessService.getAccessibleGameForEdit(gameId)).thenReturn(game);
        when(teamRepository.findByGameId(gameId)).thenReturn(List.of(team1));
        when(teamVariableRepository.findByGameId(gameId)).thenReturn(List.of());

        teamVariableService.saveGameVariables(gameId, request);

        ArgumentCaptor<List<TeamVariable>> captor = ArgumentCaptor.forClass(List.class);
        verify(teamVariableRepository).saveAll(captor.capture());
        assertEquals("", captor.getValue().get(0).getVariableValue());
    }

    @Test
    void saveGameVariables_throwsBadRequestExceptionWhenTeamIdNotFound() {
        UUID unknownTeamId = UUID.randomUUID();
        TeamVariablesBulkRequest request = buildBulkRequest("score",
                Map.of(unknownTeamId, "50"));

        when(gameAccessService.getAccessibleGameForEdit(gameId)).thenReturn(game);
        when(teamRepository.findByGameId(gameId)).thenReturn(List.of(team1));

        BadRequestException ex = assertThrows(BadRequestException.class,
                () -> teamVariableService.saveGameVariables(gameId, request));

        assertTrue(ex.getMessage().contains(unknownTeamId.toString()));
        verify(teamVariableRepository, never()).saveAll(anyList());
    }

    @Test
    void saveGameVariables_throwsBadRequestExceptionForInvalidVariableKey_startingWithDigit() {
        TeamVariablesBulkRequest request = buildBulkRequest("1invalid",
                Map.of(teamId1, "value"));

        when(gameAccessService.getAccessibleGameForEdit(gameId)).thenReturn(game);
        when(teamRepository.findByGameId(gameId)).thenReturn(List.of(team1));

        BadRequestException ex = assertThrows(BadRequestException.class,
                () -> teamVariableService.saveGameVariables(gameId, request));

        assertTrue(ex.getMessage().contains("1invalid"));
    }

    @Test
    void saveGameVariables_throwsBadRequestExceptionForInvalidVariableKey_containingHyphen() {
        TeamVariablesBulkRequest request = buildBulkRequest("my-key",
                Map.of(teamId1, "value"));

        when(gameAccessService.getAccessibleGameForEdit(gameId)).thenReturn(game);
        when(teamRepository.findByGameId(gameId)).thenReturn(List.of(team1));

        BadRequestException ex = assertThrows(BadRequestException.class,
                () -> teamVariableService.saveGameVariables(gameId, request));

        assertTrue(ex.getMessage().contains("my-key"));
    }

    @Test
    void saveGameVariables_throwsBadRequestExceptionForInvalidVariableKey_containingSpace() {
        TeamVariablesBulkRequest request = buildBulkRequest("bad key",
                Map.of(teamId1, "value"));

        when(gameAccessService.getAccessibleGameForEdit(gameId)).thenReturn(game);
        when(teamRepository.findByGameId(gameId)).thenReturn(List.of(team1));

        BadRequestException ex = assertThrows(BadRequestException.class,
                () -> teamVariableService.saveGameVariables(gameId, request));

        assertTrue(ex.getMessage().contains("bad key"));
    }

    @Test
    void saveGameVariables_acceptsValidKeyWithUnderscoresAndDigits() {
        TeamVariablesBulkRequest request = buildBulkRequest("score_1",
                Map.of(teamId1, "42"));

        when(gameAccessService.getAccessibleGameForEdit(gameId)).thenReturn(game);
        when(teamRepository.findByGameId(gameId)).thenReturn(List.of(team1));
        when(teamVariableRepository.findByGameId(gameId)).thenReturn(List.of());

        assertDoesNotThrow(() -> teamVariableService.saveGameVariables(gameId, request));
        verify(teamVariableRepository).saveAll(anyList());
    }

    @Test
    void saveGameVariables_savesEmptyListWhenNoEntriesProvided() {
        TeamVariablesBulkRequest request = new TeamVariablesBulkRequest();
        request.setVariables(List.of());

        when(gameAccessService.getAccessibleGameForEdit(gameId)).thenReturn(game);
        when(teamRepository.findByGameId(gameId)).thenReturn(List.of(team1));
        when(teamVariableRepository.findByGameId(gameId)).thenReturn(List.of());

        teamVariableService.saveGameVariables(gameId, request);

        verify(teamVariableRepository).deleteByGameId(gameId);
        ArgumentCaptor<List<TeamVariable>> captor = ArgumentCaptor.forClass(List.class);
        verify(teamVariableRepository).saveAll(captor.capture());
        assertTrue(captor.getValue().isEmpty());
    }

    // ── getChallengeVariables ─────────────────────────────────────────

    @Test
    void getChallengeVariables_returnsEmptyResponseWhenNoneExist() {
        when(challengeRepository.findById(challengeId)).thenReturn(Optional.of(challenge));
        when(challengeTeamVariableRepository.findByChallengeId(challengeId)).thenReturn(List.of());

        TeamVariablesResponse response = teamVariableService.getChallengeVariables(gameId, challengeId);

        verify(gameAccessService).ensureCurrentUserCanAccessGame(gameId);
        assertTrue(response.variables().isEmpty());
    }

    @Test
    void getChallengeVariables_groupsVariablesByKeyWithTeamValues() {
        ChallengeTeamVariable var1 = ChallengeTeamVariable.builder()
                .challenge(challenge).team(team1).variableKey("hint").variableValue("Look up").build();
        ChallengeTeamVariable var2 = ChallengeTeamVariable.builder()
                .challenge(challenge).team(team2).variableKey("hint").variableValue("Look down").build();

        when(challengeRepository.findById(challengeId)).thenReturn(Optional.of(challenge));
        when(challengeTeamVariableRepository.findByChallengeId(challengeId))
                .thenReturn(List.of(var1, var2));

        TeamVariablesResponse response = teamVariableService.getChallengeVariables(gameId, challengeId);

        assertEquals(1, response.variables().size());
        TeamVariablesResponse.VariableDefinition def = response.variables().get(0);
        assertEquals("hint", def.key());
        assertEquals("Look up", def.teamValues().get(teamId1));
        assertEquals("Look down", def.teamValues().get(teamId2));
    }

    @Test
    void getChallengeVariables_throwsResourceNotFoundExceptionWhenChallengeDoesNotExist() {
        when(challengeRepository.findById(challengeId)).thenReturn(Optional.empty());

        ResourceNotFoundException ex = assertThrows(ResourceNotFoundException.class,
                () -> teamVariableService.getChallengeVariables(gameId, challengeId));

        assertTrue(ex.getMessage().contains(challengeId.toString()));
    }

    @Test
    void getChallengeVariables_throwsBadRequestExceptionWhenChallengeDoesNotBelongToGame() {
        UUID otherGameId = UUID.randomUUID();
        Game otherGame = Game.builder()
                .id(otherGameId)
                .name("Other Game")
                .description("")
                .status(GameStatus.setup)
                .build();
        Challenge foreignChallenge = Challenge.builder()
                .id(challengeId)
                .game(otherGame)
                .title("Foreign Challenge")
                .description("")
                .content("")
                .completionContent("")
                .answerType(AnswerType.text)
                .autoValidate(false)
                .points(5)
                .locationBound(false)
                .build();

        when(challengeRepository.findById(challengeId)).thenReturn(Optional.of(foreignChallenge));
        doThrow(new BadRequestException("Challenge does not belong to this game"))
                .when(gameAccessService).ensureBelongsToGame("Challenge", otherGameId, gameId);

        BadRequestException ex = assertThrows(BadRequestException.class,
                () -> teamVariableService.getChallengeVariables(gameId, challengeId));

        assertTrue(ex.getMessage().contains("Challenge does not belong to this game"));
    }

    // ── saveChallengeVariables ────────────────────────────────────────

    @Test
    void saveChallengeVariables_persistsNewVariablesAfterDeletingExisting() {
        TeamVariablesBulkRequest request = buildBulkRequest("clue",
                Map.of(teamId1, "East wing", teamId2, "West wing"));

        when(challengeRepository.findById(challengeId)).thenReturn(Optional.of(challenge));
        when(teamRepository.findByGameId(gameId)).thenReturn(List.of(team1, team2));
        when(challengeTeamVariableRepository.findByChallengeId(challengeId)).thenReturn(List.of());

        teamVariableService.saveChallengeVariables(gameId, challengeId, request);

        verify(challengeTeamVariableRepository).deleteByChallengeId(challengeId);
        verify(challengeTeamVariableRepository).flush();
        ArgumentCaptor<List<ChallengeTeamVariable>> captor = ArgumentCaptor.forClass(List.class);
        verify(challengeTeamVariableRepository).saveAll(captor.capture());
        List<ChallengeTeamVariable> saved = captor.getValue();
        assertEquals(2, saved.size());
        assertTrue(saved.stream().allMatch(v -> v.getVariableKey().equals("clue")));
        assertTrue(saved.stream().anyMatch(v -> v.getVariableValue().equals("East wing")));
        assertTrue(saved.stream().anyMatch(v -> v.getVariableValue().equals("West wing")));
    }

    @Test
    void saveChallengeVariables_treatsNullTeamValueAsEmptyString() {
        TeamVariablesBulkRequest.TeamVariableEntry entry = new TeamVariablesBulkRequest.TeamVariableEntry();
        entry.setKey("clue");
        Map<UUID, String> values = new java.util.HashMap<>();
        values.put(teamId1, null);
        entry.setTeamValues(values);
        TeamVariablesBulkRequest request = new TeamVariablesBulkRequest();
        request.setVariables(List.of(entry));

        when(challengeRepository.findById(challengeId)).thenReturn(Optional.of(challenge));
        when(teamRepository.findByGameId(gameId)).thenReturn(List.of(team1));
        when(challengeTeamVariableRepository.findByChallengeId(challengeId)).thenReturn(List.of());

        teamVariableService.saveChallengeVariables(gameId, challengeId, request);

        ArgumentCaptor<List<ChallengeTeamVariable>> captor = ArgumentCaptor.forClass(List.class);
        verify(challengeTeamVariableRepository).saveAll(captor.capture());
        assertEquals("", captor.getValue().get(0).getVariableValue());
    }

    @Test
    void saveChallengeVariables_throwsBadRequestExceptionWhenTeamIdNotFound() {
        UUID unknownTeamId = UUID.randomUUID();
        TeamVariablesBulkRequest request = buildBulkRequest("clue",
                Map.of(unknownTeamId, "hint text"));

        when(challengeRepository.findById(challengeId)).thenReturn(Optional.of(challenge));
        when(teamRepository.findByGameId(gameId)).thenReturn(List.of(team1));

        BadRequestException ex = assertThrows(BadRequestException.class,
                () -> teamVariableService.saveChallengeVariables(gameId, challengeId, request));

        assertTrue(ex.getMessage().contains(unknownTeamId.toString()));
        verify(challengeTeamVariableRepository, never()).saveAll(anyList());
    }

    @Test
    void saveChallengeVariables_throwsBadRequestExceptionForInvalidVariableKey() {
        TeamVariablesBulkRequest request = buildBulkRequest("invalid-key",
                Map.of(teamId1, "value"));

        when(challengeRepository.findById(challengeId)).thenReturn(Optional.of(challenge));
        when(teamRepository.findByGameId(gameId)).thenReturn(List.of(team1));

        BadRequestException ex = assertThrows(BadRequestException.class,
                () -> teamVariableService.saveChallengeVariables(gameId, challengeId, request));

        assertTrue(ex.getMessage().contains("invalid-key"));
    }

    @Test
    void saveChallengeVariables_throwsResourceNotFoundExceptionWhenChallengeDoesNotExist() {
        TeamVariablesBulkRequest request = buildBulkRequest("clue",
                Map.of(teamId1, "value"));

        when(challengeRepository.findById(challengeId)).thenReturn(Optional.empty());

        assertThrows(ResourceNotFoundException.class,
                () -> teamVariableService.saveChallengeVariables(gameId, challengeId, request));
    }

    @Test
    void saveChallengeVariables_linksEachVariableToTheChallengeEntity() {
        TeamVariablesBulkRequest request = buildBulkRequest("secret",
                Map.of(teamId1, "X47"));

        when(challengeRepository.findById(challengeId)).thenReturn(Optional.of(challenge));
        when(teamRepository.findByGameId(gameId)).thenReturn(List.of(team1));
        when(challengeTeamVariableRepository.findByChallengeId(challengeId)).thenReturn(List.of());

        teamVariableService.saveChallengeVariables(gameId, challengeId, request);

        ArgumentCaptor<List<ChallengeTeamVariable>> captor = ArgumentCaptor.forClass(List.class);
        verify(challengeTeamVariableRepository).saveAll(captor.capture());
        ChallengeTeamVariable saved = captor.getValue().get(0);
        assertEquals(challenge, saved.getChallenge());
        assertEquals(team1, saved.getTeam());
    }

    private TeamVariable value(Team team, String key, String text) {
        return TeamVariable.builder().game(game).team(team).variableKey(key).variableValue(text).build();
    }

    @Test
    void blankEditorPlaceholdersAreNotValuesAndIssuesIdentifyTheEditor() {
        var clue = challenge;
        clue.setContent("Find {{key}}");
        var scoped = ChallengeTeamVariable.builder().team(team1).challenge(clue).variableKey("key").variableValue(" ").build();
        var global = value(team1, "key", "\t");
        when(teamVariableRepository.findByGameId(gameId)).thenReturn(List.of(global));
        when(challengeTeamVariableRepository.findByGameId(gameId)).thenReturn(List.of(scoped));
        var issues = teamVariableService.variableIssues(gameId, List.of(team1), List.of(clue));
        assertEquals(List.of(teamId1, challengeId, challengeId), issues.stream().map(issue -> issue.entityId()).toList());
        assertEquals("key", issues.getFirst().params().get("variable"));
        assertEquals(teamId1.toString(), issues.getLast().params().get("teamId"));
        global.setVariableValue("north");
        scoped.setVariableValue("south");
        assertTrue(teamVariableService.variableIssues(gameId, List.of(team1), List.of(clue)).isEmpty());
    }

    // ── checkCompleteness ─────────────────────────────────────────────

    @Test
    void checkCompleteness_returnsCompleteWhenNoTeamsExist() {
        when(teamRepository.findByGameId(gameId)).thenReturn(List.of());

        VariableCompletenessResponse response = teamVariableService.checkCompleteness(gameId);

        verify(gameAccessService).ensureCurrentUserCanAccessGame(gameId);
        assertTrue(response.complete());
        assertTrue(response.errors().isEmpty());
    }

    @Test
    void checkCompleteness_returnsCompleteWhenAllVariablesArePresentForAllTeams() {
        when(teamRepository.findByGameId(gameId)).thenReturn(List.of(team1, team2));
        when(teamVariableRepository.findByGameId(gameId)).thenReturn(List.of(
                value(team1, "city", "A"), value(team2, "city", "B")));
        when(challengeTeamVariableRepository.findByGameId(gameId)).thenReturn(List.of());
        when(challengeRepository.findByGameId(gameId)).thenReturn(List.of());

        VariableCompletenessResponse response = teamVariableService.checkCompleteness(gameId);

        assertTrue(response.complete());
        assertTrue(response.errors().isEmpty());
    }

    @Test
    void checkCompleteness_returnsErrorWhenGameVariableMissingForSomeTeams() {
        when(teamRepository.findByGameId(gameId)).thenReturn(List.of(team1, team2, Team.builder().id(UUID.randomUUID()).build()));
        when(teamVariableRepository.findByGameId(gameId)).thenReturn(List.of(
                value(team1, "city", "A"), value(team2, "city", "B")));
        when(challengeTeamVariableRepository.findByGameId(gameId)).thenReturn(List.of());
        when(challengeRepository.findByGameId(gameId)).thenReturn(List.of());

        VariableCompletenessResponse response = teamVariableService.checkCompleteness(gameId);

        assertFalse(response.complete());
        assertEquals(1, response.errors().size());
        String error = response.errors().get(0);
        assertTrue(error.contains("city"));
        assertTrue(error.contains("1 team(s)"));
    }

    @Test
    void checkCompleteness_returnsErrorWhenChallengeVariableMissingForSomeTeams() {
        ChallengeTeamVariable var1 = ChallengeTeamVariable.builder()
                .challenge(challenge).team(team1).variableKey("clue").variableValue("A").build();

        when(teamRepository.findByGameId(gameId)).thenReturn(List.of(team1, team2));
        when(teamVariableRepository.findByGameId(gameId)).thenReturn(List.of());
        when(challengeTeamVariableRepository.findByGameId(gameId)).thenReturn(List.of(var1));
        when(challengeRepository.findByGameId(gameId)).thenReturn(List.of(challenge));

        VariableCompletenessResponse response = teamVariableService.checkCompleteness(gameId);

        assertFalse(response.complete());
        assertEquals(1, response.errors().size());
        String error = response.errors().get(0);
        assertTrue(error.contains("Challenge One"));
        assertTrue(error.contains("clue"));
        assertTrue(error.contains("1 team(s)"));
    }

    @Test
    void checkCompleteness_returnsMultipleErrorsWhenSeveralVariablesMissing() {
        when(teamRepository.findByGameId(gameId)).thenReturn(List.of(team1, team2));
        when(teamVariableRepository.findByGameId(gameId)).thenReturn(List.of(
                value(team1, "city", "A"), value(team2, "code", "\t")));
        when(challengeTeamVariableRepository.findByGameId(gameId)).thenReturn(List.of());
        when(challengeRepository.findByGameId(gameId)).thenReturn(List.of());

        VariableCompletenessResponse response = teamVariableService.checkCompleteness(gameId);

        assertFalse(response.complete());
        assertEquals(2, response.errors().size());
    }

    @Test
    void checkCompleteness_usesUnknownTitleWhenChallengeNotFoundInRepository() {
        UUID unknownChallengeId = UUID.randomUUID();
        // Build a challenge object whose ID is not in challengeRepository.findByGameId
        Challenge orphanChallenge = Challenge.builder()
                .id(unknownChallengeId)
                .game(game)
                .title("Orphan")
                .description("")
                .content("")
                .completionContent("")
                .answerType(AnswerType.text)
                .autoValidate(false)
                .points(5)
                .locationBound(false)
                .build();

        ChallengeTeamVariable var1 = ChallengeTeamVariable.builder()
                .challenge(orphanChallenge).team(team1).variableKey("clue").variableValue("A").build();

        when(teamRepository.findByGameId(gameId)).thenReturn(List.of(team1, team2));
        when(teamVariableRepository.findByGameId(gameId)).thenReturn(List.of());
        // challengeRepository.findByGameId returns an empty list, so the title lookup misses
        when(challengeTeamVariableRepository.findByGameId(gameId)).thenReturn(List.of(var1));
        when(challengeRepository.findByGameId(gameId)).thenReturn(List.of());

        VariableCompletenessResponse response = teamVariableService.checkCompleteness(gameId);

        assertFalse(response.complete());
        String error = response.errors().get(0);
        assertTrue(error.contains("Unknown"));
    }

    // ── validateVariableCompleteness (public) ─────────────────────────

    @Test
    void validateVariableCompleteness_returnsEmptyListWhenZeroTeams() {
        when(teamRepository.findByGameId(gameId)).thenReturn(List.of());

        List<String> errors = teamVariableService.validateVariableCompleteness(gameId);

        assertTrue(errors.isEmpty());
        // Repositories for variables should not be queried when there are no teams
        verifyNoInteractions(teamVariableRepository);
        verifyNoInteractions(challengeTeamVariableRepository);
    }

    @Test
    void validateVariableCompleteness_returnsNoErrorsWhenAllGameVariablesComplete() {
        when(teamRepository.findByGameId(gameId)).thenReturn(List.of(team1, team2));
        when(teamVariableRepository.findByGameId(gameId)).thenReturn(List.of(
                value(team1, "region", "A"), value(team2, "region", "B")));
        when(challengeTeamVariableRepository.findByGameId(gameId)).thenReturn(List.of());
        when(challengeRepository.findByGameId(gameId)).thenReturn(List.of());

        List<String> errors = teamVariableService.validateVariableCompleteness(gameId);

        assertTrue(errors.isEmpty());
    }

    @Test
    void validateVariableCompleteness_reportsCorrectMissingCountForGameVariable() {
        when(teamRepository.findByGameId(gameId)).thenReturn(List.of(team1, team2, Team.builder().id(UUID.randomUUID()).build(), Team.builder().id(UUID.randomUUID()).build()));
        when(teamVariableRepository.findByGameId(gameId)).thenReturn(List.of(
                value(team1, "region", "A"), value(team2, "region", "B")));
        when(challengeTeamVariableRepository.findByGameId(gameId)).thenReturn(List.of());
        when(challengeRepository.findByGameId(gameId)).thenReturn(List.of());

        List<String> errors = teamVariableService.validateVariableCompleteness(gameId);

        assertEquals(1, errors.size());
        // 4 teams total - 2 present = 2 missing
        assertTrue(errors.get(0).contains("2 team(s)"));
    }

    @Test
    void validateVariableCompleteness_doesNotReportErrorWhenAllTeamsCoveredForChallengeVariable() {
        ChallengeTeamVariable var1 = ChallengeTeamVariable.builder()
                .challenge(challenge).team(team1).variableKey("secret").variableValue("A").build();
        ChallengeTeamVariable var2 = ChallengeTeamVariable.builder()
                .challenge(challenge).team(team2).variableKey("secret").variableValue("B").build();

        when(teamRepository.findByGameId(gameId)).thenReturn(List.of(team1, team2));
        when(teamVariableRepository.findByGameId(gameId)).thenReturn(List.of());
        when(challengeTeamVariableRepository.findByGameId(gameId)).thenReturn(List.of(var1, var2));
        when(challengeRepository.findByGameId(gameId)).thenReturn(List.of(challenge));

        List<String> errors = teamVariableService.validateVariableCompleteness(gameId);

        assertTrue(errors.isEmpty());
    }

    // ── Challenge-reference scanning (undefined {{key}} references) ───

    @Test
    void validateVariableCompleteness_flagsUndefinedReferenceInChallengeContent() {
        Challenge ch = Challenge.builder()
                .id(challengeId)
                .game(game)
                .title("Find the treasure")
                .description("")
                .content("Find the {{secret}} location")
                .completionContent("")
                .correctAnswer(List.of("{{secret}}"))
                .answerType(AnswerType.text)
                .autoValidate(true)
                .points(10)
                .locationBound(false)
                .build();

        when(teamRepository.findByGameId(gameId)).thenReturn(List.of(team1));
        when(challengeRepository.findByGameId(gameId)).thenReturn(List.of(ch));
        when(teamVariableRepository.findByGameId(gameId)).thenReturn(List.of());
        when(challengeTeamVariableRepository.findByGameId(gameId)).thenReturn(List.of());

        List<String> errors = teamVariableService.validateVariableCompleteness(gameId);

        assertFalse(errors.isEmpty(), "expected an error flagging the undefined reference");
        assertTrue(
                errors.stream().anyMatch(e -> e.contains("secret") && e.contains("Team Alpha")),
                "expected error mentioning 'secret' and team 'Team Alpha', got: " + errors
        );
    }

    @Test
    void validateVariableCompleteness_passesWhenAllReferencesResolveAtGameScope() {
        Challenge ch = Challenge.builder()
                .id(challengeId)
                .game(game)
                .title("Challenge with vars")
                .description("")
                .content("Find {{secret}}")
                .completionContent("")
                .correctAnswer(List.of("{{secret}}"))
                .answerType(AnswerType.text)
                .autoValidate(true)
                .points(10)
                .locationBound(false)
                .build();

        TeamVariable tv = TeamVariable.builder()
                .game(game).team(team1).variableKey("secret").variableValue("FOX").build();

        when(teamRepository.findByGameId(gameId)).thenReturn(List.of(team1));
        when(challengeRepository.findByGameId(gameId)).thenReturn(List.of(ch));
        when(teamVariableRepository.findByGameId(gameId)).thenReturn(List.of(tv));
        when(challengeTeamVariableRepository.findByGameId(gameId)).thenReturn(List.of());

        List<String> errors = teamVariableService.validateVariableCompleteness(gameId);

        assertTrue(errors.isEmpty(), "expected no errors, got: " + errors);
    }

    @Test
    void validateVariableCompleteness_passesWhenReferenceResolvedAtChallengeScopeOnly() {
        Challenge ch = Challenge.builder()
                .id(challengeId)
                .game(game)
                .title("Challenge with challenge-scope var")
                .description("")
                .content("Find {{clue}}")
                .completionContent("")
                .correctAnswer(List.of())
                .answerType(AnswerType.text)
                .autoValidate(false)
                .points(10)
                .locationBound(false)
                .build();

        ChallengeTeamVariable ctv = ChallengeTeamVariable.builder()
                .challenge(ch).team(team1).variableKey("clue").variableValue("Look up").build();

        when(teamRepository.findByGameId(gameId)).thenReturn(List.of(team1));
        when(challengeRepository.findByGameId(gameId)).thenReturn(List.of(ch));
        when(teamVariableRepository.findByGameId(gameId)).thenReturn(List.of());
        when(challengeTeamVariableRepository.findByGameId(gameId)).thenReturn(List.of(ctv));

        List<String> errors = teamVariableService.validateVariableCompleteness(gameId);

        assertTrue(errors.isEmpty(), "expected no errors, got: " + errors);
    }

    @Test
    void validateVariableCompleteness_flagsReferenceMissingForOneOfMultipleTeams() {
        Challenge ch = Challenge.builder()
                .id(challengeId)
                .game(game)
                .title("Shared challenge")
                .description("")
                .content("")
                .completionContent("")
                .correctAnswer(List.of("{{secret}}"))
                .answerType(AnswerType.text)
                .autoValidate(true)
                .points(10)
                .locationBound(false)
                .build();

        // Only team1 has 'secret' defined — team2 is missing a value
        TeamVariable tv1 = TeamVariable.builder()
                .game(game).team(team1).variableKey("secret").variableValue("FOX").build();

        when(teamRepository.findByGameId(gameId)).thenReturn(List.of(team1, team2));
        when(challengeRepository.findByGameId(gameId)).thenReturn(List.of(ch));
        when(teamVariableRepository.findByGameId(gameId)).thenReturn(List.of(tv1));
        when(challengeTeamVariableRepository.findByGameId(gameId)).thenReturn(List.of());

        List<String> errors = teamVariableService.validateVariableCompleteness(gameId);

        assertTrue(
                errors.stream().anyMatch(e -> e.contains("secret") && e.contains("Team Beta")),
                "expected error mentioning 'secret' and missing team 'Team Beta', got: " + errors
        );
    }

    @Test
    void validateVariableCompleteness_ignoresChallengesWithNoVariableReferences() {
        Challenge ch = Challenge.builder()
                .id(challengeId)
                .game(game)
                .title("Plain challenge")
                .description("")
                .content("Just plain text with no template markers")
                .completionContent("")
                .correctAnswer(List.of("literal answer"))
                .answerType(AnswerType.text)
                .autoValidate(false)
                .points(10)
                .locationBound(false)
                .build();

        when(teamRepository.findByGameId(gameId)).thenReturn(List.of(team1));
        when(challengeRepository.findByGameId(gameId)).thenReturn(List.of(ch));
        when(teamVariableRepository.findByGameId(gameId)).thenReturn(List.of());
        when(challengeTeamVariableRepository.findByGameId(gameId)).thenReturn(List.of());

        List<String> errors = teamVariableService.validateVariableCompleteness(gameId);

        assertTrue(errors.isEmpty(), "expected no errors for challenges without variable references");
    }

    // ── Key validation edge cases ─────────────────────────────────────

    @Test
    void saveGameVariables_acceptsSingleLetterKey() {
        TeamVariablesBulkRequest request = buildBulkRequest("x", Map.of(teamId1, "val"));

        when(gameAccessService.getAccessibleGameForEdit(gameId)).thenReturn(game);
        when(teamRepository.findByGameId(gameId)).thenReturn(List.of(team1));
        when(teamVariableRepository.findByGameId(gameId)).thenReturn(List.of());

        assertDoesNotThrow(() -> teamVariableService.saveGameVariables(gameId, request));
    }

    @Test
    void saveGameVariables_throwsBadRequestExceptionForKeyWithLeadingUnderscore() {
        TeamVariablesBulkRequest request = buildBulkRequest("_badKey", Map.of(teamId1, "val"));

        when(gameAccessService.getAccessibleGameForEdit(gameId)).thenReturn(game);
        when(teamRepository.findByGameId(gameId)).thenReturn(List.of(team1));

        BadRequestException ex = assertThrows(BadRequestException.class,
                () -> teamVariableService.saveGameVariables(gameId, request));

        assertTrue(ex.getMessage().contains("_badKey"));
    }

    @Test
    void saveGameVariables_supportsMultipleEntriesWithDifferentKeys() {
        TeamVariablesBulkRequest request = new TeamVariablesBulkRequest();

        TeamVariablesBulkRequest.TeamVariableEntry entry1 = new TeamVariablesBulkRequest.TeamVariableEntry();
        entry1.setKey("city");
        entry1.setTeamValues(Map.of(teamId1, "Lisbon"));

        TeamVariablesBulkRequest.TeamVariableEntry entry2 = new TeamVariablesBulkRequest.TeamVariableEntry();
        entry2.setKey("code");
        entry2.setTeamValues(Map.of(teamId1, "ALPHA"));

        request.setVariables(List.of(entry1, entry2));

        when(gameAccessService.getAccessibleGameForEdit(gameId)).thenReturn(game);
        when(teamRepository.findByGameId(gameId)).thenReturn(List.of(team1));
        when(teamVariableRepository.findByGameId(gameId)).thenReturn(List.of());

        teamVariableService.saveGameVariables(gameId, request);

        ArgumentCaptor<List<TeamVariable>> captor = ArgumentCaptor.forClass(List.class);
        verify(teamVariableRepository).saveAll(captor.capture());
        assertEquals(2, captor.getValue().size());
    }

    // ── Helpers ───────────────────────────────────────────────────────

    private TeamVariablesBulkRequest buildBulkRequest(String key, Map<UUID, String> teamValues) {
        TeamVariablesBulkRequest.TeamVariableEntry entry = new TeamVariablesBulkRequest.TeamVariableEntry();
        entry.setKey(key);
        entry.setTeamValues(teamValues);
        TeamVariablesBulkRequest request = new TeamVariablesBulkRequest();
        request.setVariables(List.of(entry));
        return request;
    }
}
