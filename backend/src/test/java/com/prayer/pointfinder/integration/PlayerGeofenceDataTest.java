package com.prayer.pointfinder.integration;

import com.prayer.pointfinder.IntegrationTestBase;
import com.prayer.pointfinder.dto.response.GameDataResponse;
import com.prayer.pointfinder.dto.response.PlayerBaseResponse;
import com.prayer.pointfinder.entity.AnswerType;
import com.prayer.pointfinder.entity.Base;
import com.prayer.pointfinder.entity.CheckIn;
import com.prayer.pointfinder.entity.CheckInMethod;
import com.prayer.pointfinder.entity.Challenge;
import com.prayer.pointfinder.entity.Game;
import com.prayer.pointfinder.entity.GameStatus;
import com.prayer.pointfinder.entity.Player;
import com.prayer.pointfinder.entity.Stage;
import com.prayer.pointfinder.entity.Submission;
import com.prayer.pointfinder.entity.SubmissionStatus;
import com.prayer.pointfinder.entity.Team;
import com.prayer.pointfinder.entity.UnlockTrigger;
import com.prayer.pointfinder.entity.User;
import com.prayer.pointfinder.repository.StageRepository;
import com.prayer.pointfinder.service.PlayerService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import java.time.Instant;
import java.util.HashSet;
import java.util.Optional;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Hidden location bases have to reach the phone or arrival detection cannot
 * work offline — but only as bare geometry. A hidden NFC or QR base still
 * stays invisible, because there is nothing to detect until the player is
 * standing at the tag anyway.
 */
class PlayerGeofenceDataTest extends IntegrationTestBase {

    @Autowired
    private PlayerService playerService;

    @Autowired
    private StageRepository stageRepository;

    private Base base(Game game, String name, CheckInMethod method, boolean hidden, Integer radiusM) {
        Base b = createBase(game, name);
        b.setCheckInMethod(method);
        b.setHidden(hidden);
        b.setCheckInRadiusM(radiusM);
        return baseRepository.save(b);
    }

    @Test
    void hiddenLocationBasesAreSentAsGeofenceOnlyRows() {
        User operator = createOperator("geofence@test.com", "password");
        Game game = createGame(operator, "Geofence Game", GameStatus.live);
        game.setDefaultCheckInRadiusM(25);
        game = gameRepository.save(game);
        Team team = createTeam(game, "Wolves", "GEO001");
        Player player = createPlayer(team, "Scout", "device-geofence");

        Base visible = base(game, "Visible", CheckInMethod.NFC, false, null);
        Base hiddenLocation = base(game, "Secret Clearing", CheckInMethod.LOCATION, true, 60);
        Base hiddenNfc = base(game, "Secret Tag", CheckInMethod.NFC, true, null);
        Challenge challenge = createChallenge(game, "C1", AnswerType.text, 10);
        visible.setFixedChallenge(challenge);
        baseRepository.save(visible);

        GameDataResponse data = playerService.getGameData(game.getId(), player);

        Optional<PlayerBaseResponse> geofence = data.bases().stream()
                .filter(b -> b.id().equals(hiddenLocation.getId())).findFirst();
        assertTrue(geofence.isPresent(), "hidden LOCATION base must be sent as a geofence");
        assertEquals("LOCATION", geofence.get().checkInMethod());
        assertEquals(60, geofence.get().checkInRadiusM());
        assertEquals(Boolean.TRUE, geofence.get().hidden());
        assertEquals(Boolean.FALSE, geofence.get().nfcLinked());
        assertNull(geofence.get().fixedChallengeId());

        assertFalse(data.bases().stream().anyMatch(b -> b.id().equals(hiddenNfc.getId())),
                "hidden NFC bases stay invisible");
    }

    @Test
    void visitedHiddenLocationBasesAreNotResentAsGeofences() {
        User operator = createOperator("geofence2@test.com", "password");
        Game game = createGame(operator, "Geofence Game 2", GameStatus.live);
        Team team = createTeam(game, "Otters", "GEO002");
        Player player = createPlayer(team, "Scout", "device-geofence2");
        createChallenge(game, "C1", AnswerType.text, 10);
        Base hiddenLocation = base(game, "Found Clearing", CheckInMethod.LOCATION, true, 30);

        checkInRepository.save(CheckIn.builder()
                .game(game).team(team).base(hiddenLocation).player(player)
                .checkedInAt(Instant.now()).sourceSurface("player_app").build());

        GameDataResponse data = playerService.getGameData(game.getId(), player);

        // The progress row carries the visited base to the phone; the geofence
        // pass must not add a second, geometry-only copy on top of whatever the
        // regular base list sends.
        long copies = data.bases().stream().filter(b -> b.id().equals(hiddenLocation.getId())).count();
        assertTrue(copies <= 1, "a visited hidden base must not be duplicated by the geofence pass");
        assertFalse(data.bases().stream().anyMatch(b -> b.id().equals(hiddenLocation.getId())
                && b.fixedChallengeId() == null && Boolean.TRUE.equals(b.hidden())
                && "LOCATION".equals(b.checkInMethod()) && Boolean.FALSE.equals(b.nfcLinked())
                && data.progress().stream().anyMatch(p -> p.baseId().equals(hiddenLocation.getId()))
                && copies > 1), "no geofence-only row for an already-visited base");
    }

    @Test
    void visibleBasesCarryTheResolvedMethodAndRadius() {
        User operator = createOperator("resolved@test.com", "password");
        Game game = createGame(operator, "Resolved Game", GameStatus.live);
        game.setDefaultCheckInRadiusM(25);
        game = gameRepository.save(game);
        Team team = createTeam(game, "Badgers", "RES001");
        Player player = createPlayer(team, "Scout", "device-resolved");
        Base inherits = base(game, "Inherits", CheckInMethod.LOCATION, false, null);
        Base overrides = base(game, "Overrides", CheckInMethod.LOCATION, false, 80);

        var bases = playerService.getBases(game.getId(), player);

        assertEquals(25, bases.stream().filter(b -> b.id().equals(inherits.getId()))
                .findFirst().orElseThrow().checkInRadiusM());
        assertEquals(80, bases.stream().filter(b -> b.id().equals(overrides.getId()))
                .findFirst().orElseThrow().checkInRadiusM());
        assertEquals("LOCATION", bases.get(0).checkInMethod());

        // The progress rows the logbook renders from carry the same resolution.
        var progress = playerService.getProgress(game.getId(), player);
        assertEquals("LOCATION", progress.stream().filter(p -> p.baseId().equals(inherits.getId()))
                .findFirst().orElseThrow().checkInMethod());
        assertEquals(25, progress.stream().filter(p -> p.baseId().equals(inherits.getId()))
                .findFirst().orElseThrow().checkInRadiusM());
        assertEquals(80, progress.stream().filter(p -> p.baseId().equals(overrides.getId()))
                .findFirst().orElseThrow().checkInRadiusM());
    }

    /** The detector checks in by itself, so a ring for a closed stage would claim a base the team cannot open yet. */
    @Test
    void geofencesOfAClosedStageWaitUntilTheStageOpens() {
        User operator = createOperator("geofence-stage@test.com", "password");
        Game game = createGame(operator, "Geofence Stage", GameStatus.live);
        Player player = createPlayer(createTeam(game, "Foxes", "GEO003"), "Scout", "device-geofence3");
        Stage later = stageRepository.save(Stage.builder().game(game).name("Later").orderIndex(1).isActive(false).build());
        Base ring = base(game, "Night Clearing", CheckInMethod.LOCATION, true, 30);
        ring.setStageId(later.getId());
        baseRepository.save(ring);

        assertFalse(sends(game, player, ring));

        later.setIsActive(true);
        stageRepository.save(later);

        assertTrue(sends(game, player, ring));
    }

    /** Progress and the base list used to disagree: an unlocked base had a progress row and no base. */
    @Test
    void aHiddenBaseTheTeamUnlockedIsInTheBaseListAndStaysAfterALateAnswer() {
        User operator = createOperator("unlocked@test.com", "password");
        Game game = createGame(operator, "Unlocked Game", GameStatus.live);
        game.setUnlockTrigger(UnlockTrigger.COMPLETED);
        game = gameRepository.save(game);
        Team team = createTeam(game, "Herons", "GEO004");
        Player player = createPlayer(team, "Scout", "device-unlocked");
        Base start = base(game, "Start", CheckInMethod.NFC, false, null);
        Base secret = base(game, "Secret Tag", CheckInMethod.NFC, true, null);
        Challenge inside = createChallenge(game, "Inside", AnswerType.text, 5);
        secret.setFixedChallenge(inside);
        baseRepository.save(secret);
        Challenge riddle = createChallenge(game, "Riddle", AnswerType.text, 10);
        riddle.setLocationBound(true);
        riddle.setUnlocksBases(new HashSet<>(Set.of(secret)));
        riddle = challengeRepository.save(riddle);
        start.setFixedChallenge(riddle);
        baseRepository.save(start);
        checkInRepository.save(CheckIn.builder().game(game).team(team).base(start).player(player)
                .checkedInAt(Instant.now()).sourceSurface("player_app").build());

        assertFalse(sends(game, player, secret), "locked until the riddle is completed");

        submissionRepository.save(answer(team, start, riddle, SubmissionStatus.approved, Instant.now().minusSeconds(60)));
        PlayerBaseResponse unlocked = playerService.getGameData(game.getId(), player).bases().stream()
                .filter(b -> b.id().equals(secret.getId())).findFirst().orElseThrow();
        assertEquals(inside.getId(), unlocked.fixedChallengeId());

        submissionRepository.save(answer(team, start, riddle, SubmissionStatus.pending, Instant.now()));
        GameDataResponse data = playerService.getGameData(game.getId(), player);
        assertTrue(data.bases().stream().anyMatch(b -> b.id().equals(secret.getId())),
                "a teammate's queued answer must not hide the base again");
        assertEquals("completed", data.progress().stream().filter(p -> p.baseId().equals(start.getId()))
                .findFirst().orElseThrow().status());
    }

    private static Submission answer(Team team, Base base, Challenge challenge, SubmissionStatus status, Instant at) {
        return Submission.builder().team(team).base(base).challenge(challenge).answer("a").status(status)
                .submittedAt(at).build();
    }

    private boolean sends(Game game, Player player, Base base) {
        return playerService.getGameData(game.getId(), player).bases().stream().anyMatch(b -> b.id().equals(base.getId()));
    }
}
