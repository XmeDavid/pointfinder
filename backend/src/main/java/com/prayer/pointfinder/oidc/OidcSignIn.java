package com.prayer.pointfinder.oidc;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.prayer.pointfinder.dto.response.AuthResponse;
import com.prayer.pointfinder.entity.User;
import com.prayer.pointfinder.entity.UserRole;
import com.prayer.pointfinder.exception.BadRequestException;
import com.prayer.pointfinder.exception.ErrorCode;
import com.prayer.pointfinder.exception.ForbiddenException;
import com.prayer.pointfinder.repository.UserRepository;
import com.prayer.pointfinder.service.AuthService;
import com.prayer.pointfinder.service.InviteService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.util.UriComponentsBuilder;
import org.springframework.web.util.UriUtils;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * One trip to the login service and back.
 *
 * <p>The attempt (state, nonce, PKCE verifier and what it is for) lives in a cookie of the browser
 * that started it. The account it ends with goes to one of two places: an organizer in a browser
 * gets the refresh cookie at once; the player app and the native app get a one-time code, so a
 * token never appears in an address and the two session stores stay apart (OW-01).
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class OidcSignIn {

    /** Somebody new has to fetch a code from their mail first. */
    static final Duration ATTEMPT_LIFETIME = Duration.ofHours(1);
    /** Long enough to tap "Open the app" when the phone did not switch by itself. */
    static final Duration HANDOFF_LIFETIME = Duration.ofMinutes(5);

    private static final Set<String> INTENTS = Set.of("login", "account", "register_operator", "invite");
    private static final Set<String> LOCALES = Set.of("en", "pt", "de");
    private static final Pattern INVITE_TOKEN = Pattern.compile("[A-Za-z0-9_-]{1,64}");
    /** SHA-256 as base64url, the same shape PKCE uses. */
    private static final Pattern CHALLENGE = Pattern.compile("[A-Za-z0-9_-]{43}");
    private static final int MAX_NEXT = 500;
    private static final SecureRandom RANDOM = new SecureRandom();

    private final OidcProperties properties;
    private final OidcClient client;
    private final OidcAccounts accounts;
    private final OidcSessions sessions;
    private final AuthService auth;
    private final UserRepository users;
    private final JdbcTemplate jdbc;
    private final ObjectMapper json;

    /** What the browser remembers between leaving and coming back. */
    public record Attempt(String state, String nonce, String verifier, String origin, String intent, String invite,
                          String next, String challenge, boolean nativeApp, long expiresAt) {
    }

    /** Where to go, the attempt to remember, and the refresh token to set as a cookie. */
    public record Step(String location, String attempt, String refreshToken) {
    }

    /** What the page or app gets for its one-time code. */
    public record Exchanged(AuthResponse session, String next) {
    }

    public Step start(String origin, String next, String intent, String invite, String locale, String platform,
                      String challenge, boolean anotherAccount) {
        boolean nativeApp = "native".equals(platform);
        String purpose = intent != null && INTENTS.contains(intent) ? intent : "login";
        boolean validInvite = invite != null && INVITE_TOKEN.matcher(invite).matches();
        boolean validChallenge = challenge != null && CHALLENGE.matcher(challenge).matches();
        if ((purpose.equals("invite") && !validInvite) || (challenge != null && !validChallenge) || (nativeApp && !validChallenge)) {
            return new Step(failure(origin, purpose, nativeApp, null, "1"), null, null);
        }
        Attempt attempt = new Attempt(random(), random(), random(), origin, purpose, purpose.equals("invite") ? invite : null,
                safeNext(next), challenge, nativeApp, Instant.now().plus(ATTEMPT_LIFETIME).toEpochMilli());
        UriComponentsBuilder location = UriComponentsBuilder.fromUriString(properties.issuer() + "/authorize")
                .queryParam("response_type", "code")
                .queryParam("client_id", "{client}")
                .queryParam("redirect_uri", "{callback}")
                .queryParam("scope", "openid%20profile%20email")
                .queryParam("state", attempt.state())
                .queryParam("nonce", attempt.nonce())
                .queryParam("code_challenge", sha256(attempt.verifier()))
                .queryParam("code_challenge_method", "S256");
        if (locale != null && LOCALES.contains(locale)) location.queryParam("ui_locales", locale);
        if (anotherAccount) location.queryParam("prompt", "login");
        String address = location.build(false).toUriString()
                .replace("{client}", UriUtils.encode(properties.clientId(), StandardCharsets.UTF_8))
                .replace("{callback}", UriUtils.encode(callback(origin), StandardCharsets.UTF_8));
        return new Step(address, write(attempt), null);
    }

    /**
     * @param cookie the remembered attempt, null when it is missing or arrived twice
     * @param code   null unless the callback carried exactly one
     */
    public Step finish(String origin, String cookie, String issuer, String state, String code) {
        Attempt attempt = read(cookie);
        if (attempt == null) return failed(origin, null, "1", "no attempt cookie");
        // The issuer is checked first: an answer from anywhere else must not use up the attempt.
        if (!properties.issuer().equals(issuer) || !origin.equals(attempt.origin())) return failed(origin, attempt, "1", "wrong issuer or origin");
        if (state == null || !MessageDigest.isEqual(state.getBytes(StandardCharsets.UTF_8), attempt.state().getBytes(StandardCharsets.UTF_8))) {
            return failed(origin, attempt, "1", "wrong state");
        }
        if (Instant.now().toEpochMilli() > attempt.expiresAt()) return failed(origin, attempt, "1", "attempt too old");
        // Before the code goes anywhere: sending one twice counts as theft and would sign the person out.
        if (!useOnce(attempt.state())) return failed(origin, attempt, "1", "already used");
        if (code == null || code.isBlank()) return failed(origin, attempt, "1", "no code");

        OidcClient.Identity identity;
        try {
            identity = client.redeem(code, callback(origin), attempt.verifier(), attempt.nonce());
        } catch (OidcClient.RejectedException | OidcClient.UnavailableException ex) {
            return failed(origin, attempt, "1", ex.getMessage());
        }
        if (identity.refreshToken() == null) return failed(origin, attempt, "1", "no refresh token");

        try {
            OidcAccounts.SignedIn person = accounts.signIn(identity, attempt.intent().equals("register_operator"), attempt.invite());
            return land(origin, attempt, person);
        } catch (InviteService.InviteNotForYouException ex) {
            return failed(origin, attempt, "inviteAddress", "invitation for another address");
        } catch (ForbiddenException ex) {
            return failed(origin, attempt, ex.getErrorCode() == ErrorCode.ACCOUNT_BLOCKED ? "blocked" : "1", ex.getMessage());
        } catch (BadRequestException ex) {
            boolean full = ex.getErrorCode() == ErrorCode.QUOTA_OPERATORS_PER_GAME_EXCEEDED;
            return failed(origin, attempt, full ? "inviteFull" : "inviteUsed", ex.getMessage());
        } catch (RuntimeException ex) {
            log.error("[OIDC] operation=callback result=error", ex);
            return failed(origin, attempt, "1", "unexpected error");
        }
    }

    private Step land(String origin, Attempt attempt, OidcAccounts.SignedIn person) {
        String next = attempt.next();
        if (person.gameId() != null) next = "/game/" + person.gameId();
        if (person.olderAccount()) {
            // The address belongs to an account from before: offer to connect it, then go on. An
            // invitation is redeemed after that, by the account that ends up with the address.
            String after = attempt.invite() != null ? "/register/" + attempt.invite() : next;
            next = "/connect-account?next=" + UriUtils.encode(after, StandardCharsets.UTF_8);
        }
        boolean organizer = person.user().getRole() != UserRole.participant;
        if (organizer && !attempt.nativeApp() && !attempt.intent().equals("account")) {
            AuthResponse session = auth.openSession(person.user(), person.sessionId());
            return new Step(origin + "/auth/oidc-complete?next=" + UriUtils.encode(next, StandardCharsets.UTF_8), null, session.refreshToken());
        }
        if (attempt.challenge() == null) return failed(origin, attempt, "1", "nobody to hand the session to");
        String handoff = random();
        jdbc.update("INSERT INTO oidc_handoffs (code_hash, challenge, user_id, oidc_session_id, next_path, expires_at) VALUES (?, ?, ?, ?, ?, ?)",
                hash(handoff), attempt.challenge(), person.user().getId(), person.sessionId(), next, Timestamp.from(Instant.now().plus(HANDOFF_LIFETIME)));
        // In a browser the code sits behind the #, which never reaches a server or its log.
        return new Step(origin + (attempt.nativeApp() ? "/auth/native-callback?handoff=" : "/auth/oidc-complete#handoff=") + handoff, null, null);
    }

    /**
     * Turns the one-time code into a session. The verifier stayed with whoever started the
     * sign-in, so a code that was seen or planted on the way opens nothing.
     */
    public Exchanged exchange(String handoff, String verifier) {
        record Row(String challenge, UUID userId, UUID sessionId, String next, Instant expiresAt) {
        }
        List<Row> rows = jdbc.query("DELETE FROM oidc_handoffs WHERE code_hash = ? RETURNING challenge, user_id, oidc_session_id, next_path, expires_at",
                (rs, i) -> new Row(rs.getString(1), rs.getObject(2, UUID.class), rs.getObject(3, UUID.class), rs.getString(4), rs.getTimestamp(5).toInstant()),
                hash(handoff));
        Row row = rows.isEmpty() ? null : rows.get(0);
        if (row == null || row.expiresAt().isBefore(Instant.now()) || !row.challenge().equals(sha256(verifier))) {
            log.warn("[OIDC] operation=exchange result=refused reason={}", row == null ? "unknown" : "expired or wrong verifier");
            throw new BadRequestException("This sign-in can no longer be finished", ErrorCode.HANDOFF_INVALID);
        }
        User user = users.findById(row.userId())
                .orElseThrow(() -> new BadRequestException("This sign-in can no longer be finished", ErrorCode.HANDOFF_INVALID));
        return new Exchanged(auth.openSession(user, row.sessionId()), row.next());
    }

    public void purge() {
        Timestamp now = Timestamp.from(Instant.now());
        int states = jdbc.update("DELETE FROM oidc_used_states WHERE expires_at < ?", now);
        int handoffs = jdbc.update("DELETE FROM oidc_handoffs WHERE expires_at < ?", now);
        int unused = sessions.purgeUnused();
        if (states + handoffs + unused > 0) {
            log.info("Purged {} used sign-in states, {} expired handoffs and {} unused sign-ins", states, handoffs, unused);
        }
    }

    /** A page of this site, or the dashboard. Never another site, the API, or the sign-in pages themselves. */
    static String safeNext(String next) {
        String home = "/dashboard";
        if (next == null || next.length() > MAX_NEXT || !next.startsWith("/")) return home;
        if (next.chars().anyMatch(c -> c < 0x20 || c == 0x7f || c == '\\')) return home;
        URI uri;
        try {
            uri = URI.create("https://pointfinder.invalid").resolve(next).normalize();
        } catch (IllegalArgumentException ex) {
            return home;
        }
        if (!"pointfinder.invalid".equals(uri.getRawAuthority()) || uri.getRawPath() == null) return home;
        // Checked on the decoded path, so an escaped letter does not hide the address.
        String path = "/" + UriUtils.decode(uri.getRawPath(), StandardCharsets.UTF_8).replaceFirst("^/+", "");
        if (path.matches("/(\\.\\.|api|ws|ws-native|auth|login|signed-out)(/.*)?")) return home;
        return uri.getRawPath().startsWith("//") ? home
                : uri.getRawPath() + (uri.getRawQuery() == null ? "" : "?" + uri.getRawQuery()) + (uri.getRawFragment() == null ? "" : "#" + uri.getRawFragment());
    }

    private Step failed(String origin, Attempt attempt, String reason, String detail) {
        log.warn("[OIDC] operation=callback result=failed reason={} detail={}", reason, detail);
        return new Step(attempt == null ? failure(origin, "login", false, null, reason)
                : failure(origin, attempt.intent(), attempt.nativeApp(), attempt, reason), null, null);
    }

    /** A page with a button. It never starts the sign-in again by itself, so nothing can go round in circles. */
    private static String failure(String origin, String intent, boolean nativeApp, Attempt attempt, String reason) {
        if (nativeApp) return origin + "/auth/native-callback?error=" + reason;
        StringBuilder address = new StringBuilder(origin);
        if (attempt != null && attempt.invite() != null) address.append("/register/").append(attempt.invite());
        else address.append(intent.equals("account") ? "/join/account" : "/login");
        address.append("?authError=").append(reason);
        if (attempt != null && attempt.invite() == null) address.append("&next=").append(UriUtils.encode(attempt.next(), StandardCharsets.UTF_8));
        return address.toString();
    }

    /** True for the first caller on any instance; the primary key decides. */
    private boolean useOnce(String state) {
        return jdbc.update("INSERT INTO oidc_used_states (state_hash, expires_at) VALUES (?, ?) ON CONFLICT DO NOTHING",
                hash(state), Timestamp.from(Instant.now().plus(ATTEMPT_LIFETIME).plusSeconds(60))) == 1;
    }

    private static String callback(String origin) {
        return origin + "/api/auth/oidc/callback";
    }

    private String write(Attempt attempt) {
        try {
            return Base64.getUrlEncoder().withoutPadding().encodeToString(json.writeValueAsBytes(attempt));
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Could not write the sign-in attempt", ex);
        }
    }

    /** The cookie is only as trustworthy as the browser: everything taken from it is checked like a parameter. */
    private Attempt read(String cookie) {
        if (cookie == null || cookie.isBlank()) return null;
        try {
            Attempt read = json.readValue(Base64.getUrlDecoder().decode(cookie), Attempt.class);
            if (read.state() == null || read.state().length() < 20 || read.nonce() == null || read.verifier() == null
                    || read.origin() == null || read.intent() == null || !INTENTS.contains(read.intent())
                    || (read.invite() != null && !INVITE_TOKEN.matcher(read.invite()).matches())
                    || (read.challenge() != null && !CHALLENGE.matcher(read.challenge()).matches())
                    || (read.nativeApp() && read.challenge() == null)) return null;
            return new Attempt(read.state(), read.nonce(), read.verifier(), read.origin(), read.intent(), read.invite(),
                    safeNext(read.next()), read.challenge(), read.nativeApp(), read.expiresAt());
        } catch (java.io.IOException | IllegalArgumentException ex) {
            return null;
        }
    }

    private static String random() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private static String sha256(String value) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(digest(value));
    }

    private static String hash(String value) {
        return HexFormat.of().formatHex(digest(value));
    }

    private static byte[] digest(String value) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }
}
