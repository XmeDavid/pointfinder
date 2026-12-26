package com.prayer.pointfinder.oidc;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.Executors;

/** Plays the login service's token endpoint: hands out identities for codes and answers checks. */
class StubLoginService {

    static final String CLIENT = "pointfinder";
    static final String SECRET = "local-pointfinder";

    record Person(String subject, String name, String email) {
    }

    /** How the next checks are answered. */
    enum Mode { ANSWER, INVALID_GRANT, DOWN, ANOTHER_PERSON }

    private final HttpServer server;
    private final Map<String, Map<String, Object>> codes = new ConcurrentHashMap<>();
    private final Map<String, Person> sessions = new ConcurrentHashMap<>();
    final List<Map<String, String>> requests = new CopyOnWriteArrayList<>();
    volatile Mode mode = Mode.ANSWER;
    volatile long delayMs;

    StubLoginService() {
        try {
            server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        } catch (IOException ex) {
            throw new IllegalStateException(ex);
        }
        server.createContext("/token", this::token);
        server.setExecutor(Executors.newCachedThreadPool());
        server.start();
    }

    String issuer() {
        return "http://127.0.0.1:" + server.getAddress().getPort();
    }

    /** Somebody signed in; the code carries these claims on top of the usual ones. */
    String code(Person person, String nonce, Map<String, Object> overrides) {
        String code = UUID.randomUUID().toString();
        Map<String, Object> claims = claims(person);
        claims.put("nonce", nonce);
        claims.putAll(overrides);
        codes.put(code, claims);
        sessions.put(code, person);
        return code;
    }

    /** The person changed their name or address; every later check says so. */
    void rename(String refreshToken, Person person) {
        sessions.put(refreshToken, person);
    }

    long checks() {
        return requests.stream().filter(form -> "refresh_token".equals(form.get("grant_type"))).count();
    }

    private Map<String, Object> claims(Person person) {
        Map<String, Object> claims = new LinkedHashMap<>();
        claims.put("iss", issuer());
        claims.put("sub", person.subject());
        claims.put("aud", CLIENT);
        claims.put("exp", Instant.now().plusSeconds(600).getEpochSecond());
        claims.put("name", person.name());
        claims.put("email", person.email());
        claims.put("email_verified", true);
        return claims;
    }

    private void token(HttpExchange exchange) throws IOException {
        Map<String, String> form = new LinkedHashMap<>();
        for (String pair : new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8).split("&")) {
            String[] parts = pair.split("=", 2);
            form.put(parts[0], URLDecoder.decode(parts[1], StandardCharsets.UTF_8));
        }
        requests.add(form);
        if (delayMs > 0) {
            try {
                Thread.sleep(delayMs);
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
            }
        }
        String expected = "Basic " + Base64.getEncoder().encodeToString((CLIENT + ":" + SECRET).getBytes(StandardCharsets.UTF_8));
        if (!expected.equals(exchange.getRequestHeaders().getFirst("Authorization"))) {
            answer(exchange, 401, "{\"error\":\"invalid_client\"}");
            return;
        }
        if ("authorization_code".equals(form.get("grant_type"))) {
            Map<String, Object> claims = codes.remove(form.get("code"));
            if (claims == null || form.get("code_verifier") == null) answer(exchange, 400, "{\"error\":\"invalid_grant\"}");
            else answer(exchange, 200, tokens(claims, "rt-" + form.get("code")));
            if (claims != null) sessions.put("rt-" + form.get("code"), sessions.remove(form.get("code")));
            return;
        }
        Person person = sessions.get(form.get("refresh_token"));
        switch (mode) {
            case DOWN -> answer(exchange, 503, "nope");
            case INVALID_GRANT -> answer(exchange, 400, "{\"error\":\"invalid_grant\"}");
            case ANOTHER_PERSON -> answer(exchange, 200, tokens(claims(new Person("somebody-else", "X", "x@example.com")), form.get("refresh_token")));
            case ANSWER -> {
                if (person == null) answer(exchange, 400, "{\"error\":\"invalid_grant\"}");
                else answer(exchange, 200, tokens(claims(person), form.get("refresh_token")));
            }
        }
    }

    private static String tokens(Map<String, Object> claims, String refreshToken) {
        StringBuilder json = new StringBuilder("{");
        claims.forEach((key, value) -> {
            if (value == null) return;
            if (json.length() > 1) json.append(',');
            json.append('"').append(key).append("\":").append(value instanceof String ? "\"" + value + "\"" : value);
        });
        String payload = Base64.getUrlEncoder().withoutPadding().encodeToString(json.append('}').toString().getBytes(StandardCharsets.UTF_8));
        return "{\"access_token\":\"a\",\"token_type\":\"Bearer\",\"id_token\":\"e30." + payload + ".sig\",\"refresh_token\":\"" + refreshToken + "\"}";
    }

    private static void answer(HttpExchange exchange, int status, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "application/json");
        exchange.sendResponseHeaders(status, bytes.length);
        exchange.getResponseBody().write(bytes);
        exchange.close();
    }
}
