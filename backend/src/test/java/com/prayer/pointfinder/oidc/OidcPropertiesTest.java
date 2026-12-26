package com.prayer.pointfinder.oidc;

import com.prayer.pointfinder.exception.ForbiddenException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class OidcPropertiesTest {

    @Test
    void unsetKeepsPasswords() {
        OidcProperties unset = new OidcProperties("", " ", null, false);
        assertThat(unset.enabled()).isFalse();
        assertThatCode(unset::requirePasswordLogin).doesNotThrowAnyException();
    }

    @ParameterizedTest
    @CsvSource(value = {"https://auth.example,NULL,NULL", "NULL,pointfinder,secret", "https://auth.example,pointfinder,NULL"}, nullValues = "NULL")
    void halfAConfigurationStopsTheStart(String issuer, String id, String secret) {
        assertThatThrownBy(() -> new OidcProperties(issuer, id, secret, false))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("OIDC_CLIENT_SECRET");
    }

    @ParameterizedTest
    @ValueSource(strings = {"http://auth.example", "https://auth.example/", "https://auth.example/realm", "https://u:p@auth.example", "auth.example"})
    void anUnusableIssuerStopsTheStart(String issuer) {
        assertThatThrownBy(() -> new OidcProperties(issuer, "id", "secret", false)).isInstanceOf(IllegalStateException.class);
    }

    @Test
    void passwordsGoAwayUnlessKeptOnPurpose() {
        assertThatThrownBy(new OidcProperties("https://auth.example", "id", "secret", false)::requirePasswordLogin).isInstanceOf(ForbiddenException.class);
        assertThatCode(new OidcProperties("http://localhost:4470", "id", "secret", true)::requirePasswordLogin).doesNotThrowAnyException();
        assertThat(new OidcProperties("https://auth.example", "id", "secret", false).toString()).doesNotContain("secret");
    }

    @ParameterizedTest
    @CsvSource(value = {
            "/dashboard,/dashboard", "/game/1?tab=map#x,/game/1?tab=map#x", "/account,/account",
            "https://evil.test/,/dashboard", "//evil.test,/dashboard", "/\\evil.test,/dashboard", "/a/..//evil.test,/evil.test",
            "/api/auth/logout,/dashboard", "/%61pi/x,/dashboard", "/x/../api/y,/dashboard", "/ws,/dashboard", "/../api/x,/dashboard",
            "/auth/oidc-complete,/dashboard", "/login,/dashboard", "NULL,/dashboard", "javascript:alert(1),/dashboard",
            "/a b,/dashboard", "/apiary,/apiary"}, nullValues = "NULL")
    void onlyPagesOfThisSiteAreReturnedTo(String next, String expected) {
        assertThat(OidcSignIn.safeNext(next)).isEqualTo(expected);
    }

    @Test
    void aVeryLongAddressIsNotReturnedTo() {
        assertThat(OidcSignIn.safeNext("/" + "a".repeat(500))).isEqualTo("/dashboard");
    }
}
