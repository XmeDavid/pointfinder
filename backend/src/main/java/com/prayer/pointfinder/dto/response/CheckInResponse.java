package com.prayer.pointfinder.dto.response;

import java.time.Instant;
import java.util.UUID;

/**
 * Player-facing check-in response DTO.
 *
 * <p>P1 Phase 4 W4: the player-facing naming contract is "players see
 * challenge titles, not base names". This DTO therefore omits
 * {@code baseName} entirely — the player already knows which base they
 * scanned (they walked up to it and held their phone to the tag), and
 * the relevant post-check-in label is the challenge title which lives
 * on the nested {@link ChallengeInfo}.
 *
 * <p>Wave F: {@code points} is also omitted from {@link ChallengeInfo}.
 * Scoring is operator-only in PointFinder (per CLAUDE.md "Players don't
 * see scores or leaderboards"); the check-in response is a player-facing
 * surface so the scoring field must be structurally absent.
 *
 * <p>Note this DTO is also returned by the operator-only manual
 * check-in rescue endpoint via {@code TeamService}. The operator UI
 * does not need {@code baseName} or {@code points} in this response
 * either, because operators trigger the rescue from a screen that
 * already knows the base + challenge metadata; the confirmation path
 * relies on the returned {@code baseId} plus local state.
 *
 * <p>Source spec: docs/product/contracts.md
 * — P1 Operator Workflow and Content Model.
 */
public record CheckInResponse(
        UUID checkInId,
        UUID baseId,
        Instant checkedInAt,
        ChallengeInfo challenge,
        /** {@code NFC}, {@code QR}, or {@code LOCATION} — how this visit was proved. */
        String method,
        /** {@code VERIFIED}, {@code CLAIMED}, or {@code OPERATOR}. */
        String verification
) {
    /** Pre-check-in-methods shape; assumes a verified NFC tap. */
    public CheckInResponse(UUID checkInId, UUID baseId, Instant checkedInAt, ChallengeInfo challenge) {
        this(checkInId, baseId, checkedInAt, challenge, "NFC", "VERIFIED");
    }

    public record ChallengeInfo(
            UUID id,
            String title,
            String description,
            String content,
            String completionContent,
            String answerType,
            Boolean requirePresenceToSubmit,
            /** OW-34: the options to choose from, id and text only; null unless the challenge is a choice challenge. */
            java.util.List<PlayerChoiceOptionResponse> options,
            @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) com.prayer.pointfinder.quiz.QuizTypes.Ref quizRef
    ) {
        public ChallengeInfo(UUID id, String title, String description, String content, String completionContent, String answerType, Boolean requirePresenceToSubmit, java.util.List<PlayerChoiceOptionResponse> options) {
            this(id,title,description,content,completionContent,answerType,requirePresenceToSubmit,options,null);
        }
        public ChallengeInfo(UUID id, String title, String description, String content, String completionContent,
                String answerType, Boolean requirePresenceToSubmit) {
            this(id, title, description, content, completionContent, answerType, requirePresenceToSubmit, null, null);
        }
    }
}
