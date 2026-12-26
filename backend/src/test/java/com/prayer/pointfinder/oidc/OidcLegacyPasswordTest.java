package com.prayer.pointfinder.oidc;

import org.junit.jupiter.api.Test;
import org.springframework.test.context.TestPropertySource;

import java.net.http.HttpResponse;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** Both ways in, for as long as installed apps know only passwords. */
@TestPropertySource(properties = "app.oidc.legacy-password-login-enabled=true")
class OidcLegacyPasswordTest extends OidcTestBase {

    @Test
    void passwordsKeepWorkingNextToTheLoginService() {
        assertThat(body(get("/api/auth/oidc/config", "pointfinder.pt")).get("passwordLogin").asBoolean()).isTrue();
        String email = address();
        createOperator(email, "Password1");
        HttpResponse<String> signedIn = post("/api/auth/login", Map.of("email", email, "password", "Password1"));
        assertThat(signedIn.statusCode()).isEqualTo(200);
        HttpResponse<String> refreshed = refresh(body(signedIn).get("refreshToken").asText());
        assertThat(refreshed.statusCode()).isEqualTo(200);
        HttpResponse<String> out = post("/api/auth/logout", Map.of("refreshToken", body(refreshed).get("refreshToken").asText()));
        assertThat(out.statusCode()).as("installed apps see the answer they know").isEqualTo(204);
        assertThat(out.body()).isEmpty();
    }

    @Test
    void anAccountWithoutAPasswordCannotBeOpenedWithOne() {
        StubLoginService.Person person = person(address());
        account(person);
        for (String guess : new String[]{"null", " ", "Password1"}) {
            assertThat(post("/api/auth/login", Map.of("email", person.email(), "password", guess)).statusCode()).isIn(400, 401);
            assertThat(post("/api/auth/player/recover", Map.of("email", person.email(), "password", guess, "deviceId", "d", "joinCode", "ABC123")).statusCode()).isEqualTo(400);
        }
    }
}
