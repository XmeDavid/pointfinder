package com.prayer.pointfinder.controller;

import com.prayer.pointfinder.dto.request.AccountJoinRequest;
import com.prayer.pointfinder.dto.request.AccountRecoverRequest;
import com.prayer.pointfinder.dto.request.ExploreJoinRequest;
import com.prayer.pointfinder.exception.RateLimitExceededException;
import com.prayer.pointfinder.service.PlayerJoinRateLimiter;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.mock.web.MockHttpServletRequest;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

@ExtendWith(OutputCaptureExtension.class)
class ParticipationLimitLogTest {
    @ParameterizedTest
    @ValueSource(strings = {"accountJoin", "accountRecover", "exploreJoin"})
    void logsTheOperationButNotTheBucket(String operation, CapturedOutput output) {
        String device = "fixture-private-device";
        var http = new MockHttpServletRequest();
        var limiter = mock(PlayerJoinRateLimiter.class);
        var account = new AccountController(null, null, null, limiter, null, null, null, null);
        var explore = new ExploreController(null, limiter, null);
        assertThatThrownBy(() -> {
            switch (operation) {
                case "accountJoin" -> {
                    var request = new AccountJoinRequest();
                    request.setDeviceId(device);
                    account.join(request, http);
                }
                case "accountRecover" -> {
                    var request = new AccountRecoverRequest();
                    request.setDeviceId(device);
                    account.recover(UUID.randomUUID(), request, http);
                }
                case "exploreJoin" -> {
                    var request = new ExploreJoinRequest();
                    request.setDeviceId(device);
                    explore.join(UUID.randomUUID(), request, http);
                }
            }
        }).isInstanceOf(RateLimitExceededException.class);
        verify(limiter).tryJoin(http.getRemoteAddr(), device);
        assertThat(output.getAll()).contains("operation=" + operation, "result=rateLimited").doesNotContain(device);
    }
}
