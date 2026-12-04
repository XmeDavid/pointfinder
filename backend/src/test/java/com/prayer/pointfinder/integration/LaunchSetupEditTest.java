package com.prayer.pointfinder.integration;

import com.prayer.pointfinder.IntegrationTestBase;
import com.prayer.pointfinder.dto.response.GameReadinessResponse;
import com.prayer.pointfinder.entity.*;
import com.prayer.pointfinder.exception.ConflictException;
import com.prayer.pointfinder.service.AssignmentService;
import com.prayer.pointfinder.service.GameService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.context.TestPropertySource;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.*;

import static org.awaitility.Awaitility.await;
import static org.junit.jupiter.api.Assertions.*;

@TestPropertySource(properties = "app.quota.enforcement-enabled=true")
class LaunchSetupEditTest extends IntegrationTestBase {
    @Autowired GameService games;
    @Autowired AssignmentService assignments;
    @Autowired PlatformTransactionManager transactions;
    @Autowired JdbcTemplate database;

    private User operator() {
        return createOperator(UUID.randomUUID() + "@example.invalid", "Password123");
    }

    private void authenticate(User operator) {
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(operator, null, List.of()));
    }

    @Test void assignmentDeletionStartedDuringLaunchCannotRemoveTheValidatedRow() throws Exception {
        var owner = operator();
        var game = createGame(owner, "Launch", GameStatus.setup);
        var base = createBase(game, "Oak");
        var team = createTeam(game, "Owls", UUID.randomUUID().toString().substring(0, 8));
        var clue = createChallenge(game, "Clue", AnswerType.text, 1);
        var row = assignmentRepository.save(Assignment.builder().game(game).base(base).team(team).challenge(clue).build());
        var transaction = new TransactionTemplate(transactions);
        var editConnection = new CompletableFuture<Integer>();
        var launched = new CountDownLatch(1);
        try (var pool = Executors.newSingleThreadExecutor()) {
            var edit = pool.submit(() -> {
                assertTrue(launched.await(8, TimeUnit.SECONDS));
                authenticate(owner);
                try {
                    transaction.executeWithoutResult(status -> {
                        editConnection.complete(database.queryForObject("select pg_backend_pid()", Integer.class));
                        assignments.deleteAssignment(game.getId(), row.getId());
                    });
                } finally {
                    SecurityContextHolder.clearContext();
                }
                return null;
            });
            authenticate(owner);
            transaction.executeWithoutResult(status -> {
                games.updateStatus(game.getId(), "live", false);
                int launchConnection = database.queryForObject("select pg_backend_pid()", Integer.class);
                launched.countDown();
                await().atMost(Duration.ofSeconds(5)).until(() -> edit.isDone() || editConnection.isDone() && Boolean.TRUE.equals(
                        database.queryForObject("select ? = any(pg_blocking_pids(?))", Boolean.class, launchConnection, editConnection.join())));
            });
            var failure = assertThrows(ExecutionException.class, () -> edit.get(5, TimeUnit.SECONDS));
            assertInstanceOf(ConflictException.class, failure.getCause());
            assertEquals(GameStatus.live, gameRepository.findById(game.getId()).orElseThrow().getStatus());
            assertTrue(assignmentRepository.existsById(row.getId()));
        } finally {
            SecurityContextHolder.clearContext();
        }
    }

    @Test void patchKeepsLocationQuotaCodeWhenTeamsAndChallengesAreAlsoMissing() {
        var owner = operator();
        var game = createGame(owner, "Priority", GameStatus.setup);
        var base = createBase(game, "Location");
        base.setCheckInMethod(CheckInMethod.LOCATION);
        baseRepository.save(base);
        var response = restTemplate.exchange("/api/games/" + game.getId() + "/status", HttpMethod.PATCH,
                new HttpEntity<>(Map.of("status", "live"), headersWithAuth(operatorAuthHeader(owner))), Map.class);
        assertEquals(HttpStatus.BAD_REQUEST, response.getStatusCode());
        assertEquals("QUOTA_LOCATION_CHECK_IN_NOT_ALLOWED", response.getBody().get("code"));
    }

    @Test void clearingAnUnavailablePinRepairsReadinessWithoutChangingTheForeignChallenge() {
        var owner = operator();
        var game = createGame(owner, "Repair", GameStatus.setup);
        var foreign = createGame(operator(), "Other", GameStatus.setup);
        var pin = createChallenge(foreign, "Private title", AnswerType.text, 1);
        pin.setLocationBound(true);
        challengeRepository.save(pin);
        var base = createBase(game, "Oak");
        base.setFixedChallenge(pin);
        baseRepository.save(base);
        createTeam(game, "Blue", UUID.randomUUID().toString().substring(0, 8));
        createChallenge(game, "Local", AnswerType.text, 1);
        var path = "/api/games/" + game.getId();
        var headers = headersWithAuth(operatorAuthHeader(owner));
        var blocked = restTemplate.exchange(path + "/readiness", HttpMethod.GET, new HttpEntity<>(headers), GameReadinessResponse.class);
        assertEquals(GameReadinessResponse.Code.invalidPin, blocked.getBody().issues().getFirst().code());
        assertEquals(base.getId(), blocked.getBody().issues().getFirst().entityId());
        var repair = restTemplate.exchange(path + "/bases/" + base.getId(), HttpMethod.PUT,
                new HttpEntity<>(Map.of("name", "Oak", "lat", 47, "lng", 8), headers), String.class);
        assertEquals(HttpStatus.OK, repair.getStatusCode());
        assertTrue(challengeRepository.findById(pin.getId()).orElseThrow().getLocationBound());
        var repaired = restTemplate.exchange(path + "/readiness", HttpMethod.GET, new HttpEntity<>(headers), GameReadinessResponse.class);
        assertTrue(repaired.getBody().issues().isEmpty());
    }
}
