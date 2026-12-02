package com.prayer.pointfinder.integration;

import com.fasterxml.jackson.databind.JsonNode;
import com.prayer.pointfinder.IntegrationTestBase;
import com.prayer.pointfinder.entity.*;
import com.prayer.pointfinder.repository.ResourceRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;

import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;

class PlayerResourceScopeTest extends IntegrationTestBase {
    @Autowired ResourceRepository resources;

    @Test
    void playerFilesUseTheSameGameMembershipAsRewards() {
        User owner = createOperator("player-library-" + UUID.randomUUID() + "@test.com", "password");
        Game home = createGame(owner, "Home", GameStatus.live);
        Game other = createGame(owner, "Other", GameStatus.live);
        Player player = createPlayer(createTeam(home, "Owls", "OWL123"), "Reader", "reader-device");
        Resource rules = resources.save(Resource.builder().game(home).createdBy(owner).type(ResourceType.document)
                .name("Rules").contentType("text/html").content("Read me").sharedWithPlayers(true).build());
        var auth = new HttpEntity<>(headersWithAuth(playerAuthHeader(player)));
        var own = restTemplate.exchange("/api/player/games/" + home.getId() + "/files", HttpMethod.GET, auth, JsonNode.class);
        assertEquals(HttpStatus.OK, own.getStatusCode());
        assertEquals(rules.getId().toString(), own.getBody().get(0).get("id").asText());

        String path = "/api/player/games/" + other.getId();
        var reward = restTemplate.exchange(path + "/reward", HttpMethod.GET, auth, JsonNode.class);
        assertEquals(HttpStatus.FORBIDDEN, reward.getStatusCode());
        for (String suffix : List.of("/files", "/resources/" + rules.getId() + "/download")) {
            var response = restTemplate.exchange(path + suffix, HttpMethod.GET, auth, JsonNode.class);
            assertEquals(reward.getStatusCode(), response.getStatusCode());
            assertEquals(reward.getBody().get("message"), response.getBody().get("message"));
            assertNull(response.getHeaders().getLocation());
        }
    }
}
