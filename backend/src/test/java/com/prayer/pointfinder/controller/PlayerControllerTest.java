package com.prayer.pointfinder.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.prayer.pointfinder.dto.request.CheckInRequest;
import com.prayer.pointfinder.dto.request.PlayerJoinRequest;
import com.prayer.pointfinder.dto.request.PlayerSubmissionRequest;
import com.prayer.pointfinder.dto.response.*;
import com.prayer.pointfinder.entity.Player;
import com.prayer.pointfinder.entity.Team;
import com.prayer.pointfinder.exception.BadRequestException;
import com.prayer.pointfinder.exception.ConflictException;
import com.prayer.pointfinder.exception.GlobalExceptionHandler;
import com.prayer.pointfinder.exception.ResourceNotFoundException;
import com.prayer.pointfinder.security.JwtAuthenticationFilter;
import com.prayer.pointfinder.security.SecurityUtils;
import com.prayer.pointfinder.service.ChunkedUploadService;
import com.prayer.pointfinder.service.FileStorageService;
import com.prayer.pointfinder.service.PlayerService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.MockedStatic;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mockStatic;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@WebMvcTest(PlayerController.class)
@AutoConfigureMockMvc(addFilters = false)
@Import(GlobalExceptionHandler.class)
class PlayerControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @MockitoBean
    private com.prayer.pointfinder.service.PushTokenService pushTokenService;

    @MockitoBean
    private PlayerService playerService;

    @MockitoBean
    private ChunkedUploadService chunkedUploadService;

    @MockitoBean
    private FileStorageService fileStorageService;

    // PlayerController now checks the plan's per-file cap before storing a
    // media submission, so the slice has to supply the service that answers it.
    @MockitoBean
    private com.prayer.pointfinder.service.QuotaService quotaService;

    // Added by the audit-findings wave to PlayerController; the slice must mock them too.

    @MockitoBean

    private com.prayer.pointfinder.service.PlayerLocationService playerLocationService;

    @MockitoBean

    private com.prayer.pointfinder.service.PlayerPushTokenService playerPushTokenService;

    @MockitoBean
    private JwtAuthenticationFilter jwtAuthenticationFilter;

    @MockitoBean
    private com.prayer.pointfinder.security.FrozenAccountFilter frozenAccountFilter;

    private MockedStatic<SecurityUtils> securityUtilsMock;
    private Player testPlayer;

    @BeforeEach
    void setUp() {
        testPlayer = Player.builder()
                .id(UUID.randomUUID())
                .displayName("Scout")
                .deviceId("device-123")
                .build();
        securityUtilsMock = mockStatic(SecurityUtils.class);
        securityUtilsMock.when(SecurityUtils::getCurrentPlayer).thenReturn(testPlayer);
    }

    @AfterEach
    void tearDown() {
        securityUtilsMock.close();
    }

    // ── Check-in endpoint ────────

    @Test
    void checkInReturnsCheckInResponse() throws Exception {
        UUID gameId = UUID.randomUUID();
        UUID baseId = UUID.randomUUID();
        UUID checkInId = UUID.randomUUID();

        CheckInResponse response = new CheckInResponse(
                checkInId,
                baseId,
                Instant.parse("2025-03-01T09:15:00Z"),
                new CheckInResponse.ChallengeInfo(
                        UUID.randomUUID(),
                        "Find the tree",
                        "desc",
                        "content",
                        null,
                        "text",
                        null));

        when(playerService.checkIn(eq(gameId), eq(baseId), any(Player.class), any())).thenReturn(response);

        // P1 Phase 4 W4: the check-in response carries the challenge
        // title (shown prominently to the player) but never the base
        // name. The baseName/name assertions are the W4 privacy guardrail.
        // Wave F: the check-in response also never carries challenge.points;
        // scoring is operator-only and must not leak to any player-facing
        // endpoint.
        mockMvc.perform(post("/api/player/games/" + gameId + "/bases/" + baseId + "/check-in")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(checkInRequest("nfc-tok"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.checkInId").value(checkInId.toString()))
                .andExpect(jsonPath("$.challenge.title").value("Find the tree"))
                .andExpect(jsonPath("$.challenge.answerType").value("text"))
                .andExpect(jsonPath("$.challenge.points").doesNotExist())
                .andExpect(jsonPath("$.baseName").doesNotExist())
                .andExpect(jsonPath("$.name").doesNotExist());
    }

    @Test
    void checkInPassesCorrectGameAndBaseIdsToService() throws Exception {
        UUID gameId = UUID.randomUUID();
        UUID baseId = UUID.randomUUID();

        CheckInResponse response = new CheckInResponse(
                UUID.randomUUID(), baseId,
                Instant.now(),
                new CheckInResponse.ChallengeInfo(
                        UUID.randomUUID(), "T", "d", "c",
                        null, "text", null));

        when(playerService.checkIn(eq(gameId), eq(baseId), any(Player.class), any())).thenReturn(response);

        mockMvc.perform(post("/api/player/games/" + gameId + "/bases/" + baseId + "/check-in")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(checkInRequest("nfc-tok"))))
                .andExpect(status().isOk());

        verify(playerService).checkIn(eq(gameId), eq(baseId), any(Player.class), any());
    }

    @Test
    void checkInOnUnknownBaseReturns404() throws Exception {
        UUID gameId = UUID.randomUUID();
        UUID unknownBaseId = UUID.randomUUID();

        when(playerService.checkIn(eq(gameId), eq(unknownBaseId), any(Player.class), any()))
                .thenThrow(new ResourceNotFoundException("Base not found: " + unknownBaseId));

        mockMvc.perform(post("/api/player/games/" + gameId + "/bases/" + unknownBaseId + "/check-in")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(checkInRequest("nfc-tok"))))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.message").value("Base not found: " + unknownBaseId));
    }

    @Test
    void checkInWhenAlreadyCheckedInReturns409() throws Exception {
        UUID gameId = UUID.randomUUID();
        UUID baseId = UUID.randomUUID();

        when(playerService.checkIn(eq(gameId), eq(baseId), any(Player.class), any()))
                .thenThrow(new ConflictException("Team has already checked in at this base"));

        mockMvc.perform(post("/api/player/games/" + gameId + "/bases/" + baseId + "/check-in")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(checkInRequest("nfc-tok"))))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value("Team has already checked in at this base"));
    }

    private static CheckInRequest checkInRequest(String token) {
        CheckInRequest req = new CheckInRequest();
        req.setNfcToken(token);
        return req;
    }

    // ── Submission endpoint ────────

    @Test
    void submitAnswerReturns201() throws Exception {
        UUID gameId = UUID.randomUUID();
        UUID submissionId = UUID.randomUUID();
        UUID challengeId = UUID.randomUUID();
        UUID baseId = UUID.randomUUID();

        PlayerSubmissionRequest request = new PlayerSubmissionRequest();
        request.setBaseId(baseId);
        request.setChallengeId(challengeId);
        request.setAnswer("42");

        SubmissionResponse response = new SubmissionResponse(
                submissionId,
                UUID.randomUUID(),
                challengeId,
                baseId,
                "42",
                null,
                null,
                "pending",
                Instant.now(),
                null,
                null,
                null,
                null);

        when(playerService.submitAnswer(eq(gameId), any(PlayerSubmissionRequest.class), any(Player.class)))
                .thenReturn(response);

        mockMvc.perform(post("/api/player/games/" + gameId + "/submissions")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").value(submissionId.toString()))
                .andExpect(jsonPath("$.answer").value("42"))
                .andExpect(jsonPath("$.status").value("pending"))
                .andExpect(jsonPath("$.challengeId").value(challengeId.toString()))
                .andExpect(jsonPath("$.baseId").value(baseId.toString()));
    }

    @Test
    void multipartDelegatesWithoutWritingBeforeSubmissionAcceptance() throws Exception {
        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart(
                        "/api/player/games/{gameId}/submissions/upload", UUID.randomUUID())
                        .file("file", new byte[]{1})
                        .param("baseId", UUID.randomUUID().toString())
                        .param("challengeId", UUID.randomUUID().toString())
                        .param("idempotencyKey", UUID.randomUUID().toString()))
                .andExpect(status().isCreated());
        org.mockito.Mockito.verifyNoInteractions(fileStorageService);
    }

    @Test
    void submitAnswerPassesCorrectArgumentsToService() throws Exception {
        UUID gameId = UUID.randomUUID();
        UUID challengeId = UUID.randomUUID();
        UUID baseId = UUID.randomUUID();

        PlayerSubmissionRequest request = new PlayerSubmissionRequest();
        request.setBaseId(baseId);
        request.setChallengeId(challengeId);
        request.setAnswer("my answer");

        when(playerService.submitAnswer(eq(gameId), any(PlayerSubmissionRequest.class), any(Player.class)))
                .thenReturn(new SubmissionResponse(
                        UUID.randomUUID(), UUID.randomUUID(),
                        challengeId, baseId,
                        "my answer", null, null, "pending", Instant.now(),
                        null, null, null, null));

        mockMvc.perform(post("/api/player/games/" + gameId + "/submissions")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isCreated());

        ArgumentCaptor<PlayerSubmissionRequest> captor = ArgumentCaptor.forClass(PlayerSubmissionRequest.class);
        verify(playerService).submitAnswer(eq(gameId), captor.capture(), any(Player.class));
        assertThat(captor.getValue().getAnswer()).isEqualTo("my answer");
        assertThat(captor.getValue().getChallengeId()).isEqualTo(challengeId);
        assertThat(captor.getValue().getBaseId()).isEqualTo(baseId);
    }

    @Test
    void submitAnswerForUnknownGameReturns404() throws Exception {
        UUID unknownGameId = UUID.randomUUID();
        UUID challengeId = UUID.randomUUID();
        UUID baseId = UUID.randomUUID();

        PlayerSubmissionRequest request = new PlayerSubmissionRequest();
        request.setBaseId(baseId);
        request.setChallengeId(challengeId);
        request.setAnswer("answer");

        when(playerService.submitAnswer(eq(unknownGameId), any(PlayerSubmissionRequest.class), any(Player.class)))
                .thenThrow(new ResourceNotFoundException("Game not found: " + unknownGameId));

        mockMvc.perform(post("/api/player/games/" + unknownGameId + "/submissions")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.message").value("Game not found: " + unknownGameId));
    }

    @Test
    void submitDuplicateAnswerReturns409() throws Exception {
        UUID gameId = UUID.randomUUID();
        UUID challengeId = UUID.randomUUID();
        UUID baseId = UUID.randomUUID();

        PlayerSubmissionRequest request = new PlayerSubmissionRequest();
        request.setBaseId(baseId);
        request.setChallengeId(challengeId);
        request.setAnswer("42");

        when(playerService.submitAnswer(eq(gameId), any(PlayerSubmissionRequest.class), any(Player.class)))
                .thenThrow(new ConflictException("A submission with this idempotency key already exists"));

        mockMvc.perform(post("/api/player/games/" + gameId + "/submissions")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value("A submission with this idempotency key already exists"));
    }

    // ── Progress endpoint ────────

    @Test
    void getProgressReturnsBaseProgressList() throws Exception {
        UUID gameId = UUID.randomUUID();
        UUID baseId = UUID.randomUUID();

        // P1 Phase 4 W4: the progress row carries challengeTitle (shown
        // to the player on the map and base list) instead of baseName
        // (operator-only setup metadata). The last two assertions are
        // the W4 privacy guardrail.
        BaseProgressResponse progress = new BaseProgressResponse(
                baseId,
                "Find the tree",
                47.3769,
                8.5417,
                true,
                "completed",
                Instant.parse("2025-03-01T09:15:00Z"),
                UUID.randomUUID(),
                "approved");

        when(playerService.getProgress(eq(gameId), any(Player.class)))
                .thenReturn(List.of(progress));

        mockMvc.perform(get("/api/player/games/" + gameId + "/progress"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].baseId").value(baseId.toString()))
                .andExpect(jsonPath("$[0].challengeTitle").value("Find the tree"))
                .andExpect(jsonPath("$[0].status").value("completed"))
                .andExpect(jsonPath("$[0].submissionStatus").value("approved"))
                .andExpect(jsonPath("$[0].nfcLinked").value(true))
                .andExpect(jsonPath("$[0].lat").value(47.3769))
                .andExpect(jsonPath("$[0].lng").value(8.5417))
                .andExpect(jsonPath("$[0].baseName").doesNotExist())
                .andExpect(jsonPath("$[0].name").doesNotExist());
    }

    @Test
    void getProgressReturnsNullChallengeTitleWhenNoChallengeAssigned() throws Exception {
        UUID gameId = UUID.randomUUID();
        UUID baseId = UUID.randomUUID();

        // P1 Phase 4 W4: challengeTitle is nullable — it is null when
        // no challenge is assigned for this (team, base) pair (e.g. a
        // hidden base that is a check-in-only unlock target, or a base
        // whose assignment was cleared by the operator). The player UI
        // must tolerate a missing title.
        BaseProgressResponse progress = new BaseProgressResponse(
                baseId,
                null,
                47.3769,
                8.5417,
                true,
                "not_visited",
                null,
                null,
                null);

        when(playerService.getProgress(eq(gameId), any(Player.class)))
                .thenReturn(List.of(progress));

        mockMvc.perform(get("/api/player/games/" + gameId + "/progress"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].baseId").value(baseId.toString()))
                .andExpect(jsonPath("$[0].challengeTitle").value(org.hamcrest.Matchers.nullValue()))
                .andExpect(jsonPath("$[0].baseName").doesNotExist());
    }

    @Test
    void getProgressForUnknownGameReturns404() throws Exception {
        UUID unknownGameId = UUID.randomUUID();

        when(playerService.getProgress(eq(unknownGameId), any(Player.class)))
                .thenThrow(new ResourceNotFoundException("Game not found: " + unknownGameId));

        mockMvc.perform(get("/api/player/games/" + unknownGameId + "/progress"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.message").value("Game not found: " + unknownGameId));
    }

    @Test
    void getProgressPassesCorrectPlayerToService() throws Exception {
        UUID gameId = UUID.randomUUID();

        when(playerService.getProgress(eq(gameId), eq(testPlayer))).thenReturn(List.of());

        mockMvc.perform(get("/api/player/games/" + gameId + "/progress"))
                .andExpect(status().isOk());

        verify(playerService).getProgress(eq(gameId), eq(testPlayer));
    }

    // ── P1 Phase 4 W2: operator notes privacy contract ────────────────
    //
    // These tests are the non-negotiable part of the operator-only
    // challenge notes feature. If any of them fail, the feature has
    // leaked operator-only data into a player-facing response and the
    // regression MUST be fixed before merging.

    @Test
    void getGameDataReturnsPlayerChallengeResponseWithoutOperatorNotesField() throws Exception {
        UUID gameId = UUID.randomUUID();
        UUID challengeId = UUID.randomUUID();

        // PlayerChallengeResponse is structurally incapable of carrying
        // operatorNotes — the field does not exist on the DTO. This
        // guarantees at the type level that PlayerService cannot leak
        // the operator notes into this endpoint's response. The test
        // below additionally asserts at the JSON layer that the field
        // never appears in the serialized body, so a future regression
        // that reintroduces ChallengeResponse into GameDataResponse
        // would fail loudly.
        PlayerChallengeResponse safeChallenge = new PlayerChallengeResponse(
                challengeId, gameId, "Find the tree",
                "Locate the oldest tree in the grove",
                "Full instructions here", "Well done!", "text", false,
                false, false, null, null
        );

        GameDataResponse response = new GameDataResponse(
                "live",
                "CHECK_IN",
                List.of(),
                List.of(safeChallenge),
                List.of(),
                List.of());

        when(playerService.getGameData(eq(gameId), any(Player.class))).thenReturn(response);

        mockMvc.perform(get("/api/player/games/" + gameId + "/data"))
                .andExpect(status().isOk())
                // Field-level guardrail: no `operatorNotes` anywhere in the
                // challenges array. A regression that reintroduces the
                // operator-facing ChallengeResponse here would surface as
                // a Jackson-serialized `operatorNotes` key and fail this
                // assertion.
                .andExpect(jsonPath("$.challenges[0].title").value("Find the tree"))
                .andExpect(jsonPath("$.challenges[0].operatorNotes").doesNotExist())
                // Belt-and-braces: correctAnswer must also be absent from
                // the player view.
                .andExpect(jsonPath("$.challenges[0].correctAnswer").doesNotExist());
    }

    @Test
    void getGameDataResponseStringDoesNotContainOperatorNotesKeyAnywhere() throws Exception {
        UUID gameId = UUID.randomUUID();
        UUID challengeId = UUID.randomUUID();

        PlayerChallengeResponse safeChallenge = new PlayerChallengeResponse(
                challengeId, gameId, "Find the tree", "desc",
                "content", "done", "text", false,
                false, false, null, null
        );

        GameDataResponse response = new GameDataResponse(
                "live",
                "CHECK_IN",
                List.of(),
                List.of(safeChallenge),
                List.of(),
                List.of());

        when(playerService.getGameData(eq(gameId), any(Player.class))).thenReturn(response);

        String body = mockMvc.perform(get("/api/player/games/" + gameId + "/data"))
                .andExpect(status().isOk())
                .andReturn()
                .getResponse()
                .getContentAsString();

        // Absolute, case-insensitive substring check on the entire body:
        // no variant of "operatorNotes" is allowed anywhere in the
        // player-facing JSON, at any nesting depth. This survives future
        // DTO restructuring that might add new nested fields.
        assertThat(body.toLowerCase()).doesNotContain("operatornotes");
    }

    // ── P1 Phase 4 W3: operator-only base/challenge tags & color ─────
    //
    // These tests are the non-negotiable part of the operator-only
    // base/challenge tags and color feature. If any of them fail, the
    // feature has leaked operator-only setup metadata into a
    // player-facing response and the regression MUST be fixed before
    // merging. Mirrors the W2 operatorNotes pattern.

    @Test
    void getGameDataResponseDoesNotLeakBaseTagsOrColor() throws Exception {
        UUID gameId = UUID.randomUUID();
        UUID baseId = UUID.randomUUID();
        UUID challengeId = UUID.randomUUID();

        // PlayerBaseResponse is structurally incapable of carrying the
        // operator-only `tags` and `color` fields — they do not exist on
        // the DTO. This guarantees at the type level that PlayerService
        // cannot leak setup-organization metadata into this endpoint's
        // response. The test below additionally asserts at the JSON layer
        // that the fields never appear in the serialized body, so a
        // future regression that reintroduces BaseResponse into
        // GameDataResponse would fail loudly.
        PlayerBaseResponse safeBase = new PlayerBaseResponse(
                baseId,
                gameId,
                47.3769,
                8.5417,
                true,
                false,
                challengeId
        );

        PlayerChallengeResponse safeChallenge = new PlayerChallengeResponse(
                challengeId, gameId, "Find the tree", "Locate the oldest tree",
                "Full instructions", "Well done!", "text", false,
                false, false, null, null
        );

        GameDataResponse response = new GameDataResponse(
                "live",
                "CHECK_IN",
                List.of(safeBase),
                List.of(safeChallenge),
                List.of(),
                List.of());

        when(playerService.getGameData(eq(gameId), any(Player.class))).thenReturn(response);

        mockMvc.perform(get("/api/player/games/" + gameId + "/data"))
                .andExpect(status().isOk())
                // Field-level guardrails: no `tags` or `color` anywhere in
                // the bases or challenges arrays. A regression that
                // reintroduces the operator-facing BaseResponse /
                // ChallengeResponse here would surface as Jackson-serialized
                // keys and fail these assertions.
                .andExpect(jsonPath("$.bases[0].id").value(baseId.toString()))
                .andExpect(jsonPath("$.bases[0].tags").doesNotExist())
                .andExpect(jsonPath("$.bases[0].color").doesNotExist())
                .andExpect(jsonPath("$.challenges[0].title").value("Find the tree"))
                .andExpect(jsonPath("$.challenges[0].tags").doesNotExist())
                .andExpect(jsonPath("$.challenges[0].color").doesNotExist());
    }

    @Test
    void getGameDataResponseStringDoesNotContainTagsOrColorAtAnyDepth() throws Exception {
        UUID gameId = UUID.randomUUID();
        UUID baseId = UUID.randomUUID();
        UUID challengeId = UUID.randomUUID();

        PlayerBaseResponse safeBase = new PlayerBaseResponse(
                baseId,
                gameId,
                47.3769,
                8.5417,
                false,
                false,
                null
        );

        PlayerChallengeResponse safeChallenge = new PlayerChallengeResponse(
                challengeId, gameId, "Find the tree", "desc",
                "content", "done", "text", false,
                false, false, null, null
        );

        GameDataResponse response = new GameDataResponse(
                "live",
                "CHECK_IN",
                List.of(safeBase),
                List.of(safeChallenge),
                List.of(),
                List.of());

        when(playerService.getGameData(eq(gameId), any(Player.class))).thenReturn(response);

        String body = mockMvc.perform(get("/api/player/games/" + gameId + "/data"))
                .andExpect(status().isOk())
                .andReturn()
                .getResponse()
                .getContentAsString();

        // Absolute, case-insensitive substring check on the entire body:
        // no variant of "tags" or "color" is allowed anywhere in the
        // player-facing JSON, at any nesting depth. This survives future
        // DTO restructuring that might add new nested fields.
        //
        // Note: this is safe because none of the player-facing DTOs in
        // GameDataResponse (PlayerBaseResponse, PlayerChallengeResponse,
        // AssignmentResponse, BaseProgressResponse) carry any field named
        // `tags` or `color`. A regression that reintroduces either would
        // fail here.
        String lowered = body.toLowerCase();
        assertThat(lowered).doesNotContain("\"tags\"");
        assertThat(lowered).doesNotContain("\"color\"");
    }

    // ── P1 Phase 4 W4: player-facing naming contract ────────────────
    //
    // These tests are the non-negotiable part of the W4 naming contract.
    // Players in PointFinder see challenge titles, not base names —
    // base names are operator-oriented setup metadata and MUST NOT
    // appear on any player-facing endpoint. If any of these tests fail,
    // the feature has leaked operator setup labels into a player
    // response and the regression MUST be fixed before merging. Mirrors
    // the W2 operatorNotes and W3 tags/color patterns.

    @Test
    void getGameDataResponseDoesNotLeakBaseName() throws Exception {
        UUID gameId = UUID.randomUUID();
        UUID baseId = UUID.randomUUID();
        UUID challengeId = UUID.randomUUID();

        // PlayerBaseResponse is structurally incapable of carrying the
        // operator-only `name` field — it does not exist on the DTO.
        // This guarantees at the type level that PlayerService cannot
        // leak base names into this endpoint's response. The test
        // below additionally asserts at the JSON layer that the field
        // never appears in the serialized body, so a future regression
        // that reintroduces BaseResponse into GameDataResponse would
        // fail loudly.
        PlayerBaseResponse safeBase = new PlayerBaseResponse(
                baseId,
                gameId,
                47.3769,
                8.5417,
                true,
                false,
                challengeId
        );

        // Player-facing progress rows carry challengeTitle, not
        // baseName. The progress list below is what the player sees on
        // the map and base list.
        BaseProgressResponse safeProgress = new BaseProgressResponse(
                baseId,
                "Find the tree",
                47.3769,
                8.5417,
                true,
                "not_visited",
                null,
                challengeId,
                null);

        PlayerChallengeResponse safeChallenge = new PlayerChallengeResponse(
                challengeId, gameId, "Find the tree", "Locate the oldest tree",
                "Full instructions", "Well done!", "text", false,
                false, false, null, null
        );

        GameDataResponse response = new GameDataResponse(
                "live",
                "CHECK_IN",
                List.of(safeBase),
                List.of(safeChallenge),
                List.of(),
                List.of(safeProgress));

        when(playerService.getGameData(eq(gameId), any(Player.class))).thenReturn(response);

        mockMvc.perform(get("/api/player/games/" + gameId + "/data"))
                .andExpect(status().isOk())
                // Field-level guardrails: no `name` or `baseName`
                // anywhere in the bases or progress arrays. A regression
                // that reintroduces the operator-facing BaseResponse
                // here, or that adds `baseName` back to
                // BaseProgressResponse, would surface as a
                // Jackson-serialized key and fail these assertions.
                .andExpect(jsonPath("$.bases[0].id").value(baseId.toString()))
                .andExpect(jsonPath("$.bases[0].name").doesNotExist())
                .andExpect(jsonPath("$.bases[0].baseName").doesNotExist())
                .andExpect(jsonPath("$.bases[0].description").doesNotExist())
                .andExpect(jsonPath("$.progress[0].baseName").doesNotExist())
                .andExpect(jsonPath("$.progress[0].name").doesNotExist())
                .andExpect(jsonPath("$.progress[0].challengeTitle").value("Find the tree"));
    }

    @Test
    void getGameDataResponseStringDoesNotContainBaseNameKey() throws Exception {
        UUID gameId = UUID.randomUUID();
        UUID baseId = UUID.randomUUID();
        UUID challengeId = UUID.randomUUID();

        PlayerBaseResponse safeBase = new PlayerBaseResponse(
                baseId,
                gameId,
                47.3769,
                8.5417,
                true,
                false,
                challengeId
        );

        BaseProgressResponse safeProgress = new BaseProgressResponse(
                baseId,
                "Find the tree",
                47.3769,
                8.5417,
                true,
                "not_visited",
                null,
                challengeId,
                null);

        PlayerChallengeResponse safeChallenge = new PlayerChallengeResponse(
                challengeId, gameId, "Find the tree", "desc",
                "content", "done", "text", false,
                false, false, null, null
        );

        GameDataResponse response = new GameDataResponse(
                "live",
                "CHECK_IN",
                List.of(safeBase),
                List.of(safeChallenge),
                List.of(),
                List.of(safeProgress));

        when(playerService.getGameData(eq(gameId), any(Player.class))).thenReturn(response);

        String body = mockMvc.perform(get("/api/player/games/" + gameId + "/data"))
                .andExpect(status().isOk())
                .andReturn()
                .getResponse()
                .getContentAsString();

        // Absolute, case-insensitive substring check on the entire body:
        // no variant of `"baseName"` is allowed anywhere in the
        // player-facing JSON, at any nesting depth. This survives future
        // DTO restructuring that might add new nested fields.
        //
        // Note: none of the player-facing DTOs in GameDataResponse
        // (PlayerBaseResponse, PlayerChallengeResponse, AssignmentResponse,
        // BaseProgressResponse) carry any field named `baseName` or a
        // top-level `name` on a base. A regression that reintroduces
        // either would fail here. The challenge title still contains
        // the word "name"-less content so the assertion is scoped to the
        // exact JSON key `"basename"` (case-insensitive), not to the
        // substring "name" which appears legitimately in things like
        // player displayName or team name elsewhere in the system.
        String lowered = body.toLowerCase();
        assertThat(lowered).doesNotContain("\"basename\"");
        // A stricter form: the top-level `name` key must not appear on
        // a player base object. We assert it by checking the bases array
        // does not serialize a `"name":` field anywhere. Because the
        // player-facing DTO has no `name` field at all (see
        // PlayerBaseResponse), we can assert its absence at the JSON
        // path level too (done in the sibling test above).
    }
}
