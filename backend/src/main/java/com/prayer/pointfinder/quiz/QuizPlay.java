package com.prayer.pointfinder.quiz;

import com.prayer.pointfinder.dto.request.MarkCompletedRequest;
import com.prayer.pointfinder.dto.response.PlayerChoiceOptionResponse;
import com.prayer.pointfinder.entity.*;
import com.prayer.pointfinder.exception.*;
import com.prayer.pointfinder.repository.*;
import com.prayer.pointfinder.security.SecurityUtils;
import com.prayer.pointfinder.service.*;
import com.prayer.pointfinder.websocket.GameEventBroadcaster;
import jakarta.persistence.EntityManager;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.nio.charset.StandardCharsets;
import java.util.*;
import static com.prayer.pointfinder.exception.ErrorCode.*;
import static com.prayer.pointfinder.quiz.QuizCatalog.*;
import static com.prayer.pointfinder.quiz.QuizTypes.*;

@Service @RequiredArgsConstructor
public class QuizPlay {
    private final QuizCatalog catalog;
    private final QuizResults results;
    private final QuizAwards awards;
    private final JdbcTemplate db;
    private final EntityManager entities;
    private final GameAccessService access;
    private final ObjectProvider<PlayerService> players;
    private final CheckInRepository visits;
    private final AssignmentRepository assignments;
    private final GameEventBroadcaster events;

    private Player player(UUID gameId) {
        Player player = entities.find(Player.class,SecurityUtils.getCurrentPlayer().getId());
        if (player == null || player.getTeam() == null || !gameId.equals(player.getTeam().getGame().getId())) throw missing();
        return player;
    }
    private void assigned(Definition quiz, UUID team) {
        var base = entities.find(Base.class,quiz.baseId());
        var challenge = AssignmentResolver.resolve(base,team,assignments.findByBaseId(base.getId()).stream().sorted(AssignmentResolver.RECENCY_COMPARATOR).toList());
        if (challenge == null || !quiz.challengeId().equals(challenge.getId())) throw missing();
    }
    @Transactional(readOnly=true)
    public PlayerView read(UUID gameId, UUID base) {
        Player player = player(gameId);
        var game = player.getTeam().getGame();
        if (game.getStatus()==GameStatus.setup || players.getObject().getProgress(gameId,player).stream().noneMatch(progress->base.equals(progress.baseId()))) throw missing();
        var quiz = catalog.current(gameId,base);
        assigned(quiz,player.getTeam().getId());
        var status = results.one(game,quiz,player.getTeam().getId());
        var state = switch(status.state()) { case "not_received","retry_granted" -> "available"; case "failed" -> "exhausted"; default -> status.state(); };
        var questions = quiz.questions().stream().map(question -> new PlayerQuestion(question.id(),question.promptHtml(),
                catalog.shared(gameId,question.image()) ? question.image() : null,question.kind(),question.options().stream()
                .map(option -> new PlayerChoiceOptionResponse(option.getId(),option.getText())).toList())).toList();
        return new PlayerView(quiz.quizId(),base,quiz.challengeId(),quiz.revisionId(),game.getQuizRunId(),questions,
                new TeamState(status.attemptsRemaining()>0 ? latestIssuedSlot(game,quiz,player.getTeam()) : status.slotVersion(),state,status.attemptsRemaining()));
    }
    private long latestIssuedSlot(Game game, Definition quiz, Team team) {
        return db.queryForObject("select coalesce(max(slot)+1,1) from base_quiz_actions where run_id=? and team_id=? and quiz_id=? and opens_slot",
                Long.class,game.getQuizRunId(),team.getId(),quiz.quizId());
    }
    private static void run(Game game, UUID expected) { if (!game.getQuizRunId().equals(expected)) throw conflict(QUIZ_RUN_STALE); }
    private static void live(Game game) { if (game.getStatus()!=GameStatus.live) throw conflict(QUIZ_CLOSED); }
    private void open(Game game, Team team, Definition quiz) {
        db.update("insert into base_quiz_runs(run_id,team_id,quiz_id) values(?,?,?) on conflict do nothing",game.getQuizRunId(),team.getId(),quiz.quizId());
    }
    @Transactional(timeout=15)
    public Write<Receipt> finish(UUID gameId, UUID base, Finalize request) {
        var game = catalog.lock(gameId);
        var player = player(gameId);
        var team = player.getTeam();
        var quiz = catalog.current(gameId,base);
        run(game,request.runId());
        var prior = db.queryForList("select * from base_quiz_attempts where team_id=? and request_key=?",team.getId(),request.idempotencyKey());
        if (!prior.isEmpty()) {
            var row = prior.get(0);
            if (!Objects.equals(row.get("player_id"),player.getId()) || !Objects.equals(row.get("run_id"),request.runId())
                    || !Objects.equals(row.get("quiz_id"),quiz.quizId()) || !Objects.equals(row.get("revision_id"),request.revisionId())
                    || !quiz.challengeId().equals(request.challengeId()) || (long)row.get("slot")!=request.expectedSlotVersion()) throw conflict(QUIZ_KEY_REUSED);
            Grade grade;
            try { grade = QuizGrading.grade(quiz,request.answers()); } catch (BadRequestException invalid) { throw conflict(QUIZ_KEY_REUSED); }
            if (!grade.answers().equals(catalog.list(row.get("answers").toString(),Graded.class))) throw conflict(QUIZ_KEY_REUSED);
            return new Write<>(new Receipt((UUID)row.get("id"),base,request.revisionId(),request.runId(),request.expectedSlotVersion(),
                    outcome((boolean)row.get("receipt_duplicate"),(boolean)row.get("passed")),(boolean)row.get("receipt_duplicate"),(UUID)row.get("receipt_award")),true);
        }
        assigned(quiz,team.getId());
        if (!quiz.revisionId().equals(request.revisionId()) || !quiz.challengeId().equals(request.challengeId())) throw conflict(QUIZ_REVISION_STALE);
        if (!visits.existsByTeamIdAndBaseId(team.getId(),base)) throw missing();
        var state = results.one(game,quiz,team.getId());
        long slot = request.expectedSlotVersion();
        long latest = latestIssuedSlot(game,quiz,team);
        if (slot!=latest && slot!=1 && !catalog.exists("select 1 from base_quiz_actions where run_id=? and team_id=? and quiz_id=? and slot=? and opens_slot",
                request.runId(),team.getId(),quiz.quizId(),slot-1)) throw conflict(QUIZ_SLOT_STALE);
        boolean duplicate = slot!=latest || state.attemptsRemaining()==0;
        if (!duplicate || game.getStatus()!=GameStatus.ended) live(game);
        var grade = QuizGrading.grade(quiz,request.answers());
        open(game,team,quiz);
        UUID id = UUID.randomUUID(), completion = null;
        if (!duplicate) {
            db.update("update base_quiz_runs set slot_version=slot_version+1,used=used+1 where run_id=? and team_id=? and quiz_id=?",request.runId(),team.getId(),quiz.quizId());
            if (grade.passed()) completion = awards.reconcile(game,team,quiz,player,null,null,id,false,true).getId();
        }
        db.update("""
                insert into base_quiz_attempts(id,run_id,team_id,quiz_id,revision_id,slot,request_key,answers,earned,maximum,passed,effective_pass,
                   counted,receipt_duplicate,receipt_award,player_id,actor_name,actor_device) values(?,?,?,?,?,?,?,?::jsonb,?,?,?,?,?,?,?,?,?,?)
                """,id,request.runId(),team.getId(),quiz.quizId(),quiz.revisionId(),slot,request.idempotencyKey(),catalog.json(grade.answers()),grade.earnedMarks(),
                grade.maxMarks(),grade.passed(),grade.passed(),!duplicate,duplicate,completion,player.getId(),player.getDisplayName(),player.getDeviceId());
        audit(game,team,quiz,player,null,duplicate?"duplicate attempt":"attempt",id,null);
        events.broadcastQuizState(gameId,team.getId(),base);
        return new Write<>(new Receipt(id,base,quiz.revisionId(),request.runId(),slot,outcome(duplicate,grade.passed()),duplicate,completion),false);
    }
    private static String outcome(boolean duplicate,boolean passed) { return duplicate ? "duplicate" : passed ? "passed" : "failed"; }

    private void audit(Game game,Team team,Definition quiz,Player player,User operator,String kind,UUID reference,String reason) {
        entities.persist(ActivityEvent.builder().game(game).team(team).base(entities.getReference(Base.class,quiz.baseId()))
                .challenge(entities.getReference(Challenge.class,quiz.challengeId())).actorPlayer(player).actorOperatorUser(operator)
                .actorDisplayNameSnapshot(player!=null ? player.getDisplayName() : operator.getName())
                .actorDeviceIdSnapshot(player==null ? null : player.getDeviceId()).sourceSurface(player==null?"operator_rescue":"player_app")
                .type(player==null ? ActivityEventType.operator_override : ActivityEventType.submission).message("Quiz update")
                .quizAuditDetail("Quiz " + kind + " " + reference).quizAuditReason(reason).timestamp(java.time.Instant.now()).build());
    }

    @Transactional(timeout=15)
    public Write<ActionReceipt> act(UUID gameId, UUID teamId, UUID base, String kind, UUID attempt, Action request) {
        var game = catalog.lock(gameId);
        access.ensureCurrentUserCanAccessGame(game);
        var quiz = catalog.current(gameId,base);
        return actLocked(game,quiz,teamId,kind,attempt,request);
    }
    private Write<ActionReceipt> actLocked(Game game, Definition quiz, UUID teamId, String kind, UUID attempt, Action request) {
        run(game,request.runId());
        var state = results.one(game,quiz,teamId);
        var operator = entities.find(User.class,SecurityUtils.getCurrentUser().getId());
        long slot = request.expectedSlotVersion();
        String reason = request.reason()==null ? "" : request.reason().trim();
        QuizGrading.require(!reason.isBlank() && reason.length()<=500,"A reason is required (1–500 characters)");
        var prior = db.queryForList("select * from base_quiz_actions where team_id=? and request_key=?",teamId,request.requestKey());
        if (!prior.isEmpty()) {
            var row = prior.get(0);
            if (!request.runId().equals(row.get("run_id")) || !quiz.quizId().equals(row.get("quiz_id")) || !kind.equals(row.get("kind"))
                    || !operator.getId().equals(row.get("actor_id")) || !reason.equals(row.get("reason")) || (long)row.get("slot")!=slot
                    || !Objects.equals(attempt,row.get("attempt_id"))) throw conflict(QUIZ_KEY_REUSED);
            return new Write<>(new ActionReceipt((UUID)row.get("id"),slot+1),true);
        }
        live(game);
        if (state.slotVersion()!=slot) throw conflict(QUIZ_SLOT_STALE);
        Team team = entities.find(Team.class,teamId);
        assigned(quiz,teamId);
        if (!visits.existsByTeamIdAndBaseId(teamId,quiz.baseId())) throw new BadRequestException("A check-in is required",ErrorCode.MARK_COMPLETED_REQUIRES_CHECKIN);
        open(game,team,quiz);
        UUID decision = UUID.randomUUID();
        boolean rescued = state.state().equals("rescued");
        switch (kind) {
            case "retry" -> {
                if (!state.state().equals("failed")) throw conflict(QUIZ_CLOSED);
                db.update("update base_quiz_runs set allowed=allowed+1 where run_id=? and team_id=? and quiz_id=?",request.runId(),teamId,quiz.quizId());
            }
            case "rescue" -> {
                if (state.completionSubmissionId()!=null) throw conflict(QUIZ_CLOSED);
                rescued = true;
                db.update("update base_quiz_runs set rescued=true where run_id=? and team_id=? and quiz_id=?",request.runId(),teamId,quiz.quizId());
            }
            case "pass","fail","swap" -> {
                var slots = db.queryForList("select slot from base_quiz_attempts where id=? and run_id=? and team_id=? and quiz_id=?",Long.class,attempt,request.runId(),teamId,quiz.quizId());
                if (slots.isEmpty()) throw missing();
                if (kind.equals("swap")) {
                    if (db.update("update base_quiz_attempts set counted=false where run_id=? and team_id=? and quiz_id=? and slot=? and counted and id<>?",
                            request.runId(),teamId,quiz.quizId(),slots.get(0),attempt)!=1) throw conflict(QUIZ_SLOT_STALE);
                    db.update("update base_quiz_attempts set counted=true where id=?",attempt);
                } else db.update("update base_quiz_attempts set effective_pass=? where id=?",kind.equals("pass"),attempt);
            }
            default -> throw new BadRequestException("Unknown quiz decision");
        }
        db.update("update base_quiz_runs set slot_version=slot_version+1 where run_id=? and team_id=? and quiz_id=?",request.runId(),teamId,quiz.quizId());
        boolean passed = catalog.exists("select 1 from base_quiz_attempts where run_id=? and team_id=? and quiz_id=? and counted and effective_pass",request.runId(),teamId,quiz.quizId());
        awards.reconcile(game,team,quiz,null,operator,reason,decision,rescued,passed);
        boolean opens = state.attemptsRemaining()==0 && results.one(game,quiz,teamId).attemptsRemaining()>0;
        db.update("""
                insert into base_quiz_actions(id,request_key,run_id,team_id,quiz_id,slot,opens_slot,kind,attempt_id,actor_id,actor_name,reason)
                values(?,?,?,?,?,?,?,?,?,?,?,?)
                """,decision,request.requestKey(),request.runId(),teamId,quiz.quizId(),slot,opens,kind,attempt,operator.getId(),
                operator.getName()==null ? operator.getEmail():operator.getName(),reason);
        audit(game,team,quiz,null,operator,kind,decision,reason);
        events.broadcastQuizState(game.getId(),teamId,quiz.baseId());
        return new Write<>(new ActionReceipt(decision,slot+1),false);
    }
    public Optional<Submission> rescueLocked(Game game, UUID teamId, UUID base, MarkCompletedRequest request) {
        var found = catalog.find(game.getId(),base);
        if (found.isEmpty()) {
            catalog.guardPair(game.getId(),base,request.getChallengeId(),false);
            return Optional.empty();
        }
        var quiz = found.get();
        QuizGrading.require(request.getQuizRunId()!=null && request.getExpectedQuizSlotVersion()!=null && request.getPointsOverride()==null
                && quiz.challengeId().equals(request.getChallengeId()),"Quiz rescue requires run, slot and host challenge, without a points override");
        UUID key = UUID.nameUUIDFromBytes(("quiz-rescue:"+request.getQuizRunId()+":"+teamId+":"+base+":"+request.getExpectedQuizSlotVersion()).getBytes(StandardCharsets.UTF_8));
        actLocked(game,quiz,teamId,"rescue",null,new Action(key,request.getQuizRunId(),request.getExpectedQuizSlotVersion(),request.getReason()));
        return Optional.of(entities.find(Submission.class,results.one(game,quiz,teamId).completionSubmissionId()));
    }
}
