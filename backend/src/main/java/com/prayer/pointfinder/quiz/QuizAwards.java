package com.prayer.pointfinder.quiz;

import com.prayer.pointfinder.entity.*;
import com.prayer.pointfinder.repository.SubmissionRepository;
import com.prayer.pointfinder.websocket.GameEventBroadcaster;
import com.prayer.pointfinder.xp.XpService;
import com.prayer.pointfinder.service.MonitoringService;
import jakarta.persistence.EntityManager;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import java.util.UUID;

@Service @RequiredArgsConstructor
class QuizAwards {
    private final JdbcTemplate db;
    private final SubmissionRepository submissions;
    private final EntityManager entities;
    private final XpService xp;
    private final GameEventBroadcaster events;
    private final MonitoringService monitoring;

    Submission reconcile(Game game, Team team, QuizTypes.Definition quiz, Player player, User operator,
                         String reason, UUID decision, boolean rescued, boolean countedPass) {
        var base = entities.getReference(Base.class,quiz.baseId());
        var challenge = entities.getReference(Challenge.class,quiz.challengeId());
        var award = db.query("select id from submissions where quiz_run_id=? and team_id=? and base_id=?",
                (row,index) -> row.getObject(1,UUID.class),game.getQuizRunId(),team.getId(),base.getId()).stream()
                .findFirst().map(id -> entities.find(Submission.class,id)).orElse(null);
        var effect = QuizGrading.effect(award != null && !award.isArchived(),rescued,countedPass);
        if (effect == QuizGrading.Effect.KEEP) return award == null || award.isArchived() ? null : award;
        boolean complete = effect == QuizGrading.Effect.AWARD;
        if (award == null) award = Submission.builder().quizRunId(game.getQuizRunId()).team(team).base(base).challenge(challenge)
                .answer("").submittedByPlayer(player).submittedByDisplayNameSnapshot(player == null ? null : player.getDisplayName())
                .submittedByDeviceIdSnapshot(player == null ? null : player.getDeviceId()).createdByOperator(operator)
                .createdByDisplayNameSnapshot(operator == null ? null : operator.getName())
                .sourceSurface(operator == null ? "player_app" : "operator_rescue").build();
        award.setStatus(complete ? (rescued ? SubmissionStatus.approved : SubmissionStatus.correct) : SubmissionStatus.rejected);
        award.setArchived(!complete);
        award.setPoints(complete ? challenge.getPoints() : 0);
        award.setReviewedBy(operator);
        award.setOperatorReason(reason);
        award = submissions.saveAndFlush(award);
        xp.reconcileBaseCompletion(team,base,complete,decision);
        if (complete) {
            var stages = db.query("""
                    update stages set is_active=true,quiz_opened_run=?,opened_at=now() where game_id=? and transition_type='trigger'
                    and trigger_base_id=? and not is_active returning id
                    """,(row,index)->row.getObject(1,UUID.class),game.getQuizRunId(),game.getId(),base.getId());
            for (UUID stage : stages) events.broadcastStageUnlock(game.getId(),stage);
            if (!stages.isEmpty()) events.broadcastGameConfig(game.getId(),"stages","activated");
        } else if (db.update("""
                update stages set is_active=false,quiz_opened_run=null,opened_at=null where game_id=? and quiz_opened_run=? and trigger_base_id=?
                and transition_type='trigger' and not exists(select 1 from submissions where base_id=? and not archived and status in ('correct','approved'))
                """,game.getId(),game.getQuizRunId(),base.getId(),base.getId()) > 0) events.broadcastGameConfig(game.getId(),"stages","updated");
        events.broadcastSubmissionStatus(game.getId(),award);
        events.broadcastLeaderboardUpdate(game.getId(),monitoring.computeLeaderboardForXp(game.getId()));
        return complete ? award : null;
    }
}
