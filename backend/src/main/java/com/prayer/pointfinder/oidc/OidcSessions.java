package com.prayer.pointfinder.oidc;

import com.prayer.pointfinder.entity.RefreshToken;
import com.prayer.pointfinder.exception.ErrorCode;
import com.prayer.pointfinder.repository.RefreshTokenRepository;
import com.prayer.pointfinder.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.util.UriComponentsBuilder;

import java.time.Duration;
import java.time.Instant;
import java.util.UUID;

/**
 * Keeps PointFinder sessions in step with the login service: signing out or being blocked there
 * ends them here within minutes, and signing out here signs out there.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class OidcSessions {

    static final Duration CHECK_EVERY = Duration.ofMinutes(5);
    static final Duration RETRY_AFTER = Duration.ofMinutes(1);
    /** How long a session lasts without an answer from the login service. */
    static final Duration OUTAGE_GRACE = Duration.ofHours(24);

    private final OidcProperties properties;
    private final OidcClient client;
    private final OidcSessionRepository sessions;
    private final OidcAccounts accounts;
    private final RefreshTokenRepository refreshTokens;
    private final UserRepository users;
    private final TransactionTemplate transactions;

    /** The login service ended this sign-in, or the session never had one. Answered as a 401. */
    public static class SessionEndedException extends RuntimeException {
        SessionEndedException() {
            super("Session ended. Please sign in again.");
        }
    }

    /** Unconfirmed for too long to renew. The session stays, so it works again as soon as there is an answer. */
    public static class UnconfirmedException extends RuntimeException {
        UnconfirmedException() {
            super("The login service cannot be reached. Please try again shortly.");
        }

        public ErrorCode code() {
            return ErrorCode.LOGIN_SERVICE_UNAVAILABLE;
        }
    }

    /**
     * Called before a refresh token is used. Asks the login service when the last answer is older
     * than {@link #CHECK_EVERY}; the network call happens outside any transaction, so a slow login
     * service never holds a database connection.
     */
    public void confirm(String refreshToken) {
        if (!properties.enabled()) return;
        RefreshToken token = refreshTokens.findByToken(refreshToken).orElse(null);
        if (token == null) return; // The refresh itself answers this one.
        if (token.getOidcSessionId() == null) {
            if (properties.passwordLogin()) return;
            // A password session never hears about a block at the login service.
            refreshTokens.deleteById(token.getId());
            throw new SessionEndedException();
        }
        OidcSession session = sessions.findById(token.getOidcSessionId()).orElseThrow(SessionEndedException::new);
        Instant now = Instant.now();
        if (sessions.claimCheck(session.getId(), now, now.plus(RETRY_AFTER)) == 0) {
            // Not due yet, or another request is asking right now.
            requireRecent(session, now);
            return;
        }

        OidcClient.Identity identity;
        try {
            identity = client.refresh(session.getRefreshToken());
        } catch (OidcClient.UnavailableException ex) {
            log.warn("[OIDC] operation=check result=unavailable sessionId={} confirmedAt={}", session.getId(), session.getConfirmedAt());
            requireRecent(session, now);
            return;
        } catch (OidcClient.RejectedException ex) {
            end(session, ex.getMessage());
            throw new SessionEndedException();
        }
        if (!identity.subject().equals(session.getSubject())) {
            end(session, "another person");
            throw new SessionEndedException();
        }
        Instant answered = Instant.now();
        Integer kept = transactions.execute(status -> sessions.confirm(session.getId(), identity.refreshToken(),
                identity.idToken(), answered, answered.plus(CHECK_EVERY)));
        if (kept == null || kept == 0) throw new SessionEndedException();
        accounts.sync(session.getUserId(), identity);
    }

    /**
     * Ends the PointFinder session and every other one from the same sign-in.
     *
     * @return where the browser must go to sign out at the login service, or null for a password session
     */
    public String signOut(String refreshToken, String origin) {
        RefreshToken token = refreshTokens.findByToken(refreshToken).orElse(null);
        if (token == null || token.getOidcSessionId() == null) return null;
        OidcSession session = sessions.findById(token.getOidcSessionId()).orElse(null);
        if (session == null) return null;
        transactions.executeWithoutResult(status -> sessions.end(session.getId()));
        if (!properties.enabled()) return null;
        return UriComponentsBuilder.fromUriString(properties.issuer() + "/logout")
                .queryParam("client_id", "{client}")
                .queryParam("id_token_hint", "{hint}")
                .queryParam("post_logout_redirect_uri", "{back}")
                .encode().buildAndExpand(properties.clientId(), session.getIdToken(), origin + "/signed-out").toUriString();
    }

    public int purgeUnused() {
        Integer deleted = transactions.execute(status -> sessions.deleteUnused(Instant.now().minus(Duration.ofHours(1))));
        return deleted == null ? 0 : deleted;
    }

    private void end(OidcSession session, String reason) {
        UUID userId = session.getUserId();
        transactions.executeWithoutResult(status -> {
            sessions.end(session.getId());
            users.bumpTokenVersion(userId);
        });
        log.info("[OIDC] operation=check result=ended sessionId={} userId={} reason={}", session.getId(), userId, reason);
    }

    private static void requireRecent(OidcSession session, Instant now) {
        if (session.getConfirmedAt().plus(OUTAGE_GRACE).isBefore(now)) throw new UnconfirmedException();
    }
}
