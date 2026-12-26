package com.prayer.pointfinder.oidc;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.prayer.pointfinder.IntegrationTestBase;
import com.prayer.pointfinder.entity.User;
import com.prayer.pointfinder.repository.RefreshTokenRepository;
import com.prayer.pointfinder.service.EmailService;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.web.util.UriComponentsBuilder;

import java.net.URI;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** A browser, a phone and a login service around the real application. */
abstract class OidcTestBase extends IntegrationTestBase {

    static final StubLoginService login = new StubLoginService();
    static final String VERIFIER = "a-verifier-that-stays-with-the-page-that-started";
    static final String CHALLENGE = sha256(VERIFIER);
    static final String PT = "https://pointfinder.pt";

    @DynamicPropertySource
    static void oidc(DynamicPropertyRegistry registry) {
        registry.add("app.oidc.issuer", login::issuer);
        registry.add("app.oidc.client-id", () -> StubLoginService.CLIENT);
        registry.add("app.oidc.client-secret", () -> StubLoginService.SECRET);
        registry.add("app.frontend-url", () -> PT);
        registry.add("app.cors.allowed-origins", () -> PT + ",https://pointfinder.ch");
        registry.add("app.frontend-allowed-origins", () -> PT + ",https://pointfinder.ch");
    }

    @LocalServerPort int port;
    @Autowired JdbcTemplate db;
    @Autowired RefreshTokenRepository refreshTokens;
    @Autowired ObjectMapper json;
    @MockitoBean EmailService emailService;

    private final HttpClient browser = HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NEVER).build();

    @BeforeEach
    void loginServiceIsUp() {
        login.mode = StubLoginService.Mode.ANSWER;
        login.delayMs = 0;
        login.requests.clear();
    }

    static StubLoginService.Person person(String email) {
        return new StubLoginService.Person("sub-" + UUID.randomUUID(), "Ana Silva", email);
    }

    static String address() {
        return "ana-" + UUID.randomUUID() + "@example.com";
    }

    // ── requests ──

    HttpResponse<String> get(String path, String host, String... headers) {
        HttpRequest.Builder request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path)).GET().header("X-Forwarded-Host", host);
        for (int i = 0; i < headers.length; i += 2) request.header(headers[i], headers[i + 1]);
        return send(request.build());
    }

    HttpResponse<String> post(String path, Object body, String... headers) {
        try {
            HttpRequest.Builder request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path))
                    .header("X-Forwarded-Host", "pointfinder.pt").header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(body == null ? "" : json.writeValueAsString(body)));
            for (int i = 0; i < headers.length; i += 2) request.header(headers[i], headers[i + 1]);
            return send(request.build());
        } catch (com.fasterxml.jackson.core.JsonProcessingException ex) {
            throw new IllegalStateException(ex);
        }
    }

    private HttpResponse<String> send(HttpRequest request) {
        try {
            return browser.send(request, HttpResponse.BodyHandlers.ofString());
        } catch (Exception ex) {
            throw new IllegalStateException(ex);
        }
    }

    JsonNode body(HttpResponse<String> response) {
        try {
            return json.readTree(response.body());
        } catch (Exception ex) {
            throw new IllegalStateException(response.body(), ex);
        }
    }

    // ── one trip to the login service ──

    /** A browser that left for the login service. */
    record Trip(String host, String cookie, String authorize) {
        String param(String name) {
            String value = UriComponentsBuilder.fromUriString(authorize).build().getQueryParams().getFirst(name);
            return value == null ? null : URLDecoder.decode(value, StandardCharsets.UTF_8);
        }
    }

    Trip leave(String query) {
        return leave("pointfinder.pt", query);
    }

    Trip leave(String host, String query) {
        HttpResponse<String> response = get("/api/auth/oidc/start?" + query, host);
        assertThat(response.statusCode()).isEqualTo(302);
        String cookie = cookies(response).stream().filter(c -> c.contains("pf_oidc=")).findFirst().orElseThrow();
        return new Trip(host, cookie.split(";")[0], location(response));
    }

    HttpResponse<String> comeBack(Trip trip, StubLoginService.Person person) {
        return comeBack(trip, person, Map.of());
    }

    HttpResponse<String> comeBack(Trip trip, StubLoginService.Person person, Map<String, Object> claims) {
        return callback(trip, login.code(person, trip.param("nonce"), claims));
    }

    HttpResponse<String> callback(Trip trip, String code) {
        return get("/api/auth/oidc/callback?iss=" + enc(login.issuer()) + "&state=" + trip.param("state") + "&code=" + code, trip.host(), "Cookie", trip.cookie());
    }

    /** Signs in and gives back the tokens the player app would hold. */
    JsonNode account(StubLoginService.Person person) {
        return exchange(comeBack(leave("intent=account&next=/account&challenge=" + CHALLENGE), person));
    }

    JsonNode exchange(HttpResponse<String> back) {
        String handoff = location(back).split("handoff=")[1];
        HttpResponse<String> response = post("/api/auth/oidc/exchange", Map.of("handoff", handoff, "verifier", VERIFIER));
        assertThat(response.statusCode()).as(response.body()).isEqualTo(200);
        return body(response);
    }

    HttpResponse<String> refresh(String refreshToken) {
        return post("/api/auth/refresh", Map.of("refreshToken", refreshToken));
    }

    // ── reading ──

    static String location(HttpResponse<String> response) {
        return response.headers().firstValue("Location").orElseThrow(() -> new AssertionError(response.statusCode() + " " + response.body()));
    }

    static List<String> cookies(HttpResponse<String> response) {
        return response.headers().allValues("Set-Cookie");
    }

    static String refreshCookie(HttpResponse<String> response) {
        return cookies(response).stream().filter(c -> c.startsWith("pf_refresh=")).map(c -> c.split(";")[0].substring("pf_refresh=".length()))
                .filter(value -> !value.isEmpty()).findFirst().orElse(null);
    }

    User userOf(StubLoginService.Person person) {
        return userRepository.findIdByAuthIdentity(login.issuer(), person.subject()).flatMap(userRepository::findById).orElse(null);
    }

    /** The login service was last asked this long ago. */
    void lastConfirmed(StubLoginService.Person person, java.time.Duration ago) {
        java.sql.Timestamp then = java.sql.Timestamp.from(Instant.now().minus(ago));
        java.sql.Timestamp due = java.sql.Timestamp.from(Instant.now().minusSeconds(1));
        db.update("UPDATE oidc_sessions SET confirmed_at = ?, check_at = ? WHERE subject = ?", then, due, person.subject());
    }

    static String enc(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8);
    }

    static String sha256(String value) {
        try {
            return Base64.getUrlEncoder().withoutPadding().encodeToString(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception ex) {
            throw new IllegalStateException(ex);
        }
    }
}
