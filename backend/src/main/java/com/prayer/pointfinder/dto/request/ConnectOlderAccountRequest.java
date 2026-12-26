package com.prayer.pointfinder.dto.request;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/**
 * Proof of an older password account.
 *
 * @param organizer the caller is the organizer website, which keeps its session in the refresh
 *                  cookie; the player app and the native app keep theirs from the response body
 */
public record ConnectOlderAccountRequest(
        @NotBlank @Size(max = 255) String email,
        @NotBlank @Size(max = 128) String password,
        boolean organizer
) {
    @Override
    public String toString() {
        return "ConnectOlderAccountRequest[organizer=" + organizer + "]";
    }
}
