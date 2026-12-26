package com.prayer.pointfinder.controller;

import com.prayer.pointfinder.dto.request.*;
import com.prayer.pointfinder.dto.response.LogoutResponse;
import com.prayer.pointfinder.dto.response.PasswordResetResponse;
import com.prayer.pointfinder.dto.response.AuthResponse;
import com.prayer.pointfinder.dto.response.InviteTokenResponse;
import com.prayer.pointfinder.dto.response.MessageResponse;
import com.prayer.pointfinder.dto.response.PlayerAuthResponse;
import com.prayer.pointfinder.exception.BadRequestException;
import com.prayer.pointfinder.exception.RateLimitExceededException;
import com.prayer.pointfinder.oidc.OidcProperties;
import com.prayer.pointfinder.oidc.OidcSessions;
import com.prayer.pointfinder.security.CookieOrigin;
import com.prayer.pointfinder.security.RateLimitClientAddress;
import com.prayer.pointfinder.security.RefreshTokenCookies;
import com.prayer.pointfinder.service.AuthService;
import com.prayer.pointfinder.service.EmailLinks;
import com.prayer.pointfinder.service.InviteService;
import com.prayer.pointfinder.service.PlayerJoinRateLimiter;
import com.prayer.pointfinder.service.PlayerAccountService;
import com.prayer.pointfinder.service.PlayerService;
import com.prayer.pointfinder.util.LogReference;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/auth")
@RequiredArgsConstructor
@Slf4j
public class AuthController {

    private final AuthService authService;
    private final InviteService inviteService;
    private final PlayerService playerService;
    private final PlayerJoinRateLimiter playerJoinRateLimiter;
    private final PlayerAccountService playerAccountService;
    private final RefreshTokenCookies refreshTokenCookies;
    private final OidcProperties oidc;
    private final OidcSessions oidcSessions;
    private final CookieOrigin cookieOrigin;
    private final EmailLinks frontends;

    @Value("${app.frontend-url:https://pointfinder.pt}")
    private String frontendUrl;

    private static final String REFRESH_TOKEN_COOKIE = RefreshTokenCookies.COOKIE_NAME;

    // ---- Refresh-token cookie helpers (audit 12.1) ----

    private String buildRefreshTokenCookie(String token) {
        return refreshTokenCookies.build(token).toString();
    }

    private String clearRefreshTokenCookie() {
        return refreshTokenCookies.clear().toString();
    }

    /**
     * Resolve the refresh token from either the request body (mobile clients)
     * or the HttpOnly cookie (web clients). Body takes precedence so mobile
     * apps that do not use cookies keep working. When only the cookie speaks
     * for the caller, the page that sent the request must be PointFinder's own.
     */
    private String resolveRefreshToken(RefreshTokenRequest request, String cookieToken, HttpServletRequest httpRequest) {
        if (request != null && request.getRefreshToken() != null && !request.getRefreshToken().isBlank()) {
            return request.getRefreshToken();
        }
        if (cookieToken != null && !cookieToken.isBlank()) {
            cookieOrigin.check(httpRequest);
            return cookieToken;
        }
        return null;
    }

    @PostMapping("/player/join")
    public ResponseEntity<PlayerAuthResponse> joinTeam(
            @Valid @RequestBody PlayerJoinRequest request,
            HttpServletRequest httpRequest) {
        String ip = RateLimitClientAddress.fromRequest(httpRequest);
        if (!playerJoinRateLimiter.tryJoin(ip, request.getDeviceId())) {
            log.warn("[AUTH] operation=playerJoin result=rateLimited ip={} deviceRef={}",
                    ip, LogReference.device(request.getDeviceId()));
            throw new RateLimitExceededException("Too many join attempts. Please try again shortly.");
        }
        return ResponseEntity.ok(playerService.joinTeam(request));
    }

    /**
     * PF-01: an account recovers its existing participation on this device. Same
     * shape and same abuse limits as join, so a stolen password cannot be used to
     * spray recovery attempts faster than a guest could spray join codes.
     */
    @PostMapping("/player/recover")
    public ResponseEntity<PlayerAuthResponse> recoverParticipation(
            @Valid @RequestBody PlayerRecoverRequest request,
            HttpServletRequest httpRequest) {
        oidc.requirePasswordLogin();
        String ip = RateLimitClientAddress.fromRequest(httpRequest);
        if (!playerJoinRateLimiter.tryAcquire(ip, request.getDeviceId())) {
            log.warn("[AUTH] operation=playerRecover result=rateLimited ip={} deviceRef={}", ip, LogReference.device(request.getDeviceId()));
            throw new RateLimitExceededException("Too many attempts. Please try again shortly.");
        }
        return ResponseEntity.ok(playerAccountService.recover(request));
    }

    /** PF-02: self-serve participant signup from the player app. The account starts unverified. */
    @PostMapping("/participant/register")
    public ResponseEntity<AuthResponse> registerParticipant(
            @Valid @RequestBody ParticipantRegisterRequest request,
            @RequestHeader(value = "X-Forwarded-Host", required = false) String forwardedHost,
            HttpServletRequest httpRequest) {
        oidc.requirePasswordLogin();
        String ip = RateLimitClientAddress.fromRequest(httpRequest);
        if (!playerJoinRateLimiter.tryAcquire(ip, request.getDeviceId())) {
            log.warn("[AUTH] operation=participantRegister result=rateLimited ip={} deviceRef={}", ip, LogReference.device(request.getDeviceId()));
            throw new RateLimitExceededException("Too many attempts. Please try again shortly.");
        }
        AuthResponse response = authService.registerParticipant(request.getEmail().trim(), request.getName(), request.getPassword(), forwardedHost);
        return ResponseEntity.ok(response);
    }

    @PostMapping("/login")
    public ResponseEntity<AuthResponse> login(@Valid @RequestBody LoginRequest request) {
        oidc.requirePasswordLogin();
        AuthResponse response = authService.login(request);
        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE, buildRefreshTokenCookie(response.refreshToken()))
                .body(response);
    }

    @GetMapping("/invite/{token}")
    public ResponseEntity<InviteTokenResponse> getInviteByToken(@PathVariable String token) {
        return ResponseEntity.ok(inviteService.getInviteByToken(token));
    }

    @PostMapping("/register/{token}")
    public ResponseEntity<AuthResponse> register(@PathVariable String token,
                                                  @Valid @RequestBody RegisterRequest request) {
        oidc.requirePasswordLogin();
        AuthResponse response = authService.register(token, request);
        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE, buildRefreshTokenCookie(response.refreshToken()))
                .body(response);
    }

    @PostMapping("/request-registration")
    public ResponseEntity<MessageResponse> requestRegistration(
            @Valid @RequestBody RequestRegistrationRequest request,
            @RequestHeader(value = "X-Forwarded-Host", required = false) String forwardedHost) {
        oidc.requirePasswordLogin();
        authService.requestRegistration(request.getEmail().trim(), forwardedHost);
        return ResponseEntity.ok(new MessageResponse("If eligible, a registration link has been sent."));
    }

    @PostMapping("/refresh")
    public ResponseEntity<AuthResponse> refresh(
            @RequestBody(required = false) RefreshTokenRequest request,
            @CookieValue(name = REFRESH_TOKEN_COOKIE, required = false) String cookieRefreshToken,
            HttpServletRequest httpRequest) {
        String refreshToken = resolveRefreshToken(request, cookieRefreshToken, httpRequest);
        if (refreshToken == null) {
            throw new BadRequestException("No refresh token provided");
        }
        oidcSessions.confirm(refreshToken);
        AuthResponse response = authService.refreshToken(refreshToken);
        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE, buildRefreshTokenCookie(response.refreshToken()))
                .body(response);
    }

    /**
     * A password session answers 204 as it always did. A session from the login service answers
     * 200 with the address that also signs out there; the browser has to go to it.
     */
    @PostMapping("/logout")
    public ResponseEntity<LogoutResponse> logout(
            @RequestBody(required = false) RefreshTokenRequest request,
            @CookieValue(name = REFRESH_TOKEN_COOKIE, required = false) String cookieRefreshToken,
            HttpServletRequest httpRequest) {
        String refreshToken = resolveRefreshToken(request, cookieRefreshToken, httpRequest);
        if (refreshToken != null) {
            String logoutUrl = oidcSessions.signOut(refreshToken, frontends.origin(httpRequest));
            authService.logout(refreshToken);
            if (logoutUrl != null) {
                return ResponseEntity.ok()
                        .header(HttpHeaders.SET_COOKIE, clearRefreshTokenCookie())
                        .cacheControl(org.springframework.http.CacheControl.noStore())
                        .body(new LogoutResponse(logoutUrl));
            }
        }
        return ResponseEntity.noContent()
                .header(HttpHeaders.SET_COOKIE, clearRefreshTokenCookie())
                .build();
    }

    @PostMapping("/forgot-password")
    public ResponseEntity<MessageResponse> forgotPassword(
            @Valid @RequestBody ForgotPasswordRequest request,
            @RequestHeader(value = "X-Forwarded-Host", required = false) String forwardedHost) {
        oidc.requirePasswordLogin();
        authService.requestPasswordReset(request.getEmail(), forwardedHost);
        return ResponseEntity.ok(new MessageResponse("If an account with that email exists, a reset link has been sent."));
    }

    @PostMapping("/reset-password")
    public ResponseEntity<PasswordResetResponse> resetPassword(@Valid @RequestBody ResetPasswordRequest request) {
        oidc.requirePasswordLogin();
        com.prayer.pointfinder.entity.UserRole role = authService.resetPassword(request.getToken(), request.getPassword());
        // The web page sends participants back to the app instead of the operator sign-in.
        return ResponseEntity.ok(new PasswordResetResponse("Password has been reset successfully.", role.name()));
    }

    @PostMapping("/change-password")
    public ResponseEntity<MessageResponse> changePassword(
            @Valid @RequestBody ChangePasswordRequest request,
            @CookieValue(name = REFRESH_TOKEN_COOKIE, required = false) String cookieRefreshToken) {
        oidc.requirePasswordLogin();
        // Resolve refresh token: body field takes precedence, then cookie
        if ((request.getRefreshToken() == null || request.getRefreshToken().isBlank())
                && cookieRefreshToken != null && !cookieRefreshToken.isBlank()) {
            request.setRefreshToken(cookieRefreshToken);
        }
        authService.changePassword(request);
        return ResponseEntity.ok(new MessageResponse("Password changed successfully."));
    }

    @GetMapping("/confirm-email")
    public ResponseEntity<Void> confirmEmailChange(@RequestParam String token) {
        com.prayer.pointfinder.entity.User user = authService.confirmEmailChange(token);
        // A participant has no operator profile to land on; the operator page would only refuse them.
        String target = user.getRole() == com.prayer.pointfinder.entity.UserRole.participant
                ? frontendUrl + "/email-confirmed"
                : frontendUrl + "/profile?tab=general&emailConfirmed=true";
        return ResponseEntity.status(302)
                .header("Location", target)
                .build();
    }
}
