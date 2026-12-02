package com.prayer.pointfinder.dto.request;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

@Data
public class AccountRecoverRequest {
    @lombok.ToString.Exclude @Size(max = 4096)
    private String guestToken;
    @NotBlank
    @Size(max = 128, message = "Device ID must not exceed 128 characters")
    // "retired:" marks rows retired by account recovery; a client must not be able to mint one.
    @jakarta.validation.constraints.Pattern(regexp = "^(?!retired:).*", message = "Device ID uses a reserved prefix")
    private String deviceId;
}
