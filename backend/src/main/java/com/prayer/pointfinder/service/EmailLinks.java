package com.prayer.pointfinder.service;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.util.UriComponentsBuilder;

import java.net.URI;
import java.util.Arrays;
import java.util.List;

@Component
public class EmailLinks {
    private final URI defaultOrigin;
    private final List<URI> allowedOrigins;

    EmailLinks(@Value("${app.frontend-url}") String frontendUrl,
               @Value("${app.frontend-allowed-origins}") String allowedOrigins) {
        this.defaultOrigin = parseOrigin(frontendUrl);
        this.allowedOrigins = Arrays.stream(StringUtils.commaDelimitedListToStringArray(allowedOrigins))
                .map(EmailLinks::parseOrigin).toList();
    }

    /**
     * The website the request came through, never the raw header: an address PointFinder does not
     * own answers with the default origin.
     */
    public String origin(String requestHost) {
        String authority = requestHost == null ? "" : requestHost.trim();
        return allowedOrigins.stream().filter(candidate -> matchesAuthority(candidate, authority))
                .findFirst().orElse(defaultOrigin).toString();
    }

    /** Same, for the website this request was sent to, through the proxy or directly. */
    public String origin(HttpServletRequest request) {
        String forwarded = request.getHeader("X-Forwarded-Host");
        return origin(forwarded != null ? forwarded : request.getHeader("Host"));
    }

    /** Whether a browser {@code Origin} header names one of PointFinder's own websites. */
    public boolean isOwnOrigin(String origin) {
        return defaultOrigin.toString().equalsIgnoreCase(origin)
                || allowedOrigins.stream().anyMatch(own -> own.toString().equalsIgnoreCase(origin));
    }

    String link(String requestHost, String route, Object... values) {
        String origin = origin(requestHost);
        return UriComponentsBuilder.fromUriString(origin + route).encode().buildAndExpand(values).toUriString();
    }

    private static boolean matchesAuthority(URI origin, String authority) {
        int defaultPort = "https".equalsIgnoreCase(origin.getScheme()) ? 443 : 80;
        int port = origin.getPort() == -1 ? defaultPort : origin.getPort();
        return (port == defaultPort && origin.getHost().equalsIgnoreCase(authority))
                || (origin.getHost() + ":" + port).equalsIgnoreCase(authority);
    }

    private static URI parseOrigin(String value) {
        URI uri = URI.create(value.trim());
        if (!("https".equalsIgnoreCase(uri.getScheme()) || "http".equalsIgnoreCase(uri.getScheme()))
                || uri.getHost() == null || uri.getRawUserInfo() != null || uri.getRawQuery() != null
                || uri.getRawFragment() != null || !(uri.getRawPath().isEmpty() || uri.getRawPath().equals("/"))) {
            throw new IllegalArgumentException("Email frontend origins must be HTTP(S) origins without credentials, path, query or fragment");
        }
        return URI.create(uri.getScheme() + "://" + uri.getRawAuthority());
    }
}
