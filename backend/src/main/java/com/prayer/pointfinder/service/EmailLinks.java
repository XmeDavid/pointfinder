package com.prayer.pointfinder.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.util.UriComponentsBuilder;

import java.net.URI;
import java.util.Arrays;
import java.util.List;

@Component
class EmailLinks {
    private final URI defaultOrigin;
    private final List<URI> allowedOrigins;

    EmailLinks(@Value("${app.frontend-url}") String frontendUrl,
               @Value("${app.frontend-allowed-origins}") String allowedOrigins) {
        this.defaultOrigin = parseOrigin(frontendUrl);
        this.allowedOrigins = Arrays.stream(StringUtils.commaDelimitedListToStringArray(allowedOrigins))
                .map(EmailLinks::parseOrigin).toList();
    }

    String link(String requestHost, String route, Object... values) {
        String authority = requestHost == null ? "" : requestHost.trim();
        URI origin = allowedOrigins.stream().filter(candidate -> matchesAuthority(candidate, authority))
                .findFirst().orElse(defaultOrigin);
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
