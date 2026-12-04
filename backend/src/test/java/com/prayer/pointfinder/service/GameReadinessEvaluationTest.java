package com.prayer.pointfinder.service;

import com.prayer.pointfinder.dto.response.GameReadinessResponse.Code;
import com.prayer.pointfinder.dto.response.GameReadinessResponse.Issue;
import com.prayer.pointfinder.entity.*;
import com.prayer.pointfinder.exception.BadRequestException;
import com.prayer.pointfinder.repository.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

import java.time.Instant;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class GameReadinessEvaluationTest {
    final Game game = Game.builder().id(UUID.randomUUID()).status(GameStatus.setup).build();
    final UUID gameId = game.getId();
    final Challenge clue = challenge("Oak riddle");
    final Team team = Team.builder().id(UUID.randomUUID()).name("Owls").build();
    final Base oak = base("Oak");
    final List<Base> bases = new ArrayList<>(List.of(oak));
    final List<Challenge> challenges = new ArrayList<>(List.of(clue));
    final List<Team> teams = new ArrayList<>(List.of(team));
    final List<Assignment> assignments = new ArrayList<>();
    final QuotaService quotas = mock();
    final TeamVariableService variables = mock();
    final GameReadinessValidator validator;

    GameReadinessEvaluationTest() {
        BaseRepository baseRepo = mock();
        ChallengeRepository challengeRepo = mock();
        TeamRepository teamRepo = mock();
        AssignmentRepository assignmentRepo = mock();
        when(baseRepo.findByGameId(gameId)).thenReturn(bases);
        when(challengeRepo.findByGameId(gameId)).thenReturn(challenges);
        when(teamRepo.findByGameId(gameId)).thenReturn(teams);
        when(assignmentRepo.findByGameId(gameId)).thenReturn(assignments);
        when(quotas.effectiveLocationCheckInAllowed(game)).thenReturn(true);
        validator = new GameReadinessValidator(baseRepo, challengeRepo, teamRepo, assignmentRepo, variables, mock(), quotas);
    }

    Base base(String name) {
        return Base.builder().game(game).id(UUID.randomUUID()).name(name).checkInMethod(CheckInMethod.QR)
                .lat(42.0).lng(0.0).build();
    }

    Challenge challenge(String title) {
        return Challenge.builder().id(UUID.randomUUID()).title(title).locationBound(false).build();
    }

    @ParameterizedTest @EnumSource(Code.class)
    void bothSurfacesAgreeBeforeAndAfterIntroducingEachBlocker(Code code) {
        assertTrue(validator.evaluate(game).issues().isEmpty());
        assertEquals(1, validator.validateGoLivePrerequisites(game).size());
        switch (code) {
            case alreadyLive -> game.setStatus(GameStatus.live);
            case activeGameLimit -> {
                game.setStatus(GameStatus.ended);
                doThrow(new BadRequestException("Active game limit reached")).when(quotas).enforceActiveGameLimit(any());
            }
            case orgLiveLimit -> {
                game.setOrganization(Organization.builder().id(UUID.randomUUID()).name("Club").build());
                doThrow(new BadRequestException("Live game limit reached")).when(quotas).enforceOrgLiveGameLimit(any());
            }
            case scheduledStart -> game.setStartDate(Instant.now().plusSeconds(3600));
            case noBases -> bases.clear();
            case nfcUnlinked -> { oak.setHidden(true); oak.setCheckInMethod(CheckInMethod.NFC); }
            case locationPlan -> {
                oak.setCheckInMethod(CheckInMethod.LOCATION);
                when(quotas.effectiveLocationCheckInAllowed(game)).thenReturn(false);
            }
            case coordinates -> { clue.setLocationBound(true); oak.setFixedChallenge(clue); oak.setLat(0.0); }
            case radius -> { oak.setCheckInMethod(CheckInMethod.LOCATION); oak.setCheckInRadiusM(201); }
            case overlap -> {
                oak.setCheckInMethod(CheckInMethod.LOCATION);
                Base pine = base("Pine"); pine.setCheckInMethod(CheckInMethod.LOCATION);
                bases.add(pine); challenges.add(challenge("Pine riddle"));
            }
            case noTeams -> teams.clear();
            case challengeCount -> bases.add(base("Pine"));
            case invalidPin -> oak.setFixedChallenge(challenge("Not from this game"));
            case invalidAssignment -> assignments.addAll(List.of(row(oak, team, clue), row(oak, team, clue)));
            case invalidLink -> assignments.add(Assignment.builder().id(UUID.randomUUID()).base(oak)
                    .challenge(challenge("Not from this game")).build());
            case routeDependency -> {
                game.setEnforceBaseOrder(true); oak.setHidden(true); clue.getUnlocksBases().add(oak);
            }
            case gameVariable, challengeVariable, variableReference -> when(variables.variableIssues(gameId, teams, challenges))
                    .thenReturn(List.of(new Issue(code, clue.getId(), Map.of("variable", "color"), "Missing value")));
            case locationUnassigned -> clue.setLocationBound(true);
            case assignmentPool -> {
                bases.add(base("Pine"));
                teams.add(Team.builder().id(UUID.randomUUID()).build());
                var other = challenge("Pine riddle"); other.setLocationBound(true); challenges.add(other);
                clue.setLocationBound(true);
                assignments.add(Assignment.builder().base(oak).challenge(clue).team(team).build());
                assignments.add(Assignment.builder().base(bases.getLast()).challenge(other).team(teams.getLast()).build());
            }
        }
        assertEquals(code, validator.evaluate(game).issues().getFirst().code());
        var error = assertThrows(BadRequestException.class, () -> validator.validateGoLivePrerequisites(game));
        assertEquals(code.name(), error.getErrors().get("readinessCode"));
    }

    @Test void uniformFillPreservesManualLinksRegardlessOfTheirOrder() {
        game.setUniformAssignment(true);
        var pine = base("Pine");
        var blue = Team.builder().id(UUID.randomUUID()).name("Blue").build();
        var green = Team.builder().id(UUID.randomUUID()).name("Green").build();
        var alternate = challenge("Alternate");
        var other = challenge("Other");
        bases.add(pine);
        teams.addAll(List.of(blue, green));
        challenges.addAll(List.of(alternate, other));
        assignments.addAll(List.of(row(oak, team, clue), row(oak, blue, alternate),
                row(pine, team, other), row(pine, blue, other), row(pine, green, clue)));
        for (int ordering = 0; ordering < 2; ordering++) {
            assertTrue(validator.evaluate(game).issues().isEmpty());
            var fill = validator.validateGoLivePrerequisites(game);
            assertEquals(1, fill.size());
            assertEquals(alternate.getId(), fill.getFirst().getChallenge().getId());
            Collections.reverse(assignments);
            Collections.reverse(bases);
        }
    }

    @Test void uniformFillReservesTheOnlyCompatibleChallengeForTheNextBase() {
        game.setUniformAssignment(true);
        var pine = base("Pine"); var birch = base("Birch");
        oak.setId(new UUID(0, 1)); pine.setId(new UUID(0, 2)); birch.setId(new UUID(0, 3));
        var blue = Team.builder().id(UUID.randomUUID()).name("Blue").build();
        var green = Team.builder().id(UUID.randomUUID()).name("Green").build();
        var alternate = challenge("Alternate"); var taken = challenge("Taken"); var last = challenge("Last");
        clue.setId(new UUID(0, 1)); alternate.setId(new UUID(0, 2));
        bases.addAll(List.of(pine, birch)); teams.addAll(List.of(blue, green));
        challenges.addAll(List.of(alternate, taken, last));
        assignments.addAll(List.of(row(oak, team, clue), row(oak, blue, alternate), row(pine, team, taken),
                row(pine, blue, clue), row(birch, team, last), row(birch, blue, last), row(birch, green, taken)));
        assertTrue(validator.evaluate(game).issues().isEmpty());
        var fill = validator.validateGoLivePrerequisites(game);
        assertEquals(2, fill.size());
        assertTrue(fill.stream().allMatch(row -> row.getTeam() == green));
        assertTrue(fill.stream().anyMatch(row -> row.getBase() == oak && row.getChallenge() == alternate));
        assertTrue(fill.stream().anyMatch(row -> row.getBase() == pine && row.getChallenge() == clue));
    }

    @Test void disjointMissingTeamsCanReuseTheOnlyCompatibleChallenge() {
        game.setUniformAssignment(true);
        var pine = base("Pine"); bases.add(pine);
        var blue = Team.builder().id(UUID.randomUUID()).name("Blue").build();
        var green = Team.builder().id(UUID.randomUUID()).name("Green").build();
        var fourth = Team.builder().id(UUID.randomUUID()).name("Fourth").build();
        teams.addAll(List.of(blue, green, fourth));
        var alternate = challenge("Alternate"); challenges.add(alternate);
        assignments.addAll(List.of(row(oak, team, clue), row(oak, blue, alternate), row(oak, fourth, alternate),
                row(pine, fourth, clue), row(pine, green, alternate), row(pine, team, alternate)));
        var fill = validator.validateGoLivePrerequisites(game);
        assertEquals(2, fill.size());
        assertTrue(fill.stream().allMatch(row -> row.getChallenge() == clue));
        assertTrue(fill.stream().anyMatch(row -> row.getBase() == oak && row.getTeam() == green));
        assertTrue(fill.stream().anyMatch(row -> row.getBase() == pine && row.getTeam() == blue));
    }

    private Assignment row(Base base, Team team, Challenge challenge) {
        return Assignment.builder().base(base).team(team).challenge(challenge).build();
    }

    @Test void perTeamDrawDoesNotRescanThePoolForEveryBase() {
        class CountedChallenge extends Challenge {
            int reads;
            @Override public UUID getId() { reads++; return super.getId(); }
        }
        game.setUniformAssignment(false);
        bases.clear(); challenges.clear(); teams.clear();
        List<CountedChallenge> pool = new ArrayList<>();
        for (int index = 0; index < 100; index++) {
            bases.add(base("Base " + index));
            var candidate = new CountedChallenge();
            candidate.setId(UUID.randomUUID());
            candidate.setTitle("Clue " + index);
            pool.add(candidate);
        }
        challenges.addAll(pool);
        for (int index = 0; index < 40; index++) teams.add(Team.builder().id(UUID.randomUUID()).build());
        var rows = validator.validateGoLivePrerequisites(game);
        assertEquals(4_000, rows.size());
        int reads = pool.stream().mapToInt(candidate -> candidate.reads).sum();
        assertTrue(reads < 10 * rows.size(), () -> "Challenge ID reads: " + reads);
    }

    @Test void newCoordinateRequirementDoesNotMaskLegacyVariableRejection() {
        oak.setFixedChallenge(clue);
        clue.setLocationBound(true);
        oak.setLat(0.0);
        when(variables.variableIssues(gameId, teams, challenges)).thenReturn(List.of(
                new Issue(Code.variableReference, clue.getId(), Map.of("variable", "color"), "Missing value")));
        assertEquals("variableReference", assertThrows(BadRequestException.class,
                () -> validator.validateGoLivePrerequisites(game)).getErrors().get("readinessCode"));
    }

    @Test void explicitLocationBoundAssignmentRequiresCoordinatesEvenForLinkedNfcBase() {
        oak.setCheckInMethod(CheckInMethod.NFC); oak.setNfcLinked(true); oak.setLng(null);
        clue.setLocationBound(true);
        assignments.add(Assignment.builder().base(oak).challenge(clue).build());
        assertEquals(oak.getId(), validator.evaluate(game).issues().getFirst().entityId());
        oak.setLng(0.0);
        assertTrue(validator.evaluate(game).issues().isEmpty());
    }

    @Test void sameChallengeAtTwoBasesForTheSameTeamConflictsEvenWhenBothArePinned() {
        Base pine = base("Pine"); bases.add(pine); challenges.add(challenge("Other"));
        oak.setFixedChallenge(clue); pine.setFixedChallenge(clue);
        assertEquals(Code.invalidAssignment, validator.evaluate(game).issues().getFirst().code());
        pine.setFixedChallenge(null);
        assertTrue(validator.evaluate(game).issues().isEmpty());
    }
}
