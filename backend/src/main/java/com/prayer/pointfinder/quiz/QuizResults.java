package com.prayer.pointfinder.quiz;

import com.prayer.pointfinder.entity.Game;
import com.prayer.pointfinder.service.GameAccessService;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.*;
import static com.prayer.pointfinder.quiz.QuizTypes.*;

@Service @RequiredArgsConstructor
public class QuizResults {
    private final JdbcTemplate db;
    private final GameAccessService access;
    private final QuizCatalog catalog;
    private static final String STATUS = """
            select t.id team,coalesce(r.slot_version,1) slot,coalesce(r.used,0) used,coalesce(r.allowed,1) allowed,
                   g.quiz_run_id,r.rescued,award.id award,stats.received,stats.duplicates from teams t join games g on g.id=t.game_id
            left join base_quiz_runs r on r.team_id=t.id and r.quiz_id=? and r.run_id=?
            left join submissions award on award.team_id=t.id and award.quiz_run_id=r.run_id and award.base_id=? and not award.archived
            left join lateral(select max(a.received_at) received,count(*) filter(where not counted) duplicates from base_quiz_attempts a
                 where a.run_id=r.run_id and a.team_id=t.id and a.quiz_id=r.quiz_id) stats on true where t.game_id=?
            """;
    private Status map(ResultSet row, int index) throws SQLException {
        UUID award = row.getObject("award",UUID.class);
        int used = row.getInt("used"), remaining = row.getInt("allowed")-used;
        var received = row.getTimestamp("received");
        String state = row.getBoolean("rescued") ? "rescued" : award != null ? "passed" : remaining == 0 ? "failed" : used > 0 ? "retry_granted" : "not_received";
        return new Status(row.getObject("team",UUID.class),row.getObject("quiz_run_id",UUID.class),state,row.getLong("slot"),used,award==null ? remaining : 0,
                received==null ? null : received.toInstant(),row.getInt("duplicates"),award);
    }
    Status one(Game game, Definition quiz, UUID team) {
        return db.query(STATUS+" and t.id=?",this::map,quiz.quizId(),game.getQuizRunId(),quiz.baseId(),game.getId(),team)
                .stream().findFirst().orElseThrow(QuizCatalog::missing);
    }
    @Transactional(readOnly=true)
    public Page<Status> teams(UUID gameId, UUID base, UUID cursor, int limit) {
        Game game = access.getAccessibleGame(gameId);
        var quiz = catalog.current(gameId,base);
        int size = size(limit);
        var rows = db.query(STATUS+" and (cast(? as uuid) is null or t.id>?) order by t.id limit ?",this::map,
                quiz.quizId(),game.getQuizRunId(),base,gameId,cursor,cursor,size+1);
        return new Page<>(rows.stream().limit(size).toList(),rows.size()>size ? rows.get(size-1).teamId():null);
    }
    @Transactional(readOnly=true, isolation=Isolation.REPEATABLE_READ)
    public Detail detail(UUID gameId, UUID team, UUID base, UUID cursor, int limit) {
        Game game = access.getAccessibleGame(gameId);
        var quiz = catalog.current(gameId,base);
        var status = one(game,quiz,team);
        int size = size(limit);
        var rows = db.query("""
                select * from base_quiz_attempts where run_id=? and team_id=? and quiz_id=? and (cast(? as uuid) is null or id>?) order by id limit ?
                """,(row,index)->new Attempt(row.getObject("id",UUID.class),row.getObject("revision_id",UUID.class),row.getLong("slot"),
                row.getTimestamp("received_at").toInstant(),row.getString("actor_name"),row.getInt("earned"),row.getInt("maximum"),
                row.getBoolean("passed"),row.getBoolean("effective_pass"),row.getBoolean("counted"),row.getBoolean("receipt_duplicate"),
                catalog.list(row.getString("answers"),Graded.class)),game.getQuizRunId(),team,quiz.quizId(),cursor,cursor,size+1);
        var actions = db.query("select * from base_quiz_actions where run_id=? and team_id=? and quiz_id=? order by created_at desc,id desc limit 100",
                (row,index)->new Audit(row.getObject("id",UUID.class),row.getString("kind"),row.getObject("attempt_id",UUID.class),
                        row.getString("actor_name"),row.getString("reason"),row.getTimestamp("created_at").toInstant()),game.getQuizRunId(),team,quiz.quizId());
        return new Detail(rows.stream().limit(size).toList(),rows.size()>size ? rows.get(size-1).attemptId():null,quiz,actions,status.runId(),status.slotVersion());
    }
    private static int size(int limit) { QuizGrading.require(limit>=1 && limit<=100,"Limit must be 1–100"); return limit; }
}
