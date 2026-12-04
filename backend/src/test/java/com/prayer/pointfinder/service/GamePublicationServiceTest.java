package com.prayer.pointfinder.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.prayer.pointfinder.dto.request.GamePublicationRequest;
import com.prayer.pointfinder.dto.response.GamePublicationResponse;
import com.prayer.pointfinder.entity.Game;
import com.prayer.pointfinder.entity.GamePublication;
import com.prayer.pointfinder.entity.GameStatus;
import com.prayer.pointfinder.entity.User;
import com.prayer.pointfinder.entity.UserRole;
import com.prayer.pointfinder.exception.BadRequestException;
import com.prayer.pointfinder.repository.GamePublicationRepository;
import com.prayer.pointfinder.repository.GameRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class GamePublicationServiceTest {
    private final GameRepository games = mock();
    private final GamePublicationRepository publications = mock();
    private final PublicationRateLimiter rateLimiter = mock();
    private final GameAccessService access = mock();
    private final GamePublicationService service = new GamePublicationService(
            publications, games, mock(), access, mock(), mock(), mock(), rateLimiter);
    private final UUID gameId = UUID.randomUUID();

    @BeforeEach
    void existingPublication() {
        User owner = User.builder().id(UUID.randomUUID()).role(UserRole.operator).build();
        Game game = Game.builder().id(gameId).createdBy(owner).status(GameStatus.live).build();
        GamePublication publication = GamePublication.builder().game(game).lat(40.0797).lng(-8.8708).build();
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(owner, null));
        when(games.findByIdForUpdate(gameId)).thenReturn(Optional.of(game));
        when(rateLimiter.tryAcquire(owner.getId())).thenReturn(true);
        when(access.isCurrentCreator(game, owner.getId())).thenReturn(true);
        when(publications.findById(gameId)).thenReturn(Optional.of(publication));
        when(publications.saveAndFlush(publication)).thenReturn(publication);
    }

    @AfterEach
    void clearAuth() {
        SecurityContextHolder.clearContext();
    }

    private GamePublicationResponse edit(String coordinates) throws JsonProcessingException {
        GamePublicationRequest request = new ObjectMapper().readValue(coordinates, GamePublicationRequest.class);
        request.setSummary("Updated summary");
        request.setPlace("Lavos");
        return service.save(gameId, request);
    }

    @ParameterizedTest
    @ValueSource(strings = {"{}", "{\"lat\":null,\"lng\":null}"})
    void editingWithoutCoordinatesKeepsTheSavedPair(String coordinates) throws JsonProcessingException {
        GamePublicationResponse saved = edit(coordinates);
        assertEquals("Updated summary", saved.summary());
        assertEquals(40.0797, saved.lat());
        assertEquals(-8.8708, saved.lng());
    }

    @Test
    void explicitCoordinatesReplaceTheSavedPair() throws JsonProcessingException {
        GamePublicationResponse saved = edit("{\"lat\":0,\"lng\":15}");
        assertEquals(0.0, saved.lat());
        assertEquals(15.0, saved.lng());
    }

    @ParameterizedTest
    @ValueSource(strings = {"{\"lat\":1}", "{\"lng\":1}"})
    void oneCoordinateCannotUpdateTheSavedPair(String coordinates) {
        assertThrows(BadRequestException.class, () -> edit(coordinates));
    }
}
