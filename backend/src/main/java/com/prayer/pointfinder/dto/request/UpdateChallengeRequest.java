package com.prayer.pointfinder.dto.request;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.AccessLevel;
import lombok.Data;
import lombok.Setter;

import java.util.List;
import java.util.UUID;

@Data
public class UpdateChallengeRequest {
    @NotBlank
    private String title;

    private String description = "";

    private String content = "";

    private String completionContent = "";

    @NotBlank
    private String answerType;

    private Boolean autoValidate = false;

    private List<String> correctAnswer;

    @NotNull @Min(0) @Max(100000)
    private Integer points;

    private Boolean locationBound = false;

    private Boolean requirePresenceToSubmit = false;

    private UUID fixedBaseId;

    private List<UUID> unlocksBaseIds;

    /**
     * Operator-only free-text notes. Never exposed to players (see
     * {@code Challenge.operatorNotes} javadoc). Length is capped at 5000
     * characters to prevent arbitrarily large payloads; the underlying
     * column is an unbounded TEXT so the limit can be raised without a
     * schema migration. Null clears the notes; leaving the field out keeps them.
     */
    @Size(max = 5000)
    private String operatorNotes;

    @JsonIgnore
    @Setter(AccessLevel.NONE)
    private boolean operatorNotesSent;

    /**
     * Operator-only game-scoped tag IDs. Each UUID must belong to the same
     * game. Validated in the service layer (400 with code {@code tag.not_in_game}
     * if any ID refers to a tag from a different game). Max 20 tags per challenge.
     * Null or empty clears all tags. Leaving the field out keeps them, because the
     * iOS and Android apps do not know about tags.
     */
    @Size(max = 20, message = "A challenge can have at most 20 tags")
    private List<UUID> tagIds;

    @JsonIgnore
    @Setter(AccessLevel.NONE)
    private boolean tagIdsSent;

    /** OW-34: options of a choice challenge; required for single_choice and multiple_choice, ignored otherwise. */
    private List<ChoiceOptionRequest> choiceOptions;

    public void setOperatorNotes(String operatorNotes) {
        this.operatorNotes = operatorNotes;
        this.operatorNotesSent = true;
    }

    public void setTagIds(List<UUID> tagIds) {
        this.tagIds = tagIds;
        this.tagIdsSent = true;
    }
}
