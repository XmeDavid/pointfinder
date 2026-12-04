package com.prayer.pointfinder.integration;

import com.prayer.pointfinder.IntegrationTestBase;
import com.prayer.pointfinder.dto.request.*;
import com.prayer.pointfinder.dto.response.*;
import com.prayer.pointfinder.entity.*;
import org.junit.jupiter.api.Test;
import org.springframework.http.*;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Full golden-path integration test covering the complete submission lifecycle:
 * 1. Operator creates game infrastructure
 * 2. Player joins, checks in, submits answer
 * 3. Operator reviews, leaderboard updates
 *
 * Uses Testcontainers PostgreSQL via IntegrationTestBase.
 */
class SubmissionFlowIntegrationTest extends IntegrationTestBase {

    @Test
    void blankLegacyCompletionAcknowledgesAnOperatorRescueWithoutChangingItsRecord() {
        var owner = createOperator("arrival@example.com", "password123");
        var game = createGame(owner, "Arrival", GameStatus.live);
        var team = createTeam(game, "Blue", "WALK01");
        var player = createPlayer(team, "Scout", "phone");
        var base = createBase(game, "Start");
        var challenge = createChallenge(game, "Arrive", AnswerType.none, 4);
        base.setFixedChallenge(challenge);
        baseRepository.save(base);
        var operator = headersWithAuth(operatorAuthHeader(owner));
        var path = "/api/games/" + game.getId() + "/teams/" + team.getId();
        assertEquals(HttpStatus.CREATED, restTemplate.postForEntity(path + "/check-in/" + base.getId(),
                new HttpEntity<>(null, operator), CheckInResponse.class).getStatusCode());
        var rescue = new MarkCompletedRequest();
        rescue.setChallengeId(challenge.getId());
        rescue.setReason("Confirmed arrival");
        var resolved = restTemplate.postForEntity(path + "/bases/" + base.getId() + "/mark-completed",
                new HttpEntity<>(rescue, operator), SubmissionResponse.class).getBody();
        var request = new PlayerSubmissionRequest();
        request.setAnswer("");
        request.setBaseId(base.getId());
        request.setChallengeId(challenge.getId());
        request.setIdempotencyKey(UUID.randomUUID());
        var ack = restTemplate.postForEntity("/api/player/games/" + game.getId() + "/submissions",
                new HttpEntity<>(request, headersWithAuth(playerAuthHeader(player))), PlayerSubmissionResponse.class).getBody();
        assertEquals(resolved.id(), ack.id());
        assertEquals("", ack.answer());
        var rows = submissionRepository.findByTeamIdAndChallengeIdAndBaseId(team.getId(), challenge.getId(), base.getId());
        assertEquals(1, rows.size());
        assertEquals("[Operator marked complete]", rows.getFirst().getAnswer());
    }

    @Test
    void independentClientsCompleteAnExistingVisitOnlyOnce() throws Exception {
        var game = createGame(createOperator("legacy@flow.test", "password123"), "Legacy", GameStatus.live);
        var base = createBase(game, "Start");
        var challenge = createChallenge(game, "Arrive", AnswerType.none, 4);
        base.setFixedChallenge(challenge);
        baseRepository.save(base);
        var team = createTeam(game, "Blue", "LEGACY");
        var player = createPlayer(team, "Scout", "phone");
        checkInRepository.save(CheckIn.builder().game(game).team(team).base(base).player(player).checkedInAt(java.time.Instant.now()).build());
        var headers = headersWithAuth(playerAuthHeader(player));
        var start = new java.util.concurrent.CyclicBarrier(2);
        try (var pool = java.util.concurrent.Executors.newFixedThreadPool(2)) {
            var calls = java.util.stream.IntStream.range(0, 2).mapToObj(index -> pool.submit(() -> {
                var request = new PlayerSubmissionRequest();
                request.setAnswer("");
                request.setBaseId(base.getId());
                request.setChallengeId(challenge.getId());
                request.setIdempotencyKey(UUID.randomUUID());
                start.await(5, java.util.concurrent.TimeUnit.SECONDS);
                var result = restTemplate.postForEntity("/api/player/games/" + game.getId() + "/submissions",
                        new HttpEntity<>(request, headers), PlayerSubmissionResponse.class);
                assertEquals(HttpStatus.CREATED, result.getStatusCode());
                return result.getBody().id();
            })).toList();
            assertEquals(calls.getFirst().get(), calls.getLast().get());
        }
        assertEquals(1, submissionRepository.findByTeamIdAndChallengeIdAndBaseId(team.getId(), challenge.getId(), base.getId()).size());
    }

    @Test
    void checkInCompletesOncePerCycleIncludingLegacySubmissions() throws Exception {
        var owner = createOperator("cycle@flow.test", "password123");
        var game = createGame(owner, "Cycle", GameStatus.live);
        var base = createBase(game, "Start");
        var challenge = createChallenge(game, "Arrive", AnswerType.none, 4);
        base.setFixedChallenge(challenge);
        baseRepository.save(base);
        var team = createTeam(game, "Blue", "BLUE01");
        var headers = headersWithAuth(playerAuthHeader(createPlayer(team, "Scout", "phone")));
        var path = "/api/player/games/" + game.getId();
        UUID previous = null;
        for (int cycle = 0; cycle < 2; cycle++) {
            var visit = restTemplate.postForEntity(path + "/bases/" + base.getId() + "/check-in",
                    new HttpEntity<>(checkInRequestFor(base), headers), CheckInResponse.class);
            assertEquals(HttpStatus.OK, visit.getStatusCode());
            var active = submissionRepository.findByTeamIdAndChallengeIdAndBaseId(team.getId(), challenge.getId(), base.getId());
            assertEquals(1, active.size());
            assertEquals(SubmissionStatus.approved, active.getFirst().getStatus());
            var expected = active.getFirst().getId();
            assertNotEquals(previous, expected);
            previous = expected;
            try (var pool = java.util.concurrent.Executors.newFixedThreadPool(3)) {
                var calls = java.util.stream.IntStream.range(0, 3).mapToObj(index -> pool.submit(() -> {
                    var request = new PlayerSubmissionRequest();
                    request.setAnswer("");
                    request.setChallengeId(challenge.getId());
                    request.setBaseId(base.getId());
                    if (index != 0) request.setIdempotencyKey(UUID.randomUUID());
                    var result = restTemplate.postForEntity(path + "/submissions", new HttpEntity<>(request, headers), PlayerSubmissionResponse.class);
                    assertEquals(HttpStatus.CREATED, result.getStatusCode());
                    return result.getBody().id();
                })).toList();
                for (var call : calls) assertEquals(expected, call.get());
            }
            if (cycle == 0) {
                for (String status : List.of("setup", "live")) {
                    var change = new UpdateGameStatusRequest();
                    change.setStatus(status);
                    change.setResetProgress(status.equals("setup"));
                    assertEquals(HttpStatus.OK, restTemplate.exchange("/api/games/" + game.getId() + "/status", HttpMethod.PATCH,
                            new HttpEntity<>(change, headersWithAuth(operatorAuthHeader(owner))), GameResponse.class).getStatusCode());
                }
            }
        }
    }

    @Test
    void fullSubmissionFlowGoldenPath() {
        // ── Step 1: Operator setup ──────────────────────────────────
        User operator = createOperator("operator@flow.com", "password123");
        String opAuth = operatorAuthHeader(operator);

        // Create game
        HttpHeaders opHeaders = headersWithAuth(opAuth);
        CreateGameRequest createGame = new CreateGameRequest();
        createGame.setName("Flow Test Game");

        ResponseEntity<GameResponse> gameResp = restTemplate.exchange(
                "/api/games", HttpMethod.POST,
                new HttpEntity<>(createGame, opHeaders),
                GameResponse.class);

        assertEquals(HttpStatus.CREATED, gameResp.getStatusCode());
        assertNotNull(gameResp.getBody());
        UUID gameId = gameResp.getBody().id();
        assertEquals("setup", gameResp.getBody().status());

        // Create base
        Game game = gameRepository.findById(gameId).orElseThrow();
        Base base = createBase(game, "Base Alpha");

        // Create challenge
        Challenge challenge = createChallenge(game, "Find the answer", AnswerType.text, 100);

        // Create team
        Team team = createTeam(game, "Pathfinders", "FLOW01");

        // ── Step 2: Go live ─────────────────────────────────────────
        // We need at least 1 base (NFC linked), 1 challenge, 1 team
        // The auto-assignment happens during go-live
        UpdateGameStatusRequest goLive = new UpdateGameStatusRequest();
        goLive.setStatus("live");

        ResponseEntity<GameResponse> liveResp = restTemplate.exchange(
                "/api/games/" + gameId + "/status",
                HttpMethod.PATCH,
                new HttpEntity<>(goLive, opHeaders),
                GameResponse.class);

        assertEquals(HttpStatus.OK, liveResp.getStatusCode());
        assertEquals("live", liveResp.getBody().status());

        // ── Step 3: Player joins ────────────────────────────────────
        PlayerJoinRequest joinReq = new PlayerJoinRequest();
        joinReq.setJoinCode("FLOW01");
        joinReq.setDisplayName("Scout Alice");
        joinReq.setDeviceId("device-flow-1");

        ResponseEntity<PlayerAuthResponse> joinResp = restTemplate.postForEntity(
                "/api/auth/player/join", joinReq, PlayerAuthResponse.class);

        assertEquals(HttpStatus.OK, joinResp.getStatusCode());
        assertNotNull(joinResp.getBody());
        assertNotNull(joinResp.getBody().token());
        assertEquals("Pathfinders", joinResp.getBody().team().name());

        String playerAuth = "Bearer " + joinResp.getBody().token();
        HttpHeaders playerHeaders = headersWithAuth(playerAuth);
        UUID playerId = joinResp.getBody().player().id();

        // ── Step 4: Player checks in at base ────────────────────────
        ResponseEntity<CheckInResponse> checkInResp = restTemplate.exchange(
                "/api/player/games/" + gameId + "/bases/" + base.getId() + "/check-in",
                HttpMethod.POST,
                new HttpEntity<>(checkInRequestFor(base), playerHeaders),
                CheckInResponse.class);

        assertEquals(HttpStatus.OK, checkInResp.getStatusCode());
        assertNotNull(checkInResp.getBody());
        assertEquals(base.getId(), checkInResp.getBody().baseId());
        // P1 Phase 4 W4: CheckInResponse no longer carries baseName —
        // players see the challenge title (on ChallengeInfo below), not
        // the operator-oriented base name.
        // Challenge should be assigned
        assertNotNull(checkInResp.getBody().challenge());

        UUID assignedChallengeId = checkInResp.getBody().challenge().id();

        // ── Step 5: Player submits answer ───────────────────────────
        PlayerSubmissionRequest submitReq = new PlayerSubmissionRequest();
        submitReq.setBaseId(base.getId());
        submitReq.setChallengeId(assignedChallengeId);
        submitReq.setAnswer("42");

        ResponseEntity<SubmissionResponse> submitResp = restTemplate.exchange(
                "/api/player/games/" + gameId + "/submissions",
                HttpMethod.POST,
                new HttpEntity<>(submitReq, playerHeaders),
                SubmissionResponse.class);

        assertEquals(HttpStatus.CREATED, submitResp.getStatusCode());
        assertNotNull(submitResp.getBody());
        assertEquals("pending", submitResp.getBody().status());
        assertEquals("42", submitResp.getBody().answer());
        UUID submissionId = submitResp.getBody().id();

        // ── Step 6: Operator reviews and approves ───────────────────
        ReviewSubmissionRequest reviewReq = new ReviewSubmissionRequest();
        reviewReq.setStatus(ReviewStatus.approved);
        reviewReq.setPoints(100);

        ResponseEntity<SubmissionResponse> reviewResp = restTemplate.exchange(
                "/api/games/" + gameId + "/submissions/" + submissionId + "/review",
                HttpMethod.PATCH,
                new HttpEntity<>(reviewReq, opHeaders),
                SubmissionResponse.class);

        assertEquals(HttpStatus.OK, reviewResp.getStatusCode());
        assertNotNull(reviewResp.getBody());
        assertEquals("approved", reviewResp.getBody().status());
        assertEquals(100, reviewResp.getBody().points());
        assertEquals(operator.getId(), reviewResp.getBody().reviewedBy());

        // ── Step 7: Verify leaderboard reflects the points ──────────
        ResponseEntity<LeaderboardEntry[]> leaderboardResp = restTemplate.exchange(
                "/api/games/" + gameId + "/monitoring/leaderboard",
                HttpMethod.GET,
                new HttpEntity<>(opHeaders),
                LeaderboardEntry[].class);

        assertEquals(HttpStatus.OK, leaderboardResp.getStatusCode());
        assertNotNull(leaderboardResp.getBody());
        assertTrue(leaderboardResp.getBody().length > 0);

        LeaderboardEntry entry = leaderboardResp.getBody()[0];
        assertEquals(team.getId(), entry.teamId());
        assertEquals(100, entry.points());
        assertEquals(1, entry.completedChallenges());
    }
}
