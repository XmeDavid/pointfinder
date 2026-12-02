package com.prayer.pointfinder.integration;

import com.prayer.pointfinder.IntegrationTestBase;
import com.prayer.pointfinder.entity.AnswerType;
import com.prayer.pointfinder.entity.Base;
import com.prayer.pointfinder.entity.Challenge;
import com.prayer.pointfinder.entity.Game;
import com.prayer.pointfinder.entity.GameStatus;
import com.prayer.pointfinder.entity.Team;
import com.prayer.pointfinder.entity.User;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * V89 backfill of historical submission media into team upload receipts.
 * Re-runs the migration's submission statement against freshly inserted rows.
 */
class TeamUploadReceiptBackfillTest extends IntegrationTestBase {

    @Autowired
    private JdbcTemplate jdbcTemplate;

    private String submissionBackfill() throws Exception {
        String sql = new ClassPathResource("db/migration/V89__team_upload_receipts.sql")
                .getContentAsString(StandardCharsets.UTF_8);
        int start = sql.lastIndexOf("INSERT INTO team_upload_receipts");
        assertTrue(start > 0, "V89 must contain the submission backfill");
        return sql.substring(start).trim().replaceAll(";\\s*$", "");
    }

    private void submit(Team team, Challenge challenge, Base base, String fileUrl, String fileUrls) {
        jdbcTemplate.update("INSERT INTO submissions (team_id, challenge_id, base_id, file_url, file_urls) VALUES (?, ?, ?, ?, ?)",
                team.getId(), challenge.getId(), base.getId(), fileUrl, fileUrls);
    }

    private List<UUID> owners(Game game, String url) {
        return jdbcTemplate.queryForList("SELECT team_id FROM team_upload_receipts WHERE game_id = ? AND file_url = ?",
                UUID.class, game.getId(), url);
    }

    @Test
    void historicalSubmissionMediaBecomesTheSubmittingTeamsReceipt() throws Exception {
        User operator = createOperator("receipts-" + UUID.randomUUID() + "@test.com", "Password1");
        Game game = createGame(operator, "Receipts", GameStatus.live);
        Game otherGame = createGame(operator, "Elsewhere", GameStatus.live);
        Base base = createBase(game, "Gate");
        Challenge challenge = createChallenge(game, "Photo", AnswerType.file, 10);
        Team owls = createTeam(game, "Owls", "OW" + UUID.randomUUID().toString().substring(0, 6).toUpperCase());
        Team hawks = createTeam(game, "Hawks", "HK" + UUID.randomUUID().toString().substring(0, 6).toUpperCase());

        String single = "/api/games/" + game.getId() + "/files/" + UUID.randomUUID() + ".jpg";
        String inArray = "/api/games/" + game.getId() + "/files/" + UUID.randomUUID() + ".jpg";
        String legacy = "/uploads/" + game.getId() + "/" + UUID.randomUUID() + ".jpg";
        String shared = "/api/games/" + game.getId() + "/files/" + UUID.randomUUID() + ".jpg";
        String foreign = "/api/games/" + otherGame.getId() + "/files/" + UUID.randomUUID() + ".jpg";

        submit(owls, challenge, base, single, null);
        submit(owls, challenge, base, null, "[\"" + inArray + "\",\"" + legacy + "\"]");
        submit(owls, challenge, base, shared, null);
        submit(hawks, challenge, base, shared, null);
        submit(hawks, challenge, base, foreign, null);
        submit(hawks, challenge, base, null, "not json");

        jdbcTemplate.update(submissionBackfill());
        jdbcTemplate.update(submissionBackfill()); // re-runnable

        assertEquals(List.of(owls.getId()), owners(game, single));
        assertEquals(List.of(owls.getId()), owners(game, inArray));
        assertEquals(List.of(owls.getId()), owners(game, legacy));
        assertEquals(List.of(), owners(game, shared), "a file two teams reference has no single owner");
        assertEquals(List.of(), owners(game, foreign));
        assertEquals(List.of(), owners(otherGame, foreign), "references outside the submission's game are ignored");
    }
}
