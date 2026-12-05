package com.prayer.pointfinder.exception;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.servlet.HandlerMapping;

import static org.assertj.core.api.Assertions.assertThat;

@ExtendWith(OutputCaptureExtension.class)
class AccessDeniedLogTest {
    @Test
    void denialLogsRouteButNotRawPrincipalOrPath(CapturedOutput output) {
        var request = new MockHttpServletRequest("POST", "/api/auth/register/private-invite");
        request.setAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE, "/api/auth/register/{token}");
        SecurityContextHolder.getContext().setAuthentication(new TestingAuthenticationToken("user@example.test", null));
        try {
            new GlobalExceptionHandler().handleAccessDenied(new AccessDeniedException("refused"), request);
            assertThat(output.getAll()).contains("operation=accessDenied", "route=/api/auth/register/{token}")
                    .doesNotContain("user@example.test", "private-invite");
        } finally {
            SecurityContextHolder.clearContext();
        }
    }
}
