package com.prayer.pointfinder.service;

import com.prayer.pointfinder.entity.*;
import org.mockito.ArgumentCaptor;
import org.springframework.context.ApplicationEventPublisher;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class OperatorPushNotificationServiceTest {

    @Mock private ApplicationEventPublisher events;
    @InjectMocks private OperatorPushNotificationService notifier;

    @Test
    void submissionRecordsPreferenceKindAndContentWithoutResolvingRecipients() {
        for (var status : List.of(SubmissionStatus.pending, SubmissionStatus.correct)) {
            var submission = buildSubmission(status);
            notifier.notifyOperatorsForSubmission(submission);
            var intent = ArgumentCaptor.forClass(PushNotice.Operator.class);
            verify(events).publishEvent(intent.capture());
            var notice = intent.getValue();
            assertEquals(status == SubmissionStatus.pending ? PushNotice.Kind.PENDING : PushNotice.Kind.SUBMISSION, notice.kind());
            assertEquals(submission.getTeam().getGame().getId(), notice.gameId());
            assertEquals(submission.getId().toString(), notice.data().get("submissionId"));
            assertEquals("Wolves submitted at Base A (Photo proof)", notice.body());
            clearInvocations(events);
        }
    }

    private Submission buildSubmission(SubmissionStatus status) {
        Game game = buildGame();
        Team team = buildTeam(game);
        Challenge challenge = Challenge.builder()
                .id(UUID.randomUUID())
                .game(game)
                .title("Photo proof")
                .description("desc")
                .content("content")
                .completionContent("done")
                .answerType(AnswerType.file)
                .autoValidate(false)
                .points(10)
                .locationBound(false)
                .build();
        Base base = buildBase(game);
        return Submission.builder()
                .id(UUID.randomUUID())
                .team(team)
                .challenge(challenge)
                .base(base)
                .answer("")
                .status(status)
                .submittedAt(Instant.now())
                .build();
    }

    private Game buildGame() {
        return Game.builder()
                .id(UUID.randomUUID())
                .name("Live Camporee")
                .description("desc")
                .status(GameStatus.live)
                .build();
    }

    private Team buildTeam(Game game) {
        return Team.builder()
                .id(UUID.randomUUID())
                .game(game)
                .name("Wolves")
                .joinCode("WOLF123")
                .color("#112233")
                .build();
    }

    private Base buildBase(Game game) {
        return Base.builder()
                .id(UUID.randomUUID())
                .game(game)
                .name("Base A")
                .description("desc")
                .lat(1.0)
                .lng(2.0)
                .nfcLinked(true)
                .hidden(false)
                .build();
    }
}
