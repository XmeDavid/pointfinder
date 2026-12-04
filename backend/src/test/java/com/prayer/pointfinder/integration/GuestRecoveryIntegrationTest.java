package com.prayer.pointfinder.integration;

import com.prayer.pointfinder.IntegrationTestBase;
import com.prayer.pointfinder.dto.response.PlayerAuthResponse;
import com.prayer.pointfinder.entity.GameStatus;
import com.prayer.pointfinder.service.GuestRecoveryService.IssuedCode;
import com.prayer.pointfinder.service.ratelimit.RateLimitStore;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.*;
import org.springframework.http.client.JdkClientHttpRequestFactory;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;

import static org.junit.jupiter.api.Assertions.*;

class GuestRecoveryIntegrationTest extends IntegrationTestBase {
    @Autowired RateLimitStore rateLimits;

    @Test void onlyOneConcurrentRedemptionReceivesTheSavedParticipation() {
        restTemplate.getRestTemplate().setRequestFactory(new JdkClientHttpRequestFactory());
        rateLimits.deleteStale(java.time.Instant.now().plusSeconds(3600), Integer.MAX_VALUE);
        var owner = createOperator("rejoin-" + UUID.randomUUID() + "@example.test", "Password1");
        var game = createGame(owner, "Camp", GameStatus.live);
        var team = createTeam(game, "Falcons", "FALC" + UUID.randomUUID().toString().substring(0, 6));
        var guest = createPlayer(team, "Scout", "original");
        String path = "/api/games/" + game.getId() + "/players/" + guest.getId() + "/rejoin-code";
        var headers = headersWithAuth(operatorAuthHeader(owner));
        var other = createOperator("other-" + UUID.randomUUID() + "@example.test", "Password1");
        assertEquals(HttpStatus.FORBIDDEN, restTemplate.exchange(path, HttpMethod.POST,
                new HttpEntity<>(Map.of("reason", "Replacement phone"), headersWithAuth(operatorAuthHeader(other))), Map.class).getStatusCode());
        assertEquals(HttpStatus.BAD_REQUEST, restTemplate.exchange(path, HttpMethod.POST, new HttpEntity<>(Map.of("reason", " "), headers), Map.class).getStatusCode());
        var request = new HttpEntity<>(Map.of("reason", "Replacement phone"), headers);
        for (int count = 0; count < 2; count++) {
            assertEquals(HttpStatus.OK, restTemplate.exchange(path, HttpMethod.POST, request, IssuedCode.class).getStatusCode());
        }
        var issued = restTemplate.exchange(path, HttpMethod.POST, request, IssuedCode.class);
        assertEquals(HttpStatus.OK, issued.getStatusCode());
        var refused = restTemplate.exchange(path, HttpMethod.POST, request, Map.class);
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, refused.getStatusCode());
        assertEquals("RATE_LIMITED", refused.getBody().get("code"));
        assertTrue(Long.parseLong(refused.getHeaders().getFirst(HttpHeaders.RETRY_AFTER)) > 0);
        String code = issued.getBody().code();
        var requests = List.of("phone-a", "phone-b").stream().map(device -> CompletableFuture.supplyAsync(() ->
                restTemplate.postForEntity("/api/auth/player/join", Map.of("joinCode", code, "deviceId", device, "displayName", "Scout"), PlayerAuthResponse.class))).toList();
        var results = requests.stream().map(CompletableFuture::join).toList();
        assertEquals(1, results.stream().filter(result -> result.getStatusCode() == HttpStatus.BAD_REQUEST).count());
        var resumed = results.stream().filter(result -> result.getStatusCode() == HttpStatus.OK).findFirst().orElseThrow().getBody();
        assertEquals(guest.getId(), resumed.player().id());
        assertEquals(team.getJoinCode(), resumed.guestResume().joinCode());
        assertEquals(1, playerRepository.countByTeamId(team.getId()));
        assertNull(playerRepository.findById(guest.getId()).orElseThrow().getRejoinCodeHash());
    }
}
