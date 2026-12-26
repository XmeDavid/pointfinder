package com.prayer.pointfinder.oidc;

import com.fasterxml.jackson.databind.JsonNode;
import com.prayer.pointfinder.entity.Game;
import com.prayer.pointfinder.entity.GameStatus;
import com.prayer.pointfinder.entity.Player;
import com.prayer.pointfinder.entity.RefreshToken;
import com.prayer.pointfinder.entity.Team;
import com.prayer.pointfinder.entity.User;
import com.prayer.pointfinder.entity.UserRole;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;

/** What happens after signing in: checks, outages, signing out, older accounts, and guests who keep their game. */
class OidcSessionTest extends OidcTestBase {

    @Autowired private OidcSignIn signIn;

    private static String token(JsonNode session) {
        return session.get("refreshToken").asText();
    }

    private static String bearer(JsonNode session) {
        return "Bearer " + session.get("accessToken").asText();
    }

    // ── checks ──

    @Test
    void theLoginServiceIsAskedOnceEveryFiveMinutesAndNamesFollow() {
        StubLoginService.Person person = person(address());
        JsonNode session = account(person);
        String next = token(body(refresh(token(session))));
        assertThat(login.checks()).as("just signed in").isZero();

        String oidcToken = db.queryForObject("SELECT refresh_token FROM oidc_sessions WHERE subject = ?", String.class, person.subject());
        String renamed = address();
        login.rename(oidcToken, new StubLoginService.Person(person.subject(), "Ana Costa", renamed));
        lastConfirmed(person, Duration.ofMinutes(6));
        HttpResponse<String> checked = refresh(next);
        assertThat(checked.statusCode()).isEqualTo(200);
        assertThat(login.checks()).isEqualTo(1);
        assertThat(body(checked).at("/user/name").asText()).isEqualTo("Ana Costa");
        assertThat(userOf(person).getEmail()).isEqualTo(renamed);

        assertThat(refresh(token(body(checked))).statusCode()).isEqualTo(200);
        assertThat(login.checks()).as("asked again only when due").isEqualTo(1);
    }

    @Test
    void manyRequestsAtOnceAskOnce() {
        StubLoginService.Person person = person(address());
        JsonNode session = account(person);
        lastConfirmed(person, Duration.ofMinutes(6));
        login.delayMs = 300;
        List<CompletableFuture<Integer>> all = IntStream.range(0, 6)
                .mapToObj(i -> CompletableFuture.supplyAsync(() -> refresh(token(session)).statusCode())).toList();
        assertThat(all.stream().map(CompletableFuture::join)).containsOnly(200);
        assertThat(login.checks()).isEqualTo(1);
    }

    @Test
    void aNewAddressThatAnotherAccountHoldsIsShownButNotTaken() {
        StubLoginService.Person person = person(address());
        JsonNode session = account(person);
        String taken = address();
        createOperator(taken, "Password1");
        login.rename(db.queryForObject("SELECT refresh_token FROM oidc_sessions WHERE subject = ?", String.class, person.subject()),
                new StubLoginService.Person(person.subject(), "Ana", taken));
        lastConfirmed(person, Duration.ofMinutes(6));
        HttpResponse<String> checked = refresh(token(session));
        assertThat(checked.statusCode()).isEqualTo(200);
        assertThat(body(checked).at("/user/email").asText()).isEqualTo(taken);
        assertThat(userOf(person).getEmail()).isEqualTo(person.email());
    }

    @Test
    void signedOutOrBlockedThereEndsTheSessionHere() {
        StubLoginService.Person person = person(address());
        JsonNode session = account(person);
        lastConfirmed(person, Duration.ofMinutes(6));
        login.mode = StubLoginService.Mode.INVALID_GRANT;
        assertThat(refresh(token(session)).statusCode()).isEqualTo(401);
        assertThat(refreshTokens.findByToken(token(session))).isEmpty();
        assertThat(get("/api/account/me", "pointfinder.pt", "Authorization", bearer(session)).statusCode()).as("the access token dies too").isEqualTo(401);

        JsonNode again = account(person);
        lastConfirmed(person, Duration.ofMinutes(6));
        login.mode = StubLoginService.Mode.ANOTHER_PERSON;
        assertThat(refresh(token(again)).statusCode()).isEqualTo(401);
    }

    @Test
    void anOutageIsBridgedForADay() {
        StubLoginService.Person person = person(address());
        JsonNode session = account(person);
        login.mode = StubLoginService.Mode.DOWN;
        lastConfirmed(person, Duration.ofHours(23));
        HttpResponse<String> bridged = refresh(token(session));
        assertThat(bridged.statusCode()).isEqualTo(200);
        assertThat(refresh(token(body(bridged))).statusCode()).isEqualTo(200);
        assertThat(login.checks()).as("asked again after a minute, not every time").isEqualTo(1);

        lastConfirmed(person, Duration.ofHours(25));
        HttpResponse<String> tooLong = refresh(token(session));
        assertThat(tooLong.statusCode()).isEqualTo(503);
        assertThat(body(tooLong).get("code").asText()).isEqualTo("LOGIN_SERVICE_UNAVAILABLE");
        assertThat(refresh(token(session)).statusCode()).as("while waiting for the next try").isEqualTo(503);

        login.mode = StubLoginService.Mode.ANSWER;
        db.update("UPDATE oidc_sessions SET check_at = now() - interval '1 second'");
        assertThat(refresh(token(session)).statusCode()).as("nobody was signed out by the outage").isEqualTo(200);
    }

    @Test
    void aPasswordSessionFromBeforeIsNotAccepted() {
        User operator = createOperator(address(), "Password1");
        RefreshToken row = refreshTokens.saveAndFlush(RefreshToken.builder().user(operator).token(UUID.randomUUID().toString())
                .sessionStartedAt(Instant.now()).expiresAt(Instant.now().plusSeconds(600)).build());
        assertThat(refresh(row.getToken()).statusCode()).isEqualTo(401);
        assertThat(refreshTokens.findByToken(row.getToken())).isEmpty();
    }

    // ── signing out ──

    @Test
    void signingOutEndsBothSessionsOfTheSignInAndLeadsToTheLoginService() {
        StubLoginService.Person person = person(address());
        comeBack(leave("intent=register_operator"), person);
        JsonNode session = account(person);
        HttpResponse<String> organizer = post("/api/account/organizer-session", null, "Authorization", bearer(session));
        assertThat(organizer.statusCode()).isEqualTo(200);
        String cookie = refreshCookie(organizer);

        HttpResponse<String> out = post("/api/auth/logout", null, "Cookie", "pf_refresh=" + cookie, "Origin", PT);
        assertThat(out.statusCode()).isEqualTo(200);
        assertThat(cookies(out)).anySatisfy(value -> assertThat(value).startsWith("pf_refresh=;").contains("Max-Age=0"));
        String url = body(out).get("logoutUrl").asText();
        assertThat(url).startsWith(login.issuer() + "/logout?client_id=pointfinder&id_token_hint=e30.")
                .endsWith("&post_logout_redirect_uri=" + enc(PT + "/signed-out"));
        assertThat(refresh(cookie).statusCode()).isEqualTo(400);
        assertThat(refresh(token(session)).statusCode()).as("the player app's session came from the same sign-in").isEqualTo(400);
        assertThat(post("/api/auth/logout", null).statusCode()).as("signed out already").isEqualTo(204);
    }

    @Test
    void anotherSiteCannotUseTheCookie() {
        StubLoginService.Person person = person(address());
        String cookie = "pf_refresh=" + refreshCookie(comeBack(leave("intent=register_operator"), person));
        for (String origin : List.of("https://hutbook.davidsbatista.com", "null")) {
            assertThat(post("/api/auth/refresh", null, "Cookie", cookie, "Origin", origin).statusCode()).isEqualTo(403);
            assertThat(post("/api/auth/logout", null, "Cookie", cookie, "Origin", origin).statusCode()).isEqualTo(403);
        }
        assertThat(post("/api/auth/refresh", null, "Cookie", cookie, "Origin", PT).statusCode()).isEqualTo(200);
    }

    // ── guests ──

    private Player guest(String device) {
        Game game = createGame(createOperator(address(), "Password1"), "Camp", GameStatus.live);
        Team team = createTeam(game, "Owls", UUID.randomUUID().toString().substring(0, 6).toUpperCase());
        return createPlayer(team, "Ana", device);
    }

    @Test
    void joiningAsAGuestNeverInvolvesTheLoginService() {
        Player other = guest("d-" + UUID.randomUUID());
        HttpResponse<String> joined = post("/api/auth/player/join", Map.of("joinCode",
                teamRepository.findById(other.getTeam().getId()).orElseThrow().getJoinCode(), "displayName", "Rui", "deviceId", "d-" + UUID.randomUUID()));
        assertThat(joined.statusCode()).as(joined.body()).isEqualTo(200);
        assertThat(login.requests).isEmpty();
    }

    @Test
    void aGuestSavesTheirProgressWithoutLosingTheirPlace() {
        String device = "d-" + UUID.randomUUID();
        Player player = guest(device);
        JsonNode session = account(person(address()));
        HttpResponse<String> linked = post("/api/player/account/link", Map.of("accountAccessToken", session.get("accessToken").asText()),
                "Authorization", playerAuthHeader(player));
        assertThat(linked.statusCode()).as(linked.body()).isEqualTo(200);
        Player after = playerRepository.findById(player.getId()).orElseThrow();
        assertThat(after.getUser().getId().toString()).isEqualTo(session.at("/user/id").asText());
        assertThat(after.getDeviceId()).isEqualTo(device);

        // The same account on a second phone in the same game: told, nothing merged.
        Player second = createPlayer(teamRepository.findById(player.getTeam().getId()).orElseThrow(), "Ana 2", "d-" + UUID.randomUUID());
        HttpResponse<String> conflict = post("/api/player/account/link", Map.of("accountAccessToken", session.get("accessToken").asText()),
                "Authorization", playerAuthHeader(second));
        assertThat(conflict.statusCode()).isEqualTo(409);
        assertThat(body(conflict).get("code").asText()).isEqualTo("ACCOUNT_ALREADY_IN_GAME");
        assertThat(playerRepository.findById(second.getId()).orElseThrow().getUser()).isNull();

        HttpResponse<String> password = post("/api/player/account/link", Map.of("email", "a@example.com", "password", "Password1", "createAccount", true),
                "Authorization", playerAuthHeader(second));
        assertThat(password.statusCode()).isEqualTo(403);
    }

    // ── older accounts ──

    private HttpResponse<String> connect(JsonNode session, String email, String password) {
        return post("/api/account/link-legacy", Map.of("email", email, "password", password), "Authorization", bearer(session));
    }

    @Test
    void anOlderAccountIsConnectedWithItsPasswordAndKeepsEverything() {
        String email = address();
        User older = createOperator(email, "Password1");
        Game game = createGame(older, "Old game", GameStatus.setup);
        StubLoginService.Person person = person(email);
        JsonNode session = account(person);
        String emptyId = session.at("/user/id").asText();
        // Saved a guest's game before connecting: it moves over.
        Player player = guest("d-" + UUID.randomUUID());
        post("/api/player/account/link", Map.of("accountAccessToken", session.get("accessToken").asText()), "Authorization", playerAuthHeader(player));

        HttpResponse<String> wrong = connect(session, email, "nope");
        assertThat(wrong.statusCode()).isEqualTo(400);
        assertThat(body(wrong).get("code").asText()).isEqualTo("INVALID_CREDENTIALS");

        HttpResponse<String> connected = connect(session, email, "Password1");
        assertThat(connected.statusCode()).as(connected.body()).isEqualTo(200);
        assertThat(body(connected).at("/user/id").asText()).isEqualTo(older.getId().toString());
        assertThat(body(connected).at("/user/role").asText()).isEqualTo("operator");
        assertThat(cookies(connected)).as("the player app keeps its session in its own store").isEmpty();

        User user = userOf(person);
        assertThat(user.getId()).isEqualTo(older.getId());
        assertThat(user.getEmail()).isEqualTo(email);
        assertThat(user.getName()).isEqualTo("Ana Silva");
        assertThat(userRepository.findById(UUID.fromString(emptyId))).isEmpty();
        assertThat(gameRepository.findById(game.getId())).isPresent();
        assertThat(playerRepository.findById(player.getId()).orElseThrow().getUser().getId()).isEqualTo(older.getId());

        String renewed = token(body(connected));
        lastConfirmed(person, Duration.ofMinutes(6));
        assertThat(refresh(renewed).statusCode()).as("still tied to the login service").isEqualTo(200);
        assertThat(login.checks()).isEqualTo(1);

        // Somebody else cannot take it afterwards.
        HttpResponse<String> second = connect(account(person(address())), email, "Password1");
        assertThat(second.statusCode()).isEqualTo(409);
        assertThat(body(second).get("code").asText()).isEqualTo("OLDER_ACCOUNT_ALREADY_CONNECTED");
    }

    @Test
    void anAccountThatOwnsSomethingIsNotFoldedAway() {
        StubLoginService.Person person = person(address());
        comeBack(leave("intent=register_operator"), person);
        createGame(userOf(person), "New game", GameStatus.setup);
        String email = address();
        createOperator(email, "Password1");
        HttpResponse<String> refused = connect(account(person), email, "Password1");
        assertThat(refused.statusCode()).as(refused.body()).isEqualTo(409);
        assertThat(body(refused).get("code").asText()).isEqualTo("ACCOUNT_NOT_EMPTY");
        assertThat(userOf(person).getRole()).isEqualTo(UserRole.operator);
    }

    @Test
    void guessingAnOlderPasswordIsLimitedAndABlockedOneStaysBlocked() {
        String email = address();
        createOperator(email, "Password1");
        JsonNode session = account(person(address()));
        for (int i = 0; i < 10; i++) {
            db.update("DELETE FROM rate_limit_buckets WHERE scope <> 'login'");
            assertThat(connect(session, email, "nope" + i).statusCode()).isEqualTo(400);
        }
        db.update("DELETE FROM rate_limit_buckets WHERE scope <> 'login'");
        assertThat(connect(session, email, "Password1").body()).contains("Too many");

        db.update("DELETE FROM rate_limit_buckets");
        db.update("UPDATE users SET blocked_at = now() WHERE email = ?", email);
        assertThat(connect(session, email, "Password1").statusCode()).isEqualTo(403);
    }

    @Test
    void nameAndAddressAreChangedAtTheLoginServiceOnly() throws Exception {
        StubLoginService.Person person = person(address());
        comeBack(leave("intent=register_operator"), person);
        JsonNode session = account(person);
        java.net.http.HttpRequest request = java.net.http.HttpRequest.newBuilder(java.net.URI.create("http://127.0.0.1:" + port + "/api/users/me"))
                .header("Authorization", bearer(session)).header("Content-Type", "application/json")
                .method("PUT", java.net.http.HttpRequest.BodyPublishers.ofString("{\"name\":\"X\"}")).build();
        HttpResponse<String> response = java.net.http.HttpClient.newHttpClient().send(request, HttpResponse.BodyHandlers.ofString());
        assertThat(response.statusCode()).as(response.body()).isEqualTo(400);
        assertThat(body(response).get("code").asText()).isEqualTo("PROFILE_MANAGED_BY_LOGIN");
    }

    @Test
    void leftoversAreCleanedUpAndLiveSessionsAreNot() {
        StubLoginService.Person kept = person(address());
        JsonNode session = account(kept);
        StubLoginService.Person gone = person(address());
        comeBack(leave("intent=account&challenge=" + CHALLENGE), gone);
        db.update("UPDATE oidc_handoffs SET expires_at = now() - interval '1 minute'");
        db.update("UPDATE oidc_used_states SET expires_at = now() - interval '1 minute'");
        db.update("UPDATE oidc_sessions SET created_at = now() - interval '2 hours'");
        signIn.purge();
        assertThat(db.queryForObject("SELECT (SELECT count(*) FROM oidc_handoffs) + (SELECT count(*) FROM oidc_used_states)", Integer.class)).isZero();
        assertThat(db.queryForObject("SELECT count(*) FROM oidc_sessions WHERE subject = ?", Integer.class, gone.subject())).isZero();
        assertThat(refresh(token(session)).statusCode()).isEqualTo(200);
    }
}
