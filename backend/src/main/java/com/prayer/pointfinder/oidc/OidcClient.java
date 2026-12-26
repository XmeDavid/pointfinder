package com.prayer.pointfinder.oidc;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.stream.Collectors;
import java.util.stream.StreamSupport;

/** Talks to the login service's token endpoint and reads what it answers. */
@Component
@RequiredArgsConstructor
@Slf4j
public class OidcClient {

    private static final Duration TIMEOUT = Duration.ofSeconds(5);
    /** How far the two clocks may disagree. */
    private static final Duration CLOCK_SKEW = Duration.ofMinutes(1);

    private final OidcProperties properties;
    private final ObjectMapper json;
    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(TIMEOUT)
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();

    /** What the login service says about one person, and the tokens to ask again with. */
    public record Identity(String issuer, String subject, String name, String email, boolean emailVerified,
                           String nonce, String idToken, String refreshToken) {
    }

    /** The login service answered that this sign-in is over (or this code is no good). */
    public static class RejectedException extends RuntimeException {
        RejectedException(String message) {
            super(message);
        }
    }

    /** No usable answer: unreachable, too slow, an error of its own, or an answer that makes no sense. */
    public static class UnavailableException extends RuntimeException {
        UnavailableException(String message, Throwable cause) {
            super(message, cause);
        }
    }

    public Identity redeem(String code, String redirectUri, String verifier, String nonce) {
        Map<String, String> form = new LinkedHashMap<>();
        form.put("grant_type", "authorization_code");
        form.put("code", code);
        form.put("redirect_uri", redirectUri);
        form.put("code_verifier", verifier);
        Identity identity = token(form);
        if (nonce == null || !nonce.equals(identity.nonce())) throw new RejectedException("nonce does not match");
        return identity;
    }

    public Identity refresh(String refreshToken) {
        Map<String, String> form = new LinkedHashMap<>();
        form.put("grant_type", "refresh_token");
        form.put("refresh_token", refreshToken);
        Identity identity = token(form);
        // The login service keeps its refresh tokens; one that rotates them sends the next one along.
        return identity.refreshToken() != null ? identity
                : new Identity(identity.issuer(), identity.subject(), identity.name(), identity.email(),
                        identity.emailVerified(), identity.nonce(), identity.idToken(), refreshToken);
    }

    private Identity token(Map<String, String> form) {
        HttpRequest request = HttpRequest.newBuilder(URI.create(properties.issuer() + "/token"))
                .timeout(TIMEOUT)
                .header("Authorization", "Basic " + Base64.getEncoder().encodeToString(
                        (encode(properties.clientId()) + ":" + encode(properties.clientSecret())).getBytes(StandardCharsets.UTF_8)))
                .header("Content-Type", "application/x-www-form-urlencoded")
                .header("Accept", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(form.entrySet().stream()
                        .map(field -> encode(field.getKey()) + "=" + encode(field.getValue()))
                        .collect(Collectors.joining("&"))))
                .build();
        HttpResponse<String> response;
        try {
            response = http.send(request, HttpResponse.BodyHandlers.ofString());
        } catch (IOException ex) {
            throw new UnavailableException("login service unreachable", ex);
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw new UnavailableException("interrupted while asking the login service", ex);
        }
        JsonNode body = parse(response.body());
        if (response.statusCode() != 200) {
            String error = body == null ? "" : body.path("error").asText();
            if (response.statusCode() == 400 && "invalid_grant".equals(error)) throw new RejectedException(error);
            // Everything else, a wrong client secret included, says nothing about the person.
            log.error("[OIDC] operation=token grant={} result=failed status={} error={}",
                    form.get("grant_type"), response.statusCode(), error.replaceAll("[^a-z_]", ""));
            throw new UnavailableException("login service answered " + response.statusCode(), null);
        }
        if (body == null) throw new UnavailableException("login service answered without JSON", null);
        return identity(body);
    }

    /**
     * The ID token comes straight from the login service over the connection opened above, so its
     * signature needs no check; who issued it, for whom and until when does.
     */
    private Identity identity(JsonNode body) {
        String idToken = body.path("id_token").asText("");
        String[] parts = idToken.split("\\.");
        JsonNode claims = null;
        if (parts.length == 3) {
            try {
                claims = parse(new String(Base64.getUrlDecoder().decode(parts[1]), StandardCharsets.UTF_8));
            } catch (IllegalArgumentException ex) {
                log.debug("[OIDC] ID token payload is not base64url");
            }
        }
        if (claims == null) throw new UnavailableException("login service answered without a readable ID token", null);
        if (!properties.issuer().equals(claims.path("iss").asText())) throw new RejectedException("wrong issuer");
        JsonNode audience = claims.path("aud");
        boolean mine = audience.isArray()
                ? StreamSupport.stream(audience.spliterator(), false).anyMatch(one -> properties.clientId().equals(one.asText()))
                : properties.clientId().equals(audience.asText());
        if (!mine) throw new RejectedException("wrong audience");
        if (!claims.path("exp").canConvertToLong()
                || Instant.ofEpochSecond(claims.path("exp").asLong()).plus(CLOCK_SKEW).isBefore(Instant.now())) {
            throw new RejectedException("ID token has expired");
        }
        String subject = claims.path("sub").asText("");
        if (subject.isBlank() || subject.length() > 255) throw new RejectedException("no usable subject");
        return new Identity(properties.issuer(), subject, text(claims, "name"), text(claims, "email"),
                claims.path("email_verified").asBoolean(false), text(claims, "nonce"), idToken, text(body, "refresh_token"));
    }

    private JsonNode parse(String text) {
        try {
            JsonNode node = json.readTree(text);
            return node != null && node.isObject() ? node : null;
        } catch (JsonProcessingException ex) {
            return null;
        }
    }

    private static String text(JsonNode node, String field) {
        JsonNode value = node.path(field);
        return value.isTextual() && !value.asText().isBlank() ? value.asText() : null;
    }

    private static String encode(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8);
    }
}
