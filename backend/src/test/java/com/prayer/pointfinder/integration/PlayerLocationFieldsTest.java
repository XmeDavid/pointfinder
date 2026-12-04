package com.prayer.pointfinder.integration;

import com.prayer.pointfinder.IntegrationTestBase;
import com.prayer.pointfinder.entity.Game;
import com.prayer.pointfinder.entity.GameStatus;
import com.prayer.pointfinder.entity.Player;
import com.prayer.pointfinder.entity.PlayerLocation;
import com.prayer.pointfinder.entity.Team;
import com.prayer.pointfinder.entity.User;
import com.prayer.pointfinder.exception.BadRequestException;
import com.prayer.pointfinder.repository.PlayerLocationRepository;
import com.prayer.pointfinder.service.BroadcastService;
import com.prayer.pointfinder.service.GameProgressResetService;
import com.prayer.pointfinder.service.PlayerLocationService;

import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

/**
 * The phone has always sent accuracy and capturedAt; the server used to throw
 * them away. Operators need accuracy to read the team-position map honestly,
 * and the claim snapshot needs capturedAt to report a fix's real age.
 */
class PlayerLocationFieldsTest extends IntegrationTestBase {

    @Autowired
    private PlayerLocationService playerLocationService;

    @Autowired
    private PlayerLocationRepository playerLocationRepository;

    @Autowired private GameProgressResetService reset;
    @Autowired private BroadcastService broadcast;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private TransactionTemplate transactions;

    @Test
    void writingALocationHoldsTheLifecycleLockUntilCommit() throws Exception {
        var player = livePlayer("lock");
        var game = player.getTeam().getGame().getId();
        var written = new CountDownLatch(1);
        var commit = new CountDownLatch(1);
        try (var worker = Executors.newVirtualThreadPerTaskExecutor()) {
            var write = worker.submit(() -> transactions.executeWithoutResult(transaction -> {
                playerLocationService.updateLocation(game, player, 1., 2.);
                written.countDown();
                try { Assertions.assertTrue(commit.await(10, TimeUnit.SECONDS)); }
                catch (InterruptedException ex) { throw new AssertionError(ex); }
            }));
            try {
                Assertions.assertTrue(written.await(10, TimeUnit.SECONDS));
                var refused = Assertions.assertThrows(org.springframework.dao.CannotAcquireLockException.class,
                        () -> jdbc.queryForObject("SELECT 1 FROM games WHERE id=? FOR UPDATE NOWAIT", Integer.class, game));
                assertEquals("55P03", ((java.sql.SQLException) refused.getMostSpecificCause()).getSQLState());
            } finally { commit.countDown(); }
            write.get(10, TimeUnit.SECONDS);
        }
        reset.resetProgress(game);
        assertEquals(0, playerLocationRepository.findByGameId(game).size());
    }

    @Test
    void aLocationAlreadyInFlightCannotWriteIntoTheNextRun() throws Exception {
        var player = livePlayer("cycle");
        var game = player.getTeam().getGame().getId();
        var loaded = new CountDownLatch(1);
        var relaunched = new CountDownLatch(1);
        try (var worker = Executors.newVirtualThreadPerTaskExecutor()) {
            var pending = worker.submit(() -> transactions.executeWithoutResult(transaction -> {
                var old = playerRepository.findById(player.getId()).orElseThrow();
                old.getTeam().getGame().getQuizRunId();
                loaded.countDown();
                try { Assertions.assertTrue(relaunched.await(10, TimeUnit.SECONDS)); }
                catch (InterruptedException ex) { throw new AssertionError(ex); }
                Assertions.assertThrows(BadRequestException.class,
                        () -> playerLocationService.updateLocation(game, old, 1., 2.));
                transaction.setRollbackOnly();
            }));
            try {
                Assertions.assertTrue(loaded.await(10, TimeUnit.SECONDS));
                transactions.executeWithoutResult(transaction -> {
                    jdbc.update("UPDATE games SET status='setup', quiz_run_id=gen_random_uuid() WHERE id=?", game);
                    reset.resetProgress(game);
                });
                jdbc.update("UPDATE games SET status='live' WHERE id=?", game);
            } finally { relaunched.countDown(); }
            pending.get(10, TimeUnit.SECONDS);
        }
        assertEquals(0, playerLocationRepository.findByGameId(game).size());
    }

    @Test
    void eraseThenRelaunchShowsOnlyNewPositions() {
        var player = livePlayer("erase");
        var game = player.getTeam().getGame().getId();
        jdbc.update("UPDATE games SET broadcast_enabled = true, broadcast_code = 'ERASE1' WHERE id = ?", game);
        playerLocationService.updateLocation(game, player, 1., 2.);
        jdbc.update("UPDATE games SET status = 'ended' WHERE id = ?", game);
        assertEquals(1, playerLocationRepository.findByGameId(game).size());
        reset.resetProgress(game);
        jdbc.update("UPDATE games SET status = 'live' WHERE id = ?", game);
        assertEquals(0, broadcast.getLocations("ERASE1").size());
        playerLocationService.updateLocation(game, player, 3., 4.);
        assertEquals(3., broadcast.getLocations("ERASE1").getFirst().lat());
    }

    private Player livePlayer(String key) {
        User operator = createOperator("locfield-" + key + "@test.com", "password");
        Game game = createGame(operator, "Loc Field " + key, GameStatus.live);
        Team team = createTeam(game, "Team " + key, ("L" + key + "00001").substring(0, 6));
        return createPlayer(team, "Scout", "device-" + key);
    }

    @Test
    void accuracyAndCapturedAtArePersisted() {
        Player player = livePlayer("a");
        Instant capturedAt = Instant.now().minus(20, ChronoUnit.SECONDS);

        playerLocationService.updateLocation(player.getTeam().getGame().getId(), player,
                41.1, -8.6, 9.5, capturedAt);

        PlayerLocation stored = playerLocationRepository.findById(player.getId()).orElseThrow();
        assertEquals(9.5, stored.getAccuracyM());
        assertEquals(capturedAt.toEpochMilli(), stored.getCapturedAt().toEpochMilli());
    }

    @Test
    void omittedFieldsStayNullAndDoNotBreakTheUpdate() {
        Player player = livePlayer("b");

        playerLocationService.updateLocation(player.getTeam().getGame().getId(), player, 41.1, -8.6, null, null);

        PlayerLocation stored = playerLocationRepository.findById(player.getId()).orElseThrow();
        assertNull(stored.getAccuracyM());
        assertNull(stored.getCapturedAt());
        assertEquals(41.1, stored.getLat());
    }

    @Test
    void nonFiniteAccuracyIsDiscardedRatherThanRejected() {
        Player player = livePlayer("c");

        playerLocationService.updateLocation(player.getTeam().getGame().getId(), player,
                41.1, -8.6, Double.NaN, Instant.now());

        PlayerLocation stored = playerLocationRepository.findById(player.getId()).orElseThrow();
        assertNull(stored.getAccuracyM());
    }
}
