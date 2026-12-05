package com.prayer.pointfinder.service;

import com.prayer.pointfinder.entity.*;
import org.springframework.context.ApplicationEventPublisher;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;

@Service
@RequiredArgsConstructor
public class OperatorPushNotificationService {

    private final ApplicationEventPublisher events;

    @Transactional(readOnly = true)
    public void notifyOperatorsForSubmission(Submission submission) {
        UUID gameId = submission.getTeam().getGame().getId();
        SubmissionStatus status = submission.getStatus();

        String title = submission.getTeam().getGame().getName();
        String body = submission.getTeam().getName()
                + " submitted at " + submission.getBase().getName()
                + " (" + submission.getChallenge().getTitle() + ")";

        Map<String, String> customData = new HashMap<>();
        customData.put("gameId", gameId.toString());
        customData.put("eventType", "operator_submission");
        customData.put("submissionId", submission.getId().toString());
        customData.put("submissionStatus", status.name());
        customData.put("teamId", submission.getTeam().getId().toString());
        customData.put("baseId", submission.getBase().getId().toString());

        events.publishEvent(new PushNotice.Operator(gameId, status == SubmissionStatus.pending
                ? PushNotice.Kind.PENDING : PushNotice.Kind.SUBMISSION, title, body, Map.copyOf(customData)));
    }

    @Transactional(readOnly = true)
    public void notifyOperatorsForCheckIn(Game game, Team team, Base base) {
        UUID gameId = game.getId();
        String title = game.getName();
        String body = team.getName() + " checked in at " + base.getName();

        Map<String, String> customData = new HashMap<>();
        customData.put("gameId", gameId.toString());
        customData.put("eventType", "operator_check_in");
        customData.put("teamId", team.getId().toString());
        customData.put("baseId", base.getId().toString());

        events.publishEvent(new PushNotice.Operator(gameId, PushNotice.Kind.CHECK_IN, title, body, Map.copyOf(customData)));
    }
}
