package com.prayer.pointfinder.controller;

import com.prayer.pointfinder.security.SecurityUtils;
import com.prayer.pointfinder.service.GuestRecoveryService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

@RestController
@RequiredArgsConstructor
public class GuestRecoveryController {
    private final GuestRecoveryService recovery;

    public record Reason(@NotBlank @Size(max = 500) String reason) {}
    public record Enrollment(@NotBlank @Pattern(regexp = "[a-f0-9]{64}") String secret) {
        @Override public String toString() { return "Enrollment[redacted]"; }
    }
    public record EnrollmentResult(String joinCode) {}

    @PostMapping("/api/games/{gameId}/players/{playerId}/rejoin-code")
    public ResponseEntity<GuestRecoveryService.IssuedCode> issue(@PathVariable UUID gameId, @PathVariable UUID playerId, @Valid @RequestBody Reason body) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(recovery.issue(gameId, playerId, SecurityUtils.getCurrentUser(), body.reason()));
    }

    @PostMapping("/api/player/guest-resume")
    public EnrollmentResult enroll(@Valid @RequestBody Enrollment body) {
        return new EnrollmentResult(recovery.enroll(SecurityUtils.getCurrentPlayer().getId(), body.secret()));
    }
}
