package com.prayer.pointfinder.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.context.ConfigDataApplicationContextInitializer;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;

class EmailLinksTest {
    private final ApplicationContextRunner context = new ApplicationContextRunner()
            .withInitializer(new ConfigDataApplicationContextInitializer())
            .withUserConfiguration(EmailLinks.class);

    @Test
    void builtInOriginsWorkWithExistingDefaultSetting() {
        context.withPropertyValues("FRONTEND_URL=http://localhost:5173/").run(app -> {
            EmailLinks links = app.getBean(EmailLinks.class);
            assertThat(links.link("POINTFINDER.PT:443", "/dashboard")).isEqualTo("https://pointfinder.pt/dashboard");
            assertThat(links.link("pointfinder.ch", "/dashboard")).isEqualTo("https://pointfinder.ch/dashboard");
            assertThat(links.link(null, "/dashboard")).isEqualTo("http://localhost:5173/dashboard");
        });
    }

    @Test
    void configuredOriginsReplaceBuiltInListAndMatchPort() {
        context.withPropertyValues("FRONTEND_URL=https://default.example/",
                "FRONTEND_ALLOWED_ORIGINS=https://regional.example:8443/,https://second.example").run(app -> {
            EmailLinks links = app.getBean(EmailLinks.class);
            assertThat(links.link("regional.example:8443", "/register/{token}", "one/two"))
                    .isEqualTo("https://regional.example:8443/register/one%2Ftwo");
            assertThat(links.link("second.example", "/api/auth/confirm-email?token={token}", "one&two"))
                    .isEqualTo("https://second.example/api/auth/confirm-email?token=one%26two");
            for (String host : List.of("regional.example", "regional.example:8080", "pointfinder.pt", "", "second.example, regional.example")) {
                assertThat(links.link(host, "/dashboard")).isEqualTo("https://default.example/dashboard");
            }
        });
    }

    @ParameterizedTest
    @ValueSource(strings = {"regional.example", "ftp://regional.example", "https://user@regional.example",
            "https://regional.example/path", "https://regional.example?query", "https://regional.example#fragment"})
    void requiresOriginForBothSettings(String invalidOrigin) {
        assertThatIllegalArgumentException().isThrownBy(() -> new EmailLinks(invalidOrigin, ""));
        assertThatIllegalArgumentException().isThrownBy(() -> new EmailLinks("https://default.example", invalidOrigin));
    }
}
