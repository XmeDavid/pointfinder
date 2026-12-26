package com.prayer.pointfinder.security;

import com.prayer.pointfinder.service.EmailLinks;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.util.Arrays;
import java.util.List;

/**
 * Refuses a changing request that only the refresh cookie speaks for when a page of another site
 * sent it. Sibling addresses count as other sites, although {@code SameSite} lets them through.
 * Apps send their token in the body and no {@code Origin}, and never get here.
 */
@Component
public class CookieOrigin {

    private final EmailLinks frontends;
    private final List<String> corsOrigins;

    public CookieOrigin(EmailLinks frontends, @Value("${app.cors.allowed-origins}") String corsOrigins) {
        this.frontends = frontends;
        this.corsOrigins = Arrays.stream(corsOrigins.split(",")).map(String::trim).toList();
    }

    public void check(HttpServletRequest request) {
        String origin = request.getHeader("Origin");
        if (origin == null) {
            // Every browser names the origin of a POST; without one, only an outright foreign hint is refused.
            if ("cross-site".equals(request.getHeader("Sec-Fetch-Site"))) throw refused();
            return;
        }
        if (frontends.isOwnOrigin(origin) || corsOrigins.contains(origin) || isSameHost(origin, request)) return;
        throw refused();
    }

    private static boolean isSameHost(String origin, HttpServletRequest request) {
        try {
            String authority = URI.create(origin).getRawAuthority();
            String forwarded = request.getHeader("X-Forwarded-Host");
            return authority != null && authority.equalsIgnoreCase(forwarded != null ? forwarded : request.getHeader("Host"));
        } catch (IllegalArgumentException ex) {
            return false;
        }
    }

    private static AccessDeniedException refused() {
        return new AccessDeniedException("Request came from another site");
    }
}
