package com.prayer.pointfinder.controller;

import com.prayer.pointfinder.dto.response.*;
import com.prayer.pointfinder.exception.BroadcastCodeNotFoundException;
import com.prayer.pointfinder.exception.GlobalExceptionHandler;
import com.prayer.pointfinder.exception.ResourceNotFoundException;
import com.prayer.pointfinder.security.JwtAuthenticationFilter;
import com.prayer.pointfinder.service.BroadcastService;
import com.prayer.pointfinder.service.ratelimit.InMemoryRateLimitStore;
import com.prayer.pointfinder.websocket.BroadcastCodeThrottle;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.context.annotation.Import;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.test.web.servlet.MockMvc;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@WebMvcTest(BroadcastController.class)
@AutoConfigureMockMvc(addFilters = false)
@Import({GlobalExceptionHandler.class, BroadcastCodeThrottle.class, InMemoryRateLimitStore.class})
class BroadcastControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private BroadcastCodeThrottle broadcastCodeThrottle;

    @MockitoSpyBean
    private InMemoryRateLimitStore store;

    @BeforeEach
    void resetStore() {
        store.deleteStale(Instant.MAX, Integer.MAX_VALUE);
    }

    @MockitoBean
    private BroadcastService broadcastService;

    @MockitoBean
    private JwtAuthenticationFilter jwtAuthenticationFilter;

    @MockitoBean
    private com.prayer.pointfinder.security.FrozenAccountFilter frozenAccountFilter;

    private static final String BROADCAST_CODE = "ABC123";
    private static final UUID GAME_ID = UUID.randomUUID();
    private static final UUID TEAM_ID = UUID.randomUUID();
    private static final UUID BASE_ID = UUID.randomUUID();

    @ParameterizedTest
    @ValueSource(strings = {"", "/leaderboard", "/locations", "/progress"})
    void lockedPeerGetsTheRetryableResponseBeforeAnyLookup(String suffix) throws Exception {
        String peer = "192.0.2.15";
        for (int failure = 0; failure < 5; failure++) {
            broadcastCodeThrottle.recordFailure(peer);
        }
        mockMvc.perform(get("/api/broadcast/" + BROADCAST_CODE + suffix)
                        .with(request -> { request.setRemoteAddr(peer); return request; }))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.code").value("RATE_LIMITED"))
                .andExpect(jsonPath("$.retryable").value(true));
        verifyNoInteractions(broadcastService);
    }

    @Test
    void unresolvedClientGetsTheExistingForbiddenResponseBeforeAccessingState() throws Exception {
        clearInvocations(store);
        mockMvc.perform(get("/api/broadcast/" + BROADCAST_CODE).header("X-Forwarded-For", "unknown"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.status").value(403))
                .andExpect(jsonPath("$.message").value("You are not authorized to perform this action"));
        verifyNoInteractions(store, broadcastService);
    }

    @Test
    void ipv6BudgetIsSharedWithinOnePrefixButNotTheNext() throws Exception {
        when(broadcastService.getBroadcastData("MISSING")).thenThrow(new BroadcastCodeNotFoundException("MISSING"));
        for (int failure = 0; failure < 5; failure++) {
            mockMvc.perform(get("/api/broadcast/MISSING").header("X-Forwarded-For", "2001:db8:1:2::11"))
                    .andExpect(status().isNotFound());
        }
        mockMvc.perform(get("/api/broadcast/" + BROADCAST_CODE + "/locations").header("X-Forwarded-For", "2001:db8:1:2::22"))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.code").value("RATE_LIMITED"));
        mockMvc.perform(get("/api/broadcast/" + BROADCAST_CODE + "/locations").header("X-Forwarded-For", "2001:db8:1:3::22"))
                .andExpect(status().isOk());
    }

    @Test
    void unavailableAllowanceReturns503WithoutReadingBroadcastData() throws Exception {
        doThrow(new DataAccessResourceFailureException("unavailable")).when(store).get("broadcast_code", "127.0.0.1");
        mockMvc.perform(get("/api/broadcast/" + BROADCAST_CODE)).andExpect(status().isServiceUnavailable());
        verifyNoInteractions(broadcastService);
    }

    @Test
    void onlyCodeMissesCountAgainstTheSharedAllowance() throws Exception {
        String peer = "127.0.0.1";
        for (int failure = 0; failure < 4; failure++) {
            broadcastCodeThrottle.recordFailure(peer);
        }
        when(broadcastService.getBroadcastData("MISSING")).thenThrow(new BroadcastCodeNotFoundException("MISSING"));
        when(broadcastService.getProgress(BROADCAST_CODE)).thenThrow(new ResourceNotFoundException("Game not found"));

        mockMvc.perform(get("/api/broadcast/" + BROADCAST_CODE + "/progress")).andExpect(status().isNotFound());
        mockMvc.perform(get("/api/broadcast/" + BROADCAST_CODE + "/locations")).andExpect(status().isOk());
        mockMvc.perform(get("/api/broadcast/MISSING")).andExpect(status().isNotFound());
        assertThrows(AccessDeniedException.class, () -> broadcastCodeThrottle.enforce(peer));
        mockMvc.perform(get("/api/broadcast/" + BROADCAST_CODE + "/locations")
                        .with(request -> { request.setRemoteAddr("192.0.2.17"); return request; }))
                .andExpect(status().isOk());
    }

    // ── GET /api/broadcast/{code} ─────────────────────────────────────

    @Test
    void getBroadcastDataReturns200() throws Exception {
        BroadcastDataResponse response = new BroadcastDataResponse(
                GAME_ID,
                "Scout Rally",
                "live",
                "osm-classic",
                List.of(),
                List.of(new BroadcastTeamResponse(
                        TEAM_ID,
                        "Eagles",
                        "#FF0000")),
                List.of(new BroadcastBaseResponse(
                        BASE_ID,
                        "Base Alpha",
                        47.3769,
                        8.5417)),
                List.of(),
                List.of()
        );

        when(broadcastService.getBroadcastData(BROADCAST_CODE)).thenReturn(response);

        mockMvc.perform(get("/api/broadcast/" + BROADCAST_CODE))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.gameId").value(GAME_ID.toString()))
                .andExpect(jsonPath("$.gameName").value("Scout Rally"))
                .andExpect(jsonPath("$.gameStatus").value("live"))
                .andExpect(jsonPath("$.tileSource").value("osm-classic"))
                .andExpect(jsonPath("$.teams[0].name").value("Eagles"))
                .andExpect(jsonPath("$.teams[0].color").value("#FF0000"))
                .andExpect(jsonPath("$.bases[0].name").value("Base Alpha"))
                .andExpect(jsonPath("$.bases[0].lat").value(47.3769))
                .andExpect(jsonPath("$.bases[0].lng").value(8.5417));
    }

    @Test
    void getBroadcastDataPassesCodeToService() throws Exception {
        BroadcastDataResponse response = new BroadcastDataResponse(
                GAME_ID, "G", "live", null,
                List.of(), List.of(), List.of(),
                List.of(), List.of()
        );

        when(broadcastService.getBroadcastData("XYZ999")).thenReturn(response);

        mockMvc.perform(get("/api/broadcast/XYZ999"))
                .andExpect(status().isOk());

        ArgumentCaptor<String> captor = ArgumentCaptor.forClass(String.class);
        verify(broadcastService).getBroadcastData(captor.capture());
        assertThat(captor.getValue()).isEqualTo("XYZ999");
    }

    @Test
    void getBroadcastDataWithInvalidCodeReturns404() throws Exception {
        when(broadcastService.getBroadcastData("INVALID"))
                .thenThrow(new ResourceNotFoundException("Game not found for broadcast code: INVALID"));

        mockMvc.perform(get("/api/broadcast/INVALID"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.message").value("Game not found for broadcast code: INVALID"));
    }

    @Test
    void getBroadcastDataCodeIsUppercased() throws Exception {
        // The service handles toUpperCase() internally, so controller passes code as-is
        BroadcastDataResponse response = new BroadcastDataResponse(
                GAME_ID,
                "Scout Rally",
                "live",
                null,
                List.of(),
                List.of(),
                List.of(),
                List.of(),
                List.of()
        );

        when(broadcastService.getBroadcastData("abc123")).thenReturn(response);

        mockMvc.perform(get("/api/broadcast/abc123"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.gameName").value("Scout Rally"));

        // Controller passes the raw path variable directly to the service
        verify(broadcastService).getBroadcastData("abc123");
    }

    // ── GET /api/broadcast/{code}/leaderboard ─────────────────────────

    @Test
    void getLeaderboardReturns200WithEntries() throws Exception {
        LeaderboardEntry entry = new LeaderboardEntry(
                TEAM_ID,
                "Eagles",
                "#FF0000",
                500,
                3);

        when(broadcastService.getLeaderboard(BROADCAST_CODE)).thenReturn(List.of(entry));

        mockMvc.perform(get("/api/broadcast/" + BROADCAST_CODE + "/leaderboard"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].teamName").value("Eagles"))
                .andExpect(jsonPath("$[0].teamId").value(TEAM_ID.toString()))
                .andExpect(jsonPath("$[0].color").value("#FF0000"))
                .andExpect(jsonPath("$[0].points").value(500))
                .andExpect(jsonPath("$[0].completedChallenges").value(3));
    }

    @Test
    void getLeaderboardPassesCodeToService() throws Exception {
        when(broadcastService.getLeaderboard(BROADCAST_CODE)).thenReturn(List.of());

        mockMvc.perform(get("/api/broadcast/" + BROADCAST_CODE + "/leaderboard"))
                .andExpect(status().isOk());

        verify(broadcastService).getLeaderboard(BROADCAST_CODE);
    }

    @Test
    void getLeaderboardWithInvalidCodeReturns404() throws Exception {
        when(broadcastService.getLeaderboard("INVALID"))
                .thenThrow(new ResourceNotFoundException("Game not found for broadcast code: INVALID"));

        mockMvc.perform(get("/api/broadcast/INVALID/leaderboard"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.message").value("Game not found for broadcast code: INVALID"));
    }

    @Test
    void getLeaderboardReturnsEntriesInResponseOrder() throws Exception {
        // Verify the controller does not re-sort — it returns whatever the service returns
        LeaderboardEntry first = new LeaderboardEntry(
                UUID.randomUUID(), "Alpha", "#111", 300, 2);
        LeaderboardEntry second = new LeaderboardEntry(
                UUID.randomUUID(), "Beta", "#222", 200, 1);

        when(broadcastService.getLeaderboard(BROADCAST_CODE)).thenReturn(List.of(first, second));

        mockMvc.perform(get("/api/broadcast/" + BROADCAST_CODE + "/leaderboard"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].teamName").value("Alpha"))
                .andExpect(jsonPath("$[1].teamName").value("Beta"));
    }

    // ── GET /api/broadcast/{code}/locations ────────────────────────────

    @Test
    void getLocationsReturns200WithList() throws Exception {
        UUID playerId = UUID.randomUUID();
        TeamLocationResponse location = new TeamLocationResponse(
                TEAM_ID,
                playerId,
                "Scout",
                47.3769,
                8.5417,
                Instant.now()
        );

        when(broadcastService.getLocations(BROADCAST_CODE)).thenReturn(List.of(location));

        mockMvc.perform(get("/api/broadcast/" + BROADCAST_CODE + "/locations"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].teamId").value(TEAM_ID.toString()))
                .andExpect(jsonPath("$[0].playerId").value(playerId.toString()))
                .andExpect(jsonPath("$[0].displayName").value("Scout"))
                .andExpect(jsonPath("$[0].lat").value(47.3769))
                .andExpect(jsonPath("$[0].lng").value(8.5417));
    }

    @Test
    void getLocationsPassesCodeToService() throws Exception {
        when(broadcastService.getLocations(BROADCAST_CODE)).thenReturn(List.of());

        mockMvc.perform(get("/api/broadcast/" + BROADCAST_CODE + "/locations"))
                .andExpect(status().isOk());

        verify(broadcastService).getLocations(BROADCAST_CODE);
    }

    @Test
    void getLocationsWithInvalidCodeReturns404() throws Exception {
        when(broadcastService.getLocations("INVALID"))
                .thenThrow(new ResourceNotFoundException("Game not found for broadcast code: INVALID"));

        mockMvc.perform(get("/api/broadcast/INVALID/locations"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.message").value("Game not found for broadcast code: INVALID"));
    }

    // ── GET /api/broadcast/{code}/progress ─────────────────────────────

    @Test
    void getProgressReturns200WithList() throws Exception {
        TeamBaseProgressResponse progress = new TeamBaseProgressResponse(
                BASE_ID,
                TEAM_ID,
                "checked_in",
                Instant.now(),
                null,
                null
        );

        when(broadcastService.getProgress(BROADCAST_CODE)).thenReturn(List.of(progress));

        mockMvc.perform(get("/api/broadcast/" + BROADCAST_CODE + "/progress"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].status").value("checked_in"))
                .andExpect(jsonPath("$[0].baseId").value(BASE_ID.toString()))
                .andExpect(jsonPath("$[0].teamId").value(TEAM_ID.toString()));
    }

    @Test
    void getProgressPassesCodeToService() throws Exception {
        when(broadcastService.getProgress(BROADCAST_CODE)).thenReturn(List.of());

        mockMvc.perform(get("/api/broadcast/" + BROADCAST_CODE + "/progress"))
                .andExpect(status().isOk());

        verify(broadcastService).getProgress(BROADCAST_CODE);
    }

    @Test
    void getProgressWithInvalidCodeReturns404() throws Exception {
        when(broadcastService.getProgress("INVALID"))
                .thenThrow(new ResourceNotFoundException("Game not found for broadcast code: INVALID"));

        mockMvc.perform(get("/api/broadcast/INVALID/progress"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.message").value("Game not found for broadcast code: INVALID"));
    }

    @Test
    void getProgressReturnsEmptyListWhenNoActivity() throws Exception {
        when(broadcastService.getProgress(BROADCAST_CODE)).thenReturn(List.of());

        mockMvc.perform(get("/api/broadcast/" + BROADCAST_CODE + "/progress"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$").isArray())
                .andExpect(jsonPath("$").isEmpty());
    }
}
