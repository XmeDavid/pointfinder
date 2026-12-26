package com.prayer.pointfinder.entity;

import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;

class BaseStatusTest {

    @Test
    void computeReturnsNotVisitedWhenNoSubmissionOrCheckIn() {
        assertEquals(BaseStatus.not_visited, BaseStatus.compute(null, null));
    }

    @Test
    void computeReturnsCheckedInWhenOnlyCheckInPresent() {
        CheckIn checkIn = CheckIn.builder().build();
        assertEquals(BaseStatus.checked_in, BaseStatus.compute(null, checkIn));
    }

    @Test
    void computeReturnsSubmittedForPendingSubmission() {
        Submission sub = Submission.builder().status(SubmissionStatus.pending).build();
        assertEquals(BaseStatus.submitted, BaseStatus.compute(sub, null));
    }

    @Test
    void computeReturnsCompletedForApprovedSubmission() {
        Submission sub = Submission.builder().status(SubmissionStatus.approved).build();
        assertEquals(BaseStatus.completed, BaseStatus.compute(sub, null));
    }

    @Test
    void computeReturnsCompletedForCorrectSubmission() {
        Submission sub = Submission.builder().status(SubmissionStatus.correct).build();
        assertEquals(BaseStatus.completed, BaseStatus.compute(sub, null));
    }

    @Test
    void computeReturnsRejectedForRejectedSubmission() {
        Submission sub = Submission.builder().status(SubmissionStatus.rejected).build();
        assertEquals(BaseStatus.rejected, BaseStatus.compute(sub, null));
    }

    @Test
    void computePrioritizesSubmissionOverCheckIn() {
        CheckIn checkIn = CheckIn.builder().build();
        Submission sub = Submission.builder().status(SubmissionStatus.pending).build();
        assertEquals(BaseStatus.submitted, BaseStatus.compute(sub, checkIn));
    }

    @Test
    void fromSubmissionStatusCoversAllValues() {
        assertEquals(BaseStatus.submitted, BaseStatus.fromSubmissionStatus(SubmissionStatus.pending));
        assertEquals(BaseStatus.completed, BaseStatus.fromSubmissionStatus(SubmissionStatus.approved));
        assertEquals(BaseStatus.completed, BaseStatus.fromSubmissionStatus(SubmissionStatus.correct));
        assertEquals(BaseStatus.rejected, BaseStatus.fromSubmissionStatus(SubmissionStatus.rejected));
    }

    private static Submission answer(Challenge challenge, SubmissionStatus status, int minute) {
        return Submission.builder().challenge(challenge).status(status)
                .submittedAt(Instant.parse("2026-05-01T10:00:00Z").plusSeconds(minute * 60L)).build();
    }

    private static Challenge challenge() {
        return Challenge.builder().id(UUID.randomUUID()).build();
    }

    @Test
    void aLateAnswerDoesNotUndoACompletedChallenge() {
        Challenge riddle = challenge();
        Submission approved = answer(riddle, SubmissionStatus.approved, 1);
        Submission late = answer(riddle, SubmissionStatus.pending, 2);
        Submission lateRejected = answer(riddle, SubmissionStatus.rejected, 3);

        assertSame(approved, BaseStatus.decidingSubmission(List.of(lateRejected, approved, late)).orElseThrow());
    }

    @Test
    void theNewestAnswerDecidesWhileTheChallengeIsNotCompleted() {
        Challenge riddle = challenge();
        Submission rejected = answer(riddle, SubmissionStatus.rejected, 1);
        Submission retry = answer(riddle, SubmissionStatus.pending, 2);

        assertSame(retry, BaseStatus.decidingSubmission(List.of(retry, rejected)).orElseThrow());
        assertTrue(BaseStatus.decidingSubmission(List.of()).isEmpty());
    }

    @Test
    void aCompletionOfAnEarlierChallengeDoesNotCompleteTheOneAnsweredNow() {
        Submission old = answer(challenge(), SubmissionStatus.correct, 1);
        Submission current = answer(challenge(), SubmissionStatus.pending, 2);

        assertSame(current, BaseStatus.decidingSubmission(List.of(old, current)).orElseThrow());
    }
}
