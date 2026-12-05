package com.prayer.pointfinder.quiz;

import com.prayer.pointfinder.entity.AnswerType;
import com.prayer.pointfinder.entity.ChoiceOption;
import com.prayer.pointfinder.dto.response.PlayerChoiceOptionResponse;
import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import jakarta.validation.constraints.*;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class QuizTypes {
    private QuizTypes() {}
    public record Ref(UUID quizId, UUID revisionId) {}
    public record Image(UUID resourceId, String alt) {}
    public record Question(UUID id, String promptHtml, Image image, AnswerType kind,
                           @JsonDeserialize(using=QuizMarkDeserializer.class) int weight, List<ChoiceOption> options) {}
    public record Config(@NotNull UUID challengeId, @JsonDeserialize(using=QuizMarkDeserializer.class) int minPassMarks, List<Question> questions) {}
    public record Portable(String hostBaseTempId, @JsonDeserialize(using=QuizMarkDeserializer.class) int minPassMarks, List<Question> questions) {}
    public record Definition(UUID quizId, UUID baseId, UUID challengeId, UUID revisionId, int minPassMarks, List<Question> questions) {}
    public record OperatorDefinition(@com.fasterxml.jackson.annotation.JsonUnwrapped Definition definition, boolean editsLocked) {}
    public record PlayerQuestion(UUID id, String promptHtml, Image image, AnswerType kind, List<PlayerChoiceOptionResponse> options) {}
    public record TeamState(long slotVersion, String state, int attemptsRemaining) {}
    public record PlayerView(UUID quizId, UUID baseId, UUID challengeId, UUID revisionId, UUID runId, List<PlayerQuestion> questions, TeamState team) {}
    public record Answer(UUID questionId, List<String> selectedOptionIds) {}
    public record Finalize(@NotNull UUID idempotencyKey, @NotNull UUID runId, @NotNull UUID revisionId,
                           @NotNull UUID challengeId, @Positive long expectedSlotVersion, List<Answer> answers) {}
    public record Graded(UUID questionId, List<String> selectedOptionIds, int earnedMarks) {}
    public record Grade(List<Graded> answers, int earnedMarks, int maxMarks, boolean passed) {}
    public record Receipt(UUID attemptId, UUID baseId, UUID revisionId, UUID runId, long slotVersionUsed,
                          String outcome, boolean duplicate, UUID completionSubmissionId) {}
    public record Action(@NotNull UUID requestKey, @NotNull UUID runId, @Positive long expectedSlotVersion,
                         @NotBlank @Size(max=500) String reason) {}
    public record ActionReceipt(UUID actionId, long slotVersion) {}
    public record Write<T>(T value, boolean replay) {}
    public record Status(UUID teamId, UUID runId, String state, long slotVersion, int attemptsUsed, int attemptsRemaining,
                         Instant lastReceivedAt, int duplicateCount, UUID completionSubmissionId) {}
    public record Attempt(UUID attemptId, UUID revisionId, long slotVersionUsed, Instant receivedAt, String actorName,
                          int earnedMarks, int maxMarks, boolean passed, boolean effectivePass, boolean counted,
                          boolean receivedAsDuplicate, List<Graded> questions) {}
    public record Audit(UUID actionId, String kind, UUID attemptId, String actorName, String reason, Instant createdAt) {}
    public record Page<T>(List<T> items, UUID nextCursor) {}
    public record Detail(List<Attempt> items, UUID nextCursor, Definition definition, List<Audit> actions, UUID runId, long slotVersion) {}
}
