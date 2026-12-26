package com.prayer.pointfinder.controller;

import com.prayer.pointfinder.dto.request.PlayerAccountLinkRequest;
import com.prayer.pointfinder.dto.response.PlayerAccountResponse;
import com.prayer.pointfinder.entity.Player;
import com.prayer.pointfinder.exception.RateLimitExceededException;
import com.prayer.pointfinder.security.RateLimitClientAddress;
import com.prayer.pointfinder.security.SecurityUtils;
import com.prayer.pointfinder.service.PlayerAccountService;
import com.prayer.pointfinder.service.PlayerJoinRateLimiter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * The account behind the calling participation. Authenticated by the player
 * token; account credentials travel in the body once, so the player session
 * never changes principal.
 */
@RestController
@RequestMapping("/api/player/account")
@RequiredArgsConstructor
@Slf4j
public class PlayerAccountController {

    private final PlayerAccountService playerAccountService;
    private final PlayerJoinRateLimiter playerJoinRateLimiter;
    private final com.prayer.pointfinder.oidc.OidcProperties oidc;

    @GetMapping
    public ResponseEntity<PlayerAccountResponse> account() {
        return ResponseEntity.ok(playerAccountService.account(SecurityUtils.getCurrentPlayer()));
    }

    @PostMapping("/link")
    public ResponseEntity<PlayerAccountResponse> link(
            @Valid @RequestBody PlayerAccountLinkRequest request,
            @RequestHeader(value = "X-Forwarded-Host", required = false) String forwardedHost,
            HttpServletRequest httpRequest) {
        Player player = SecurityUtils.getCurrentPlayer();
        boolean signedIn = request.getAccountAccessToken() != null && !request.getAccountAccessToken().isBlank();
        if (!signedIn) oidc.requirePasswordLogin();
        // A player token must not be able to spray signups or password guesses. A signed-in account
        // guesses nothing, and a whole event may save its progress from one address, as when joining.
        String ip = RateLimitClientAddress.fromRequest(httpRequest);
        String key = player.getId().toString();
        if (!(signedIn ? playerJoinRateLimiter.tryJoin(ip, key) : playerJoinRateLimiter.tryAcquire(ip, key))) {
            log.warn("[ACCOUNT] operation=link result=rateLimited ip={} playerId={}", ip, player.getId());
            throw new RateLimitExceededException("Too many attempts. Please try again shortly.");
        }
        // Only the proxy-set host is trusted for the verification link; see AuthController.
        return ResponseEntity.ok(playerAccountService.link(player, request, forwardedHost));
    }

    /** The row becomes a guest again; the phone keeps playing. */
    @org.springframework.web.bind.annotation.DeleteMapping("/link")
    public ResponseEntity<PlayerAccountResponse> unlink(@Valid @RequestBody(required = false) UnlinkProof proof) {
        return ResponseEntity.ok(playerAccountService.unlink(SecurityUtils.getCurrentPlayer(), proof == null ? null : proof.accountAccessToken()));
    }

    public record UnlinkProof(@jakarta.validation.constraints.Size(max = 4096) String accountAccessToken) {
        @Override public String toString() { return "UnlinkProof[redacted]"; }
    }
}
