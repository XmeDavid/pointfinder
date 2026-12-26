package com.prayer.pointfinder.entity;

import java.util.Collection;
import java.util.Comparator;
import java.util.Optional;

public enum BaseStatus {
    not_visited,
    checked_in,
    submitted,
    completed,
    rejected;

    private static final Comparator<Submission> BY_TIME =
            Comparator.comparing(Submission::getSubmittedAt, Comparator.nullsFirst(Comparator.naturalOrder()));

    /**
     * The one submission that speaks for a team at a base. The newest decides
     * which challenge is meant; for that challenge a completion outranks
     * whatever arrived after it, so a teammate's late or queued answer never
     * undoes a base the team already completed. Rejecting the completion itself
     * hands the decision back to the newest submission.
     */
    public static Optional<Submission> decidingSubmission(Collection<Submission> atBase) {
        Optional<Submission> newest = atBase.stream().max(BY_TIME);
        return newest.map(last -> atBase.stream()
                .filter(s -> s.getStatus().isCompletion() && sameChallenge(s, last))
                .max(BY_TIME)
                .orElse(last));
    }

    private static boolean sameChallenge(Submission a, Submission b) {
        if (a.getChallenge() == null || b.getChallenge() == null) return a.getChallenge() == b.getChallenge();
        return a.getChallenge().getId().equals(b.getChallenge().getId());
    }

    public static BaseStatus compute(Submission sub, CheckIn checkIn) {
        if (sub != null) {
            return fromSubmissionStatus(sub.getStatus());
        }
        return checkIn != null ? checked_in : not_visited;
    }

    public static BaseStatus fromSubmissionStatus(SubmissionStatus status) {
        return switch (status) {
            case approved, correct -> completed;
            case rejected -> rejected;
            case pending -> submitted;
        };
    }
}
