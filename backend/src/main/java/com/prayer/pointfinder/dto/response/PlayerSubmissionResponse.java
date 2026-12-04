package com.prayer.pointfinder.dto.response;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public record PlayerSubmissionResponse(
        UUID id, UUID teamId, UUID challengeId, UUID baseId,
        String answer, String fileUrl, List<String> fileUrls, String status,
        Instant submittedAt, String feedback, String completionContent, List<String> selectedOptionIds
) {
    public static PlayerSubmissionResponse from(SubmissionResponse submission, String completionContent, String acknowledgedAnswer) {
        return new PlayerSubmissionResponse(submission.id(), submission.teamId(), submission.challengeId(),
                submission.baseId(), acknowledgedAnswer, submission.fileUrl(), submission.fileUrls(),
                submission.status(), submission.submittedAt(), submission.feedback(), completionContent,
                submission.selectedOptionIds());
    }
}
