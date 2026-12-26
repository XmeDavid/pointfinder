package com.prayer.pointfinder.dto.request;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.AccessLevel;
import lombok.Data;
import lombok.Setter;

import java.util.List;
import java.util.UUID;

@Data
public class UpdateBaseRequest {
    @NotBlank
    private String name;

    private String description = "";

    @NotNull
    @DecimalMin(value = "-90.0", message = "Latitude must be between -90 and 90")
    @DecimalMax(value = "90.0", message = "Latitude must be between -90 and 90")
    private Double lat;

    @NotNull
    @DecimalMin(value = "-180.0", message = "Longitude must be between -180 and 180")
    @DecimalMax(value = "180.0", message = "Longitude must be between -180 and 180")
    private Double lng;

    private Boolean nfcLinked;

    private UUID fixedChallengeId;

    private Boolean hidden;

    /**
     * Operator-only game-scoped tag IDs. Each UUID must belong to the same
     * game. Validated in the service layer (400 with code {@code tag.not_in_game}
     * if any ID refers to a tag from a different game). Max 20 tags per base.
     * Null or empty clears all tags. Leaving the field out keeps them, because the
     * iOS and Android apps do not know about tags.
     */
    @Size(max = 20, message = "A base can have at most 20 tags")
    private List<UUID> tagIds;

    @JsonIgnore
    @Setter(AccessLevel.NONE)
    private boolean tagIdsSent;

    /** Stage assignment. Leaving the field out keeps the current value; an explicit null clears it. */
    private UUID stageId;

    @JsonIgnore
    @Setter(AccessLevel.NONE)
    private boolean stageIdSent;

    /** Null leaves the base's current method untouched. */
    private String checkInMethod;

    /** Null leaves the current radius override untouched. */
    @Min(value = 5, message = "Check-in radius must be at least 5 m")
    @Max(value = 200, message = "Check-in radius must be at most 200 m")
    private Integer checkInRadiusM;

    public void setTagIds(List<UUID> tagIds) {
        this.tagIds = tagIds;
        this.tagIdsSent = true;
    }

    public void setStageId(UUID stageId) {
        this.stageId = stageId;
        this.stageIdSent = true;
    }
}
