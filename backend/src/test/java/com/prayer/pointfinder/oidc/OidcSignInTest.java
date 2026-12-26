package com.prayer.pointfinder.oidc;

import com.fasterxml.jackson.databind.JsonNode;
import com.prayer.pointfinder.entity.Game;
import com.prayer.pointfinder.entity.GameStatus;
import com.prayer.pointfinder.entity.InviteStatus;
import com.prayer.pointfinder.entity.OperatorInvite;
import com.prayer.pointfinder.entity.OrgInvite;
import com.prayer.pointfinder.entity.OrgPermission;
import com.prayer.pointfinder.entity.Organization;
import com.prayer.pointfinder.entity.User;
import com.prayer.pointfinder.entity.UserRole;
import com.prayer.pointfinder.repository.OperatorInviteRepository;
import com.prayer.pointfinder.repository.OrgInviteRepository;
import com.prayer.pointfinder.repository.OrgMembershipRepository;
import com.prayer.pointfinder.repository.OrganizationRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;

import java.net.http.HttpResponse;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;

import static org.assertj.core.api.Assertions.assertThat;

/** Going to the login service and coming back: what is sent, what is accepted, and who it makes you. */
class OidcSignInTest extends OidcTestBase {

    @Autowired private OperatorInviteRepository invites;
    @Autowired private OrgInviteRepository orgInvites;
    @Autowired private OrganizationRepository organizations;
    @Autowired private OrgMembershipRepository memberships;

    // ── start ──

    @Test
    void theConfigurationTellsTheWebsiteWhereAccountsLive() {
        JsonNode config = body(get("/api/auth/oidc/config", "pointfinder.pt"));
        assertThat(config.get("enabled").asBoolean()).isTrue();
        assertThat(config.get("passwordLogin").asBoolean()).isFalse();
        assertThat(config.get("accountUrl").asText()).isEqualTo(login.issuer() + "/");
    }

    @Test
    void startSendsAProperRequestAndRemembersItInAHostOnlyCookie() {
        HttpResponse<String> response = get("/api/auth/oidc/start?next=/dashboard&locale=pt", "pointfinder.pt");
        Trip trip = new Trip("pointfinder.pt", cookies(response).get(0).split(";")[0], location(response));
        assertThat(trip.authorize()).startsWith(login.issuer() + "/authorize?");
        assertThat(trip.param("client_id")).isEqualTo("pointfinder");
        assertThat(trip.param("response_type")).isEqualTo("code");
        assertThat(trip.param("scope")).isEqualTo("openid profile email");
        assertThat(trip.param("redirect_uri")).isEqualTo(PT + "/api/auth/oidc/callback");
        assertThat(trip.param("code_challenge_method")).isEqualTo("S256");
        assertThat(trip.param("code_challenge")).hasSize(43);
        assertThat(trip.param("ui_locales")).isEqualTo("pt");
        assertThat(trip.param("state")).hasSizeGreaterThan(40).isNotEqualTo(trip.param("nonce"));
        assertThat(cookies(response).get(0)).startsWith("__Host-pf_oidc=")
                .contains("Path=/", "Secure", "HttpOnly", "SameSite=Lax", "Max-Age=3600").doesNotContain("Domain");
        assertThat(response.headers().firstValue("Cache-Control")).hasValueSatisfying(value -> assertThat(value).contains("no-store"));
    }

    @Test
    void eachWebsiteComesBackToItselfAndAnUnknownHostToTheDefault() {
        assertThat(leave("pointfinder.ch", "").param("redirect_uri")).isEqualTo("https://pointfinder.ch/api/auth/oidc/callback");
        assertThat(leave("evil.test", "").param("redirect_uri")).isEqualTo(PT + "/api/auth/oidc/callback");
    }

    @Test
    void aNativeStartWithoutItsChallengeIsRefused() {
        assertThat(location(get("/api/auth/oidc/start?platform=native", "pointfinder.pt"))).isEqualTo(PT + "/auth/native-callback?error=1");
    }

    // ── callback checks ──

    @Test
    void aForgedOrRepeatedCallbackNeverReachesTheTokenEndpoint() {
        Trip trip = leave("");
        String code = login.code(person(address()), trip.param("nonce"), Map.of());
        String good = "iss=" + enc(login.issuer()) + "&state=" + trip.param("state") + "&code=" + code;
        String path = "/api/auth/oidc/callback?";

        assertThat(location(get(path + good, trip.host()))).startsWith(PT + "/login?authError=1");
        assertThat(location(get(path + good, trip.host(), "Cookie", trip.cookie() + "; " + trip.cookie()))).contains("authError=1");
        assertThat(location(get(path + good, trip.host(), "Cookie", trip.cookie(), "Cookie", trip.cookie()))).contains("authError=1");
        assertThat(location(get(path + good.replace(trip.param("state"), "other"), trip.host(), "Cookie", trip.cookie()))).contains("authError=1");
        assertThat(location(get(path + good.replace(enc(login.issuer()), "https%3A%2F%2Fevil.test"), trip.host(), "Cookie", trip.cookie()))).contains("authError=1");
        assertThat(location(get(path + good, "pointfinder.ch", "Cookie", trip.cookie()))).contains("authError=1");
        assertThat(login.requests).isEmpty();

        HttpResponse<String> twoCodes = get(path + good + "&code=other", trip.host(), "Cookie", trip.cookie());
        assertThat(location(twoCodes)).contains("authError=1");
        assertThat(login.requests).isEmpty();
        assertThat(cookies(twoCodes).get(0)).startsWith("__Host-pf_oidc=;").contains("Max-Age=0");

        // That last one carried the right state, so the attempt is used up.
        assertThat(location(callback(trip, code))).contains("authError=1");
        assertThat(login.requests).isEmpty();
    }

    @Test
    void aReloadedCallbackDoesNotSendTheCodeTwice() {
        Trip trip = leave("intent=account&challenge=" + CHALLENGE);
        String code = login.code(person(address()), trip.param("nonce"), Map.of());
        assertThat(location(callback(trip, code))).contains("handoff=");
        assertThat(location(callback(trip, code))).contains("/join/account?authError=1");
        assertThat(login.requests).hasSize(1);
    }

    @Test
    void anIdTokenMeantForSomethingElseIsRefused() {
        for (Map<String, Object> claims : java.util.List.<Map<String, Object>>of(
                Map.of("iss", "https://evil.test"), Map.of("aud", "another-app"), Map.of("nonce", "other"),
                Map.of("exp", Instant.now().minusSeconds(120).getEpochSecond()), Map.of("sub", " "))) {
            StubLoginService.Person person = person(address());
            assertThat(location(comeBack(leave("challenge=" + CHALLENGE), person, claims))).as(claims.toString()).contains("authError=1");
            assertThat(userOf(person)).isNull();
        }
    }

    // ── who it makes you ──

    @Test
    void somebodyNewFromThePlayerAppBecomesAParticipantWithoutAPassword() {
        StubLoginService.Person person = person(address());
        HttpResponse<String> back = comeBack(leave("intent=account&next=/account&challenge=" + CHALLENGE), person);
        assertThat(location(back)).startsWith(PT + "/auth/oidc-complete#handoff=");
        assertThat(refreshCookie(back)).as("the organizer cookie stays out of the player app").isNull();
        JsonNode session = exchange(back);
        assertThat(session.get("next").asText()).isEqualTo("/account");
        assertThat(session.at("/user/role").asText()).isEqualTo("participant");
        assertThat(session.at("/user/email").asText()).isEqualTo(person.email());

        User user = userOf(person);
        assertThat(user.getPasswordHash()).isNull();
        assertThat(user.getEmailVerified()).isTrue();
        assertThat(user.getName()).isEqualTo("Ana Silva");
        assertThat(db.queryForObject("SELECT count(*) FROM user_subscriptions WHERE user_id = ?", Integer.class, user.getId())).isEqualTo(1);
        assertThat(refresh(session.get("refreshToken").asText()).statusCode()).isEqualTo(200);
    }

    @Test
    void anOrganizerComesBackWithTheRefreshCookieAndNothingInTheAddress() {
        StubLoginService.Person person = person(address());
        HttpResponse<String> back = comeBack(leave("intent=register_operator&next=/dashboard"), person);
        assertThat(location(back)).isEqualTo(PT + "/auth/oidc-complete?next=%2Fdashboard");
        String cookie = refreshCookie(back);
        assertThat(cookie).isNotNull();
        assertThat(userOf(person).getRole()).isEqualTo(UserRole.operator);

        HttpResponse<String> refreshed = post("/api/auth/refresh", null, "Cookie", "pf_refresh=" + cookie, "Origin", PT);
        assertThat(refreshed.statusCode()).isEqualTo(200);
        assertThat(body(refreshed).at("/user/role").asText()).isEqualTo("operator");

        // The same person again: same account, no second row.
        comeBack(leave("intent=login"), person);
        assertThat(db.queryForObject("SELECT count(*) FROM users WHERE auth_subject = ?", Integer.class, person.subject())).isEqualTo(1);
    }

    @Test
    void aParticipantWhoAsksToOrganizeBecomesAnOrganizer() {
        StubLoginService.Person person = person(address());
        account(person);
        assertThat(userOf(person).getRole()).isEqualTo(UserRole.participant);
        assertThat(location(comeBack(leave("intent=login&challenge=" + CHALLENGE), person))).contains("handoff=");
        assertThat(refreshCookie(comeBack(leave("intent=register_operator"), person))).isNotNull();
        assertThat(userOf(person).getRole()).isEqualTo(UserRole.operator);
    }

    @Test
    void twoFirstSignInsAtOnceMakeOneAccount() {
        StubLoginService.Person person = person(address());
        Trip one = leave("intent=account&challenge=" + CHALLENGE);
        Trip two = leave("intent=account&challenge=" + CHALLENGE);
        CompletableFuture<HttpResponse<String>> first = CompletableFuture.supplyAsync(() -> comeBack(one, person));
        CompletableFuture<HttpResponse<String>> second = CompletableFuture.supplyAsync(() -> comeBack(two, person));
        assertThat(location(first.join())).contains("handoff=");
        assertThat(location(second.join())).contains("handoff=");
        assertThat(db.queryForObject("SELECT count(*) FROM users WHERE auth_subject = ?", Integer.class, person.subject())).isEqualTo(1);
    }

    @Test
    void aBlockedAccountStaysOut() {
        StubLoginService.Person person = person(address());
        account(person);
        db.update("UPDATE users SET blocked_at = now() WHERE auth_subject = ?", person.subject());
        assertThat(location(comeBack(leave("challenge=" + CHALLENGE), person))).startsWith(PT + "/login?authError=blocked");
    }

    // ── addresses are not identities ──

    @Test
    void anAccountThatHoldsTheSameAddressIsNeitherOpenedNorChanged() {
        String email = address();
        User older = createOperator(email, "Password1");
        StubLoginService.Person person = person(email.toUpperCase());

        HttpResponse<String> back = comeBack(leave("intent=register_operator&next=/profile&challenge=" + CHALLENGE), person);
        JsonNode session = exchange(back);
        assertThat(session.get("next").asText()).isEqualTo("/connect-account?next=%2Fprofile");
        assertThat(session.at("/user/id").asText()).isNotEqualTo(older.getId().toString());
        assertThat(session.at("/user/role").asText()).as("the older account is offered first").isEqualTo("participant");
        assertThat(session.at("/user/email").asText()).isEqualTo(person.email());

        User untouched = userRepository.findById(older.getId()).orElseThrow();
        assertThat(untouched.getAuthSubject()).isNull();
        assertThat(untouched.getEmail()).isEqualTo(email);
        assertThat(userOf(person).getEmail()).endsWith("@pointfinder.invalid");
    }

    // ── invitations ──

    private OperatorInvite invite(String email, Game game, User by) {
        return invites.save(OperatorInvite.builder().email(email).token(UUID.randomUUID().toString()).game(game).invitedBy(by).status(InviteStatus.pending).build());
    }

    @Test
    void anInvitationMakesAnOrganizerAndLeadsToTheGame() {
        User host = createOperator(address(), "Password1");
        Game game = createGame(host, "Night hike", GameStatus.setup);
        StubLoginService.Person person = person(address());
        OperatorInvite invite = invite(person.email().toUpperCase(), game, host);

        JsonNode preview = body(get("/api/auth/invite/" + invite.getToken(), "pointfinder.pt"));
        assertThat(preview.get("gameName").asText()).isEqualTo("Night hike");
        assertThat(preview.get("inviterName").asText()).isEqualTo(host.getName());

        HttpResponse<String> back = comeBack(leave("intent=invite&inviteToken=" + invite.getToken()), person);
        assertThat(location(back)).isEqualTo(PT + "/auth/oidc-complete?next=" + enc("/game/" + game.getId()));
        assertThat(userOf(person).getRole()).isEqualTo(UserRole.operator);
        assertThat(invites.findByToken(invite.getToken()).orElseThrow().getStatus()).isEqualTo(InviteStatus.accepted);
        assertThat(db.queryForObject("SELECT count(*) FROM game_operators WHERE game_id = ? AND user_id = ?", Integer.class, game.getId(), userOf(person).getId())).isEqualTo(1);

        assertThat(location(comeBack(leave("intent=invite&inviteToken=" + invite.getToken()), person(address())))).contains("authError=");
    }

    @Test
    void anInvitationForAnotherAddressLeavesNothingBehind() {
        OperatorInvite invite = invite(address(), null, null);
        StubLoginService.Person stranger = person(address());
        assertThat(location(comeBack(leave("intent=invite&inviteToken=" + invite.getToken()), stranger)))
                .isEqualTo(PT + "/register/" + invite.getToken() + "?authError=inviteAddress");
        assertThat(userOf(stranger)).isNull();
        assertThat(invites.findByToken(invite.getToken()).orElseThrow().getStatus()).isEqualTo(InviteStatus.pending);
        assertThat(leave("intent=invite&anotherAccount=true&inviteToken=" + invite.getToken()).param("prompt")).isEqualTo("login");
    }

    @Test
    void anOrganizationInvitationJoinsTheOrganization() {
        User host = createOperator(address(), "Password1");
        Organization org = organizations.save(Organization.builder().name("Scouts " + UUID.randomUUID()).slug("s-" + UUID.randomUUID()).createdBy(host).build());
        StubLoginService.Person person = person(address());
        account(person); // Played before, so the account exists as a participant.
        OrgInvite invite = orgInvites.save(OrgInvite.builder().organization(org).email(person.email()).token(UUID.randomUUID().toString())
                .status(InviteStatus.pending).defaultPermissions(OrgPermission.OPERATE_GAMES.getBit()).invitedBy(host).expiresAt(Instant.now().plusSeconds(600)).build());

        assertThat(refreshCookie(comeBack(leave("intent=invite&inviteToken=" + invite.getToken()), person))).isNotNull();
        assertThat(userOf(person).getRole()).isEqualTo(UserRole.operator);
        assertThat(memberships.existsByOrganizationIdAndUserId(org.getId(), userOf(person).getId())).isTrue();
    }

    @Test
    void anInvitationWaitsWhileTheOlderAccountIsUnconnected() {
        String email = address();
        createOperator(email, "Password1");
        OperatorInvite invite = invite(email, null, null);
        JsonNode session = exchange(comeBack(leave("intent=invite&inviteToken=" + invite.getToken() + "&challenge=" + CHALLENGE), person(email)));
        assertThat(session.get("next").asText()).isEqualTo("/connect-account?next=%2Fregister%2F" + invite.getToken());
        assertThat(invites.findByToken(invite.getToken()).orElseThrow().getStatus()).isEqualTo(InviteStatus.pending);
    }

    // ── handing the session over ──

    @Test
    void theNativeAppGetsAOneTimeCodeThatOnlyItCanUse() {
        StubLoginService.Person person = person(address());
        String query = "platform=native&intent=account&next=/account&challenge=" + CHALLENGE;
        String location = location(comeBack(leave(query), person));
        assertThat(location).startsWith(PT + "/auth/native-callback?handoff=");
        String handoff = location.split("handoff=")[1];

        assertThat(db.queryForObject("SELECT count(*) FROM oidc_handoffs WHERE code_hash = ?", Integer.class, handoff)).as("only the hash is stored").isZero();
        HttpResponse<String> planted = post("/api/auth/oidc/exchange", Map.of("handoff", handoff, "verifier", "somebody else's"));
        assertThat(planted.statusCode()).isEqualTo(400);
        assertThat(body(planted).get("code").asText()).isEqualTo("HANDOFF_INVALID");
        assertThat(post("/api/auth/oidc/exchange", Map.of("handoff", handoff, "verifier", VERIFIER)).statusCode()).as("one try").isEqualTo(400);

        HttpResponse<String> second = comeBack(leave(query), person);
        assertThat(exchange(second).get("refreshToken").asText()).isNotBlank();
        String used = location(second).split("handoff=")[1];
        assertThat(post("/api/auth/oidc/exchange", Map.of("handoff", used, "verifier", VERIFIER)).statusCode()).isEqualTo(400);
    }

    @Test
    void anExpiredCodeIsRefused() {
        String handoff = location(comeBack(leave("intent=account&challenge=" + CHALLENGE), person(address()))).split("handoff=")[1];
        db.update("UPDATE oidc_handoffs SET expires_at = now() - interval '1 second'");
        assertThat(post("/api/auth/oidc/exchange", Map.of("handoff", handoff, "verifier", VERIFIER)).statusCode()).isEqualTo(400);
    }

    // ── passwords are gone ──

    @ParameterizedTest
    @ValueSource(strings = {
            "/api/auth/login|{\"email\":\"a@example.com\",\"password\":\"Password1\"}",
            "/api/auth/register/token|{\"email\":\"a@example.com\",\"password\":\"Password1\",\"name\":\"A\"}",
            "/api/auth/participant/register|{\"email\":\"a@example.com\",\"password\":\"Password1\",\"name\":\"A\",\"deviceId\":\"d\"}",
            "/api/auth/player/recover|{\"email\":\"a@example.com\",\"password\":\"Password1\",\"deviceId\":\"d\",\"joinCode\":\"ABC123\"}",
            "/api/auth/request-registration|{\"email\":\"a@example.com\"}",
            "/api/auth/forgot-password|{\"email\":\"a@example.com\"}",
            "/api/auth/reset-password|{\"token\":\"t\",\"password\":\"Password1\"}"})
    void passwordEndpointsSayWhyTheyAreOff(String request) throws Exception {
        String[] parts = request.split("\\|");
        HttpResponse<String> response = post(parts[0], json.readTree(parts[1]));
        assertThat(response.statusCode()).as(response.body()).isEqualTo(403);
        assertThat(body(response).get("code").asText()).isEqualTo("PASSWORD_LOGIN_DISABLED");
    }
}
