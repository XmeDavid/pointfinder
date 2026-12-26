package com.prayer.pointfinder.integration;

import com.prayer.pointfinder.IntegrationTestBase;
import com.prayer.pointfinder.dto.request.LoginRequest;
import com.prayer.pointfinder.dto.request.RefreshTokenRequest;
import com.prayer.pointfinder.dto.response.AuthResponse;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.stream.IntStream;

import static org.junit.jupiter.api.Assertions.assertEquals;

/** An account keeps its five most recently used devices signed in. */
class SessionLimitTest extends IntegrationTestBase {

    private static final String PASSWORD = "Password1";

    private String email;

    @BeforeEach
    void createAccount() {
        email = "op-" + UUID.randomUUID() + "@test.com";
        createOperator(email, PASSWORD);
    }

    private ResponseEntity<AuthResponse> login() {
        LoginRequest request = new LoginRequest();
        request.setEmail(email);
        request.setPassword(PASSWORD);
        return restTemplate.postForEntity("/api/auth/login", request, AuthResponse.class);
    }

    private ResponseEntity<AuthResponse> renew(AuthResponse session) {
        RefreshTokenRequest request = new RefreshTokenRequest();
        request.setRefreshToken(session.refreshToken());
        return restTemplate.postForEntity("/api/auth/refresh", request, AuthResponse.class);
    }

    @Test
    void aBusyDeviceDoesNotSignOutAnIdleOne() {
        AuthResponse phone = login().getBody();
        AuthResponse laptop = login().getBody();
        for (int i = 0; i < 6; i++) laptop = renew(laptop).getBody();

        assertEquals(HttpStatus.OK, renew(phone).getStatusCode());
    }

    @Test
    void aSixthDeviceSignsOutTheOneIdleLongest() {
        List<AuthResponse> devices = IntStream.range(0, 6).mapToObj(i -> login().getBody()).toList();

        assertEquals(HttpStatus.BAD_REQUEST, renew(devices.get(0)).getStatusCode());
        for (AuthResponse device : devices.subList(1, 6)) assertEquals(HttpStatus.OK, renew(device).getStatusCode());
    }

    @Test
    void devicesSigningInAtTheSameMomentAllSucceed() {
        for (int i = 0; i < 5; i++) login();

        List<CompletableFuture<ResponseEntity<AuthResponse>>> attempts =
                IntStream.range(0, 4).mapToObj(i -> CompletableFuture.supplyAsync(this::login)).toList();

        for (var attempt : attempts) assertEquals(HttpStatus.OK, attempt.join().getStatusCode());
    }
}
