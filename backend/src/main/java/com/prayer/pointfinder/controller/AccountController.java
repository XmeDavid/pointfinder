package com.prayer.pointfinder.controller;

import com.prayer.pointfinder.dto.request.AccountJoinRequest;
import com.prayer.pointfinder.dto.request.AccountRecoverRequest;
import com.prayer.pointfinder.dto.request.ConnectOlderAccountRequest;
import com.prayer.pointfinder.dto.response.AccountMeResponse;
import com.prayer.pointfinder.dto.response.AuthResponse;
import com.prayer.pointfinder.dto.response.MessageResponse;
import com.prayer.pointfinder.dto.response.PlayerAuthResponse;
import com.prayer.pointfinder.exception.RateLimitExceededException;
import com.prayer.pointfinder.entity.UserRole;
import com.prayer.pointfinder.oidc.OidcAccounts;
import com.prayer.pointfinder.security.JwtTokenProvider;
import com.prayer.pointfinder.security.RateLimitClientAddress;
import com.prayer.pointfinder.security.RefreshTokenCookies;
import com.prayer.pointfinder.security.SecurityUtils;
import com.prayer.pointfinder.service.AccountService;
import com.prayer.pointfinder.service.AuthService;
import com.prayer.pointfinder.service.PlayerAccountService;
import com.prayer.pointfinder.service.PlayerJoinRateLimiter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;
import java.util.function.BiPredicate;

/**
 * PF-01: what a signed-in phone can do with its account. Authenticated by the
 * user token; every call acts on the caller only. Any account role may play.
 */
@RestController
@RequestMapping("/api/account")
@RequiredArgsConstructor
@Slf4j
public class AccountController {

    private final AccountService accountService;
    private final PlayerAccountService playerAccountService;
    private final AuthService authService;
    private final PlayerJoinRateLimiter playerJoinRateLimiter;
    private final com.prayer.pointfinder.xp.XpService xpService;
    private final RefreshTokenCookies refreshTokenCookies;
    private final JwtTokenProvider tokenProvider;
    private final OidcAccounts oidcAccounts;

    @GetMapping("/me")
    public ResponseEntity<AccountMeResponse> me() {
        return ResponseEntity.ok(accountService.me(SecurityUtils.getCurrentUser()));
    }

    /** Join a game as this account: recovers an existing participation, otherwise joins and links. */
    /** PF-03: level, XP and placements. Private to the account. */
    @GetMapping("/profile")
    public ResponseEntity<com.prayer.pointfinder.dto.response.XpProfileResponse> profile() {
        return ResponseEntity.ok(xpService.profile(SecurityUtils.getCurrentUser().getId()));
    }

    @PostMapping("/join")
    public ResponseEntity<PlayerAuthResponse> join(@Valid @RequestBody AccountJoinRequest request, HttpServletRequest httpRequest) {
        limit(httpRequest, request.getDeviceId(), "accountJoin", playerJoinRateLimiter::tryJoin);
        return ResponseEntity.ok(playerAccountService.joinForAccount(
                SecurityUtils.getCurrentUser(), request.getJoinCode(), request.getDisplayName(), request.getDeviceId(), request.getResumeSecret()));
    }

    @PostMapping("/participations/{gameId}/recover")
    public ResponseEntity<PlayerAuthResponse> recover(@PathVariable UUID gameId, @Valid @RequestBody AccountRecoverRequest request, HttpServletRequest httpRequest) {
        limit(httpRequest, request.getDeviceId(), "accountRecover", playerJoinRateLimiter::tryJoin);
        return ResponseEntity.ok(playerAccountService.recoverForAccount(SecurityUtils.getCurrentUser(), gameId, request.getDeviceId(), request.getGuestToken()));
    }

    /**
     * OW-01: mints a separate operator session for an operator or admin account
     * signed in on the player app. Same response shape and cookie as
     * {@code POST /api/auth/login}; a participant gets 403
     * {@code ORGANIZER_ROLE_REQUIRED}. The account's own refresh token is untouched.
     */
    @PostMapping("/organizer-session")
    public ResponseEntity<AuthResponse> organizerSession(HttpServletRequest httpRequest) {
        AuthResponse response = authService.exchangeForOrganizerSession(SecurityUtils.getCurrentUser(), oidcSessionId(httpRequest));
        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE, refreshTokenCookies.build(response.refreshToken()).toString())
                .body(response);
    }

    /**
     * Connects an account from before the login service to the person who is signed in, once, on
     * proof of its password. Answers with a session of the older account.
     */
    @PostMapping("/link-legacy")
    public ResponseEntity<AuthResponse> connectOlderAccount(@Valid @RequestBody ConnectOlderAccountRequest request, HttpServletRequest httpRequest) {
        limit(httpRequest, SecurityUtils.getCurrentUser().getId().toString(), "linkLegacy", playerJoinRateLimiter::tryAcquire);
        AuthResponse response = oidcAccounts.connectOlderAccount(SecurityUtils.getCurrentUser(), oidcSessionId(httpRequest), request.email().trim(), request.password());
        ResponseEntity.BodyBuilder answer = ResponseEntity.ok();
        if (request.organizer() && !UserRole.participant.name().equals(response.user().role())) {
            answer.header(HttpHeaders.SET_COOKIE, refreshTokenCookies.build(response.refreshToken()).toString());
        }
        return answer.body(response);
    }

    /** The sign-in at the login service behind the caller's bearer token, or null. */
    private UUID oidcSessionId(HttpServletRequest request) {
        return tokenProvider.getOidcSessionId(request.getHeader(HttpHeaders.AUTHORIZATION).substring("Bearer ".length()));
    }

    @PostMapping("/resend-verification")
    public ResponseEntity<MessageResponse> resendVerification(
            @RequestHeader(value = "X-Forwarded-Host", required = false) String forwardedHost,
            HttpServletRequest httpRequest) {
        limit(httpRequest, SecurityUtils.getCurrentUser().getId().toString(), "resendVerification", playerJoinRateLimiter::tryAcquire);
        authService.resendVerification(SecurityUtils.getCurrentUser(), forwardedHost);
        return ResponseEntity.ok(new MessageResponse("If the address is not confirmed yet, a new link has been sent."));
    }

    @DeleteMapping
    public ResponseEntity<Void> delete() {
        accountService.deleteParticipant(SecurityUtils.getCurrentUser());
        return ResponseEntity.noContent().build();
    }

    private void limit(HttpServletRequest httpRequest, String key, String operation, BiPredicate<String, String> allowance) {
        String ip = RateLimitClientAddress.fromRequest(httpRequest);
        if (!allowance.test(ip, key)) {
            log.warn("[ACCOUNT] operation={} result=rateLimited", operation);
            throw new RateLimitExceededException("Too many attempts. Please try again shortly.");
        }
    }
}
