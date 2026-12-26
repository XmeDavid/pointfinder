package com.prayer.pointfinder.oidc;

import com.prayer.pointfinder.dto.response.UserResponse;
import com.prayer.pointfinder.security.RateLimitClientAddress;
import com.prayer.pointfinder.security.RefreshTokenCookies;
import com.prayer.pointfinder.service.EmailLinks;
import com.prayer.pointfinder.service.ratelimit.RateLimitStore;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataAccessException;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Sign-in through the shared login service. Joining a game as a guest never comes through here:
 * {@code POST /api/auth/player/join} and player tokens are PointFinder's own.
 */
@RestController
@RequestMapping("/api/auth/oidc")
@RequiredArgsConstructor
public class OidcController {

    /** Plain name on http, where a browser refuses the prefix that makes the cookie host-only. */
    private static final String COOKIE = "pf_oidc";
    private static final String SECURE_COOKIE = "__Host-pf_oidc";

    /** A whole event may sign in from one venue address at once, so this only stops floods. */
    private static final int MAX_PER_ADDRESS = 600;
    private static final Duration WINDOW = Duration.ofMinutes(10);

    private final OidcProperties properties;
    private final OidcSignIn signIn;
    private final EmailLinks frontends;
    private final RefreshTokenCookies refreshTokenCookies;
    private final RateLimitStore rateLimits;

    public record Config(boolean enabled, boolean passwordLogin, String accountUrl) {
    }

    public record ExchangeRequest(@NotBlank @Size(max = 100) String handoff, @NotBlank @Size(max = 200) String verifier) {
    }

    public record ExchangeResponse(String accessToken, String refreshToken, UserResponse user, String next) {
    }

    /** What the sign-in pages need to know before they draw anything. */
    @GetMapping("/config")
    public ResponseEntity<Config> config() {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.maxAge(Duration.ofMinutes(5)))
                .body(new Config(properties.enabled(), properties.passwordLogin(), properties.enabled() ? properties.issuer() + "/" : null));
    }

    @GetMapping("/start")
    public ResponseEntity<Void> start(
            @RequestParam(required = false) String next,
            @RequestParam(required = false) String intent,
            @RequestParam(required = false) String inviteToken,
            @RequestParam(required = false) String locale,
            @RequestParam(required = false) String platform,
            @RequestParam(required = false) String challenge,
            @RequestParam(required = false) boolean anotherAccount,
            HttpServletRequest request) {
        // .pt, .ch and localhost each come back to themselves.
        String origin = frontends.origin(request);
        if (!properties.enabled()) return redirect(origin + "/login", null, null);
        if (flooded(request)) return redirect(origin + "/login?authError=1", null, null);
        OidcSignIn.Step step = signIn.start(origin, next, intent, inviteToken, locale, platform, challenge, anotherAccount);
        return redirect(step.location(), step.attempt() == null ? null : cookie(origin, step.attempt(), OidcSignIn.ATTEMPT_LIFETIME), null);
    }

    @GetMapping("/callback")
    public ResponseEntity<Void> callback(HttpServletRequest request) {
        // .pt, .ch and localhost each come back to themselves.
        String origin = frontends.origin(request);
        if (!properties.enabled()) return redirect(origin + "/login", null, null);
        if (flooded(request)) return redirect(origin + "/login?authError=1", null, null);
        OidcSignIn.Step step = signIn.finish(origin, attemptCookie(request, origin), single(request, "iss"), single(request, "state"), single(request, "code"));
        return redirect(step.location(), cookie(origin, "", Duration.ZERO),
                step.refreshToken() == null ? null : refreshTokenCookies.build(step.refreshToken()));
    }

    @PostMapping("/exchange")
    public ResponseEntity<ExchangeResponse> exchange(@Valid @RequestBody ExchangeRequest request) {
        OidcSignIn.Exchanged done = signIn.exchange(request.handoff(), request.verifier());
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(new ExchangeResponse(done.session().accessToken(), done.session().refreshToken(), done.session().user(), done.next()));
    }

    private static ResponseEntity<Void> redirect(String location, ResponseCookie attempt, ResponseCookie refresh) {
        ResponseEntity.BodyBuilder response = ResponseEntity.status(HttpStatus.FOUND)
                .header(HttpHeaders.LOCATION, location)
                .header("Referrer-Policy", "no-referrer")
                .cacheControl(CacheControl.noStore());
        if (attempt != null) response.header(HttpHeaders.SET_COOKIE, attempt.toString());
        if (refresh != null) response.header(HttpHeaders.SET_COOKIE, refresh.toString());
        return response.build();
    }

    private static ResponseCookie cookie(String origin, String value, Duration lifetime) {
        boolean secure = origin.startsWith("https://");
        // Lax, not Strict: the browser comes back from the login service, another site.
        return ResponseCookie.from(secure ? SECURE_COOKIE : COOKIE, value)
                .httpOnly(true).secure(secure).sameSite("Lax").path("/").maxAge(lifetime).build();
    }

    /** Read from the raw header: a cookie that arrives twice was planted by somebody, so it counts as missing. */
    private static String attemptCookie(HttpServletRequest request, String origin) {
        String prefix = (origin.startsWith("https://") ? SECURE_COOKIE : COOKIE) + "=";
        List<String> found = new ArrayList<>();
        for (String header : Collections.list(request.getHeaders(HttpHeaders.COOKIE))) {
            for (String pair : header.split(";")) {
                if (pair.strip().startsWith(prefix)) found.add(pair.strip().substring(prefix.length()));
            }
        }
        return found.size() == 1 ? found.get(0) : null;
    }

    private static String single(HttpServletRequest request, String name) {
        String[] values = request.getParameterValues(name);
        return values != null && values.length == 1 ? values[0] : null;
    }

    private boolean flooded(HttpServletRequest request) {
        try {
            return rateLimits.hit("oidc_ip", RateLimitClientAddress.fromRequest(request), WINDOW, Instant.now()).count() > MAX_PER_ADDRESS;
        } catch (DataAccessException ex) {
            return true;
        }
    }
}
