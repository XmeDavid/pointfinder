package com.prayer.pointfinder.oidc;

import com.prayer.pointfinder.exception.ErrorCode;
import com.prayer.pointfinder.exception.ForbiddenException;
import org.springframework.boot.context.properties.ConfigurationProperties;

import java.net.URI;

/**
 * Sign-in through the shared login service. Unset, PointFinder keeps its own passwords and nothing
 * here runs. Half set is a mistake that would lock everybody out, so the application refuses to start.
 *
 * @param legacyPasswordLoginEnabled keeps the password endpoints and password sessions working next
 *                                   to the login service, for installed apps that know nothing else
 */
@ConfigurationProperties(prefix = "app.oidc")
public record OidcProperties(String issuer, String clientId, String clientSecret, boolean legacyPasswordLoginEnabled) {

    public static final OidcProperties DISABLED = new OidcProperties(null, null, null, false);

    public OidcProperties {
        issuer = blankToNull(issuer);
        clientId = blankToNull(clientId);
        clientSecret = blankToNull(clientSecret);
        long set = java.util.stream.Stream.of(issuer, clientId, clientSecret).filter(java.util.Objects::nonNull).count();
        if (set != 0 && set != 3) {
            throw new IllegalStateException("Set all of OIDC_ISSUER, OIDC_CLIENT_ID and OIDC_CLIENT_SECRET, or none of them");
        }
        if (issuer != null) checkIssuer(issuer);
    }

    public boolean enabled() {
        return issuer != null;
    }

    /** Whether a PointFinder password still opens an account. */
    public boolean passwordLogin() {
        return !enabled() || legacyPasswordLoginEnabled;
    }

    public void requirePasswordLogin() {
        if (!passwordLogin()) {
            throw new ForbiddenException("Sign in through the login page", ErrorCode.PASSWORD_LOGIN_DISABLED);
        }
    }

    private static void checkIssuer(String issuer) {
        URI uri = URI.create(issuer);
        boolean local = "localhost".equals(uri.getHost()) || "127.0.0.1".equals(uri.getHost());
        boolean origin = uri.getHost() != null && uri.getRawUserInfo() == null && uri.getRawQuery() == null
                && uri.getRawFragment() == null && "".equals(uri.getRawPath());
        if (!origin || !("https".equals(uri.getScheme()) || (local && "http".equals(uri.getScheme())))) {
            throw new IllegalStateException("OIDC_ISSUER must be an https address without a path or a trailing slash");
        }
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    @Override
    public String toString() {
        return "OidcProperties[issuer=" + issuer + ", clientId=" + clientId + "]";
    }
}
