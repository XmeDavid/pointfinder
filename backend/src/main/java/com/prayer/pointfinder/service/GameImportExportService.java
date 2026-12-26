package com.prayer.pointfinder.service;

import com.prayer.pointfinder.dto.export.*;
import com.prayer.pointfinder.dto.request.GameImportRequest;
import com.prayer.pointfinder.dto.response.GameResponse;
import com.prayer.pointfinder.entity.*;
import com.prayer.pointfinder.exception.BadRequestException;
import com.prayer.pointfinder.exception.ConflictException;
import com.prayer.pointfinder.exception.ResourceNotFoundException;
import com.prayer.pointfinder.mapper.GameResponseMapper;
import com.prayer.pointfinder.repository.*;
import com.prayer.pointfinder.security.SecurityUtils;
import com.prayer.pointfinder.util.CodeGenerator;
import com.prayer.pointfinder.util.HtmlSanitizer;
import com.prayer.pointfinder.util.TagPalette;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.format.DateTimeParseException;

import java.time.Instant;
import java.util.*;
import java.util.stream.Collectors;

/**
 * Handles game export and import logic.
 * Extracted from GameService to reduce complexity.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class GameImportExportService {

    private final GameRepository gameRepository;
    private final UserRepository userRepository;
    private final BaseRepository baseRepository;
    private final ChallengeRepository challengeRepository;
    private final TeamRepository teamRepository;
    private final AssignmentRepository assignmentRepository;
    private final TeamVariableRepository teamVariableRepository;
    private final ChallengeTeamVariableRepository challengeTeamVariableRepository;
    private final GameAccessService gameAccessService;
    private final GameTagRepository gameTagRepository;
    private final StageRepository stageRepository;
    private final QuotaService quotaService;
    private final OrganizationService organizationService;
    private final com.prayer.pointfinder.quiz.QuizCatalog quizCatalog;

    @Transactional(readOnly = true)
    public GameExportDto exportGame(UUID gameId) {
        Game game = gameAccessService.getAccessibleGame(gameId);

        List<Base> bases = baseRepository.findByGameId(gameId).stream().sorted(BaseOrderService.ROUTE_ORDER).toList();
        List<Challenge> challenges = challengeRepository.findByGameId(gameId);
        List<Team> teams = teamRepository.findByGameId(gameId);
        List<Assignment> assignments = assignmentRepository.findByGameId(gameId);
        List<TeamVariable> teamVariables = teamVariableRepository.findByGameId(gameId);
        List<ChallengeTeamVariable> challengeTeamVariables = challengeTeamVariableRepository.findByGameId(gameId);
        List<GameTag> gameTags = gameTagRepository.findByGameIdOrderByCreatedAtAsc(gameId);
        List<Stage> stages = stageRepository.findByGameIdOrderByOrderIndexAsc(gameId);

        Map<UUID, String> baseIdMap = new HashMap<>();
        Map<UUID, String> challengeIdMap = new HashMap<>();
        Map<UUID, String> teamIdMap = new HashMap<>();
        Map<UUID, String> stageIdMap = new HashMap<>();

        for (int i = 0; i < bases.size(); i++) {
            baseIdMap.put(bases.get(i).getId(), "base_" + (i + 1));
        }
        for (int i = 0; i < challenges.size(); i++) {
            challengeIdMap.put(challenges.get(i).getId(), "challenge_" + (i + 1));
        }
        for (int i = 0; i < teams.size(); i++) {
            teamIdMap.put(teams.get(i).getId(), "team_" + (i + 1));
        }
        for (int i = 0; i < stages.size(); i++) {
            stageIdMap.put(stages.get(i).getId(), "stage_" + (i + 1));
        }

        GameMetadataDto gameMetadata = GameMetadataDto.builder()
                .name(game.getName())
                .description(game.getDescription())
                .uniformAssignment(game.getUniformAssignment())
                .enforceBaseOrder(Boolean.TRUE.equals(game.getEnforceBaseOrder()))
                .tileSource(game.getTileSource())
                .unlockTrigger(game.getUnlockTrigger() != null ? game.getUnlockTrigger().name() : null)
                .broadcastEnabled(game.getBroadcastEnabled())
                .defaultCheckInMethod(game.getDefaultCheckInMethod() != null
                        ? game.getDefaultCheckInMethod().name() : CheckInMethod.NFC.name())
                .defaultCheckInRadiusM(game.getDefaultCheckInRadiusM() != null
                        ? game.getDefaultCheckInRadiusM() : 15)
                // The live code stays out of the file: whoever receives an export must not be able to watch the game.
                .contentLanguage(game.getContentLanguage())
                .build();

        // Export tag vocabulary
        List<TagExportDto> tagExportDtos = gameTags.stream()
                .map(t -> TagExportDto.builder()
                        .label(t.getLabel())
                        .color(t.getColor())
                        .build())
                .toList();

        // Build label→tag map for resolving base/challenge tagLabels
        Map<UUID, String> tagIdToLabel = gameTags.stream()
                .collect(Collectors.toMap(GameTag::getId, GameTag::getLabel));

        List<BaseExportDto> baseExportDtos = bases.stream()
                .map(base -> {
                    List<String> tagLabels = base.getTags().stream()
                            .map(t -> tagIdToLabel.get(t.getId()))
                            .filter(Objects::nonNull)
                            .sorted()
                            .toList();
                    return BaseExportDto.builder()
                            .tempId(baseIdMap.get(base.getId()))
                            .name(base.getName())
                            .description(base.getDescription())
                            .lat(base.getLat())
                            .lng(base.getLng())
                            .hidden(base.getHidden())
                            .checkInMethod(base.getCheckInMethod() != null
                                    ? base.getCheckInMethod().name() : CheckInMethod.NFC.name())
                            .checkInRadiusM(base.getCheckInRadiusM())
                            .fixedChallengeTempId(base.getFixedChallenge() != null ?
                                    challengeIdMap.get(base.getFixedChallenge().getId()) : null)
                            .tagLabels(tagLabels.isEmpty() ? null : tagLabels)
                            .stageTempId(base.getStageId() != null ?
                                    stageIdMap.get(base.getStageId()) : null)
                            .orderIndex(base.getOrderIndex())
                            .build();
                })
                .toList();

        var quizRefs = quizCatalog.refs(gameId);
        List<String> quizHostChallengeTempIds = challenges.stream().map(Challenge::getId)
                .filter(quizRefs::containsKey).map(challengeIdMap::get).toList();
        List<ChallengeExportDto> challengeExportDtos = challenges.stream()
                .map(challenge -> {
                    List<String> unlocksTempIds = challenge.getUnlocksBases().stream()
                            .map(b -> baseIdMap.get(b.getId()))
                            .filter(Objects::nonNull)
                            .toList();
                    List<String> tagLabels = challenge.getTags().stream()
                            .map(t -> tagIdToLabel.get(t.getId()))
                            .filter(Objects::nonNull)
                            .sorted()
                            .toList();
                    return ChallengeExportDto.builder()
                            .quiz(quizRefs.containsKey(challenge.getId()) ? quizCatalog.portable(gameId,challenge.getId(),baseIdMap) : null)
                            .tempId(challengeIdMap.get(challenge.getId()))
                            .title(challenge.getTitle())
                            .description(challenge.getDescription())
                            .content(challenge.getContent())
                            .completionContent(challenge.getCompletionContent())
                            .answerType(challenge.getAnswerType())
                            .autoValidate(challenge.getAutoValidate())
                            .correctAnswer(challenge.getCorrectAnswer())
                            .choiceOptions(challenge.getChoiceOptions())
                            .points(challenge.getPoints())
                            .locationBound(challenge.getLocationBound())
                            .requirePresenceToSubmit(challenge.getRequirePresenceToSubmit())
                            .unlocksBaseTempIds(unlocksTempIds.isEmpty() ? null : unlocksTempIds)
                            .operatorNotes(challenge.getOperatorNotes())
                            .tagLabels(tagLabels.isEmpty() ? null : tagLabels)
                            .orderIndex(challenge.getOrderIndex())
                            .build();
                })
                .toList();

        List<TeamExportDto> teamExportDtos = teams.stream()
                .map(team -> TeamExportDto.builder()
                        .tempId(teamIdMap.get(team.getId()))
                        .name(team.getName())
                        .color(team.getColor())
                        .maxPlayers(team.getMaxPlayers())
                        .build())
                .toList();

        List<AssignmentExportDto> assignmentExportDtos = assignments.stream()
                .map(assignment -> AssignmentExportDto.builder()
                        .baseTempId(baseIdMap.get(assignment.getBase().getId()))
                        .challengeTempId(challengeIdMap.get(assignment.getChallenge().getId()))
                        .teamTempId(assignment.getTeam() != null ?
                                teamIdMap.get(assignment.getTeam().getId()) : null)
                        .build())
                .toList();

        List<TeamVariableExportDto> teamVariableExportDtos = teamVariables.stream()
                .map(tv -> TeamVariableExportDto.builder()
                        .teamTempId(teamIdMap.get(tv.getTeam().getId()))
                        .variableKey(tv.getVariableKey())
                        .variableValue(tv.getVariableValue())
                        .build())
                .filter(tv -> tv.getTeamTempId() != null)
                .toList();

        List<ChallengeTeamVariableExportDto> challengeTeamVariableExportDtos = challengeTeamVariables.stream()
                .map(ctv -> ChallengeTeamVariableExportDto.builder()
                        .challengeTempId(challengeIdMap.get(ctv.getChallenge().getId()))
                        .teamTempId(teamIdMap.get(ctv.getTeam().getId()))
                        .variableKey(ctv.getVariableKey())
                        .variableValue(ctv.getVariableValue())
                        .build())
                .filter(ctv -> ctv.getChallengeTempId() != null && ctv.getTeamTempId() != null)
                .toList();

        List<StageExportDto> stageExportDtos = stages.stream()
                .map(stage -> StageExportDto.builder()
                        .tempId(stageIdMap.get(stage.getId()))
                        .name(stage.getName())
                        .description(stage.getDescription())
                        .orderIndex(stage.getOrderIndex())
                        .transitionType(stage.getTransitionType().name())
                        .scheduledAt(stage.getScheduledAt() != null ? stage.getScheduledAt().toString() : null)
                        .triggerBaseTempId(stage.getTriggerBaseId() != null ?
                                baseIdMap.get(stage.getTriggerBaseId()) : null)
                        .enforceBaseOrder(Boolean.TRUE.equals(stage.getEnforceBaseOrder()))
                        .build())
                .toList();

        return GameExportDto.builder()
                .exportVersion(quizHostChallengeTempIds.isEmpty() ? "1.0" : "1.1")
                .quizHostChallengeTempIds(quizHostChallengeTempIds.isEmpty() ? null : quizHostChallengeTempIds)
                .exportedAt(Instant.now())
                .game(gameMetadata)
                .bases(baseExportDtos)
                .challenges(challengeExportDtos)
                .assignments(assignmentExportDtos)
                .teams(teamExportDtos)
                .teamVariables(teamVariableExportDtos.isEmpty() ? null : teamVariableExportDtos)
                .challengeTeamVariables(challengeTeamVariableExportDtos.isEmpty() ? null : challengeTeamVariableExportDtos)
                .tags(tagExportDtos.isEmpty() ? null : tagExportDtos)
                .stages(stageExportDtos.isEmpty() ? null : stageExportDtos)
                .build();
    }

    @Transactional(timeout = 60)
    public GameResponse importGame(GameImportRequest request) {
        User currentUser = SecurityUtils.getCurrentUser();
        UUID userId = currentUser.getId();
        currentUser = userRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("User", userId));

        GameExportDto data = request.getGameData();

        validateImportData(data);
        validateImportDates(request);

        Map<String, Challenge> challengeEntityMap = new HashMap<>();
        Map<String, Base> baseEntityMap = new HashMap<>();
        Map<String, Team> teamEntityMap = new HashMap<>();

        Game newGame = Game.builder()
                .name(data.getGame().getName())
                .description(data.getGame().getDescription() != null ? data.getGame().getDescription() : "")
                .startDate(request.getStartDate())
                .endDate(request.getEndDate())
                .uniformAssignment(data.getGame().getUniformAssignment() != null ? data.getGame().getUniformAssignment() : false)
                .enforceBaseOrder(Boolean.TRUE.equals(data.getGame().getEnforceBaseOrder()))
                .tileSource(data.getGame().getTileSource() != null ? data.getGame().getTileSource() : "osm-classic")
                .unlockTrigger(data.getGame().getUnlockTrigger() != null ? UnlockTrigger.valueOf(data.getGame().getUnlockTrigger()) : UnlockTrigger.CHECK_IN)
                .broadcastEnabled(Boolean.TRUE.equals(data.getGame().getBroadcastEnabled()))
                .broadcastCode(Boolean.TRUE.equals(data.getGame().getBroadcastEnabled())
                        ? GameService.generateBroadcastCode(gameRepository) : null)
                // Templates exported before check-in methods existed carry no
                // method at all; those games were NFC-only, so that is the
                // honest default rather than a guess.
                .defaultCheckInMethod(data.getGame().getDefaultCheckInMethod() != null
                        ? CheckInMethod.valueOf(data.getGame().getDefaultCheckInMethod())
                        : CheckInMethod.NFC)
                .defaultCheckInRadiusM(data.getGame().getDefaultCheckInRadiusM() != null
                        ? CheckInVerificationService.clampRadiusM(data.getGame().getDefaultCheckInRadiusM())
                        : 15)
                // A template with an unusable language code imports as unknown rather than failing.
                .contentLanguage(importedContentLanguage(data.getGame().getContentLanguage()))
                .status(GameStatus.setup)
                .createdBy(currentUser)
                .organization(resolveImportOrg(request.getOrgId()))
                .build();
        newGame.getOperators().add(currentUser);
        // An imported file may carry location bases from a plan that had them.
        boolean importsLocation = newGame.getDefaultCheckInMethod() == CheckInMethod.LOCATION
                || data.getBases().stream().anyMatch(b -> CheckInMethod.LOCATION.name().equals(b.getCheckInMethod()));
        if (importsLocation) {
            quotaService.enforceLocationCheckIn(newGame);
        }
        // The whole batch is weighed before anything is written, so an import
        // that does not fit says so once instead of dying halfway through.
        quotaService.enforceImportedBasesLimit(newGame, data.getBases().size());
        newGame = gameRepository.save(newGame);

        // Import tag vocabulary — upsert by label so round-trips are stable
        Map<String, GameTag> importedTagsByLabel = new HashMap<>();
        if (data.getTags() != null) {
            Set<String> usedColors = new HashSet<>();
            for (TagExportDto tagDto : data.getTags()) {
                String label = tagDto.getLabel().trim();
                String color = tagDto.getColor();
                if (color == null || color.isBlank()) {
                    color = TagPalette.nextUnused(usedColors);
                }
                usedColors.add(color);

                GameTag existing = gameTagRepository
                        .findByGameIdAndLabelIgnoreCase(newGame.getId(), label)
                        .orElse(null);
                if (existing == null) {
                    existing = GameTag.builder()
                            .game(newGame)
                            .label(label)
                            .color(color)
                            .build();
                    existing = gameTagRepository.save(existing);
                }
                importedTagsByLabel.put(label.toLowerCase(), existing);
            }
        }

        for (ChallengeExportDto chDto : data.getChallenges()) {
            Challenge challenge = Challenge.builder()
                    .game(newGame)
                    .title(chDto.getTitle())
                    .description(chDto.getDescription() != null ? chDto.getDescription() : "")
                    .content(HtmlSanitizer.sanitize(chDto.getContent() != null ? chDto.getContent() : ""))
                    .completionContent(HtmlSanitizer.sanitize(chDto.getCompletionContent() != null ? chDto.getCompletionContent() : ""))
                    .answerType(chDto.getAnswerType())
                    .autoValidate(chDto.getAutoValidate() != null ? chDto.getAutoValidate() : false)
                    .correctAnswer(chDto.getCorrectAnswer())
                    .choiceOptions(importedOptions(chDto))
                    .points(chDto.getPoints())
                    .locationBound(chDto.getLocationBound() != null ? chDto.getLocationBound() : false)
                    .requirePresenceToSubmit(chDto.getRequirePresenceToSubmit() != null ? chDto.getRequirePresenceToSubmit() : false)
                    .operatorNotes(normalizeOperatorNotes(chDto.getOperatorNotes()))
                    .orderIndex(chDto.getOrderIndex() != null ? chDto.getOrderIndex() : 0)
                    .build();
            challenge = challengeRepository.save(challenge);

            // Link tags by label
            if (chDto.getTagLabels() != null) {
                Set<GameTag> tags = resolveTagsByLabels(chDto.getTagLabels(), importedTagsByLabel, newGame, newGame.getId());
                challenge.setTags(tags);
                challenge = challengeRepository.save(challenge);
            }

            challengeEntityMap.put(chDto.getTempId(), challenge);
        }

        int importedBaseOrder = 0;
        for (BaseExportDto baseDto : data.getBases().stream()
                .sorted(java.util.Comparator.comparing(dto -> dto.getOrderIndex() != null ? dto.getOrderIndex() : 0)).toList()) {
            Challenge fixedChallenge = null;
            if (baseDto.getFixedChallengeTempId() != null) {
                fixedChallenge = challengeEntityMap.get(baseDto.getFixedChallengeTempId());
                if (fixedChallenge == null) {
                    throw new IllegalStateException("Challenge not found");
                }
            }

            Base base = Base.builder()
                    .game(newGame)
                    .name(baseDto.getName())
                    .description(baseDto.getDescription() != null ? baseDto.getDescription() : "")
                    .lat(baseDto.getLat())
                    .lng(baseDto.getLng())
                    .nfcLinked(false)
                    .hidden(baseDto.getHidden() != null ? baseDto.getHidden() : false)
                    .checkInMethod(baseDto.getCheckInMethod() != null
                            ? CheckInMethod.valueOf(baseDto.getCheckInMethod())
                            : CheckInMethod.NFC)
                    .checkInRadiusM(baseDto.getCheckInRadiusM() != null
                            ? CheckInVerificationService.clampRadiusM(baseDto.getCheckInRadiusM())
                            : null)
                    .fixedChallenge(fixedChallenge)
                    .orderIndex(importedBaseOrder++)
                    .build();
            base = baseRepository.save(base);

            // Link tags by label
            if (baseDto.getTagLabels() != null) {
                Set<GameTag> tags = resolveTagsByLabels(baseDto.getTagLabels(), importedTagsByLabel, newGame, newGame.getId());
                base.setTags(tags);
                base = baseRepository.save(base);
            }

            baseEntityMap.put(baseDto.getTempId(), base);
        }

        if (data.getTeams() != null && !data.getTeams().isEmpty()) {
            for (TeamExportDto teamDto : data.getTeams()) {
                String joinCode = generateUniqueJoinCode();
                Team team = Team.builder()
                        .game(newGame)
                        .name(teamDto.getName())
                        .joinCode(joinCode)
                        .color(teamDto.getColor())
                        // Out-of-range limits from a hand-edited file are dropped rather than failing the import.
                        .maxPlayers(teamDto.getMaxPlayers() != null && teamDto.getMaxPlayers() >= 1 && teamDto.getMaxPlayers() <= 500
                                ? teamDto.getMaxPlayers() : null)
                        .build();
                team = teamRepository.save(team);
                teamEntityMap.put(teamDto.getTempId(), team);
            }
        }

        // Import stages (after bases exist so triggerBaseTempId can be resolved)
        Map<String, Stage> stageEntityMap = new HashMap<>();
        if (data.getStages() != null && !data.getStages().isEmpty()) {
            boolean isFirst = true;
            for (StageExportDto stageDto : data.getStages()) {
                UUID triggerBaseId = stageDto.getTriggerBaseTempId() == null ? null
                        : baseEntityMap.get(stageDto.getTriggerBaseTempId()).getId();

                TransitionType transitionType;
                try {
                    transitionType = TransitionType.valueOf(stageDto.getTransitionType());
                } catch (IllegalArgumentException e) {
                    transitionType = TransitionType.manual;
                }

                java.time.OffsetDateTime scheduledAt = null;
                if (stageDto.getScheduledAt() != null && !stageDto.getScheduledAt().isBlank()) {
                    try {
                        scheduledAt = java.time.OffsetDateTime.parse(stageDto.getScheduledAt());
                    } catch (DateTimeParseException e) {
                        // Malformed scheduled-at is recoverable — we leave the field null
                        // and surface the skip in operator logs so the import result can
                        // be audited. Previously this was a silent {@code Exception ignored}
                        // that also masked NPEs and runtime failures.
                        log.warn("[IMPORT] gameId={} stageName='{}' skipping malformed scheduledAt='{}' reason={}",
                                newGame.getId(), stageDto.getName(),
                                stageDto.getScheduledAt(), e.getMessage());
                    }
                }

                Stage stage = Stage.builder()
                        .game(newGame)
                        .name(stageDto.getName())
                        .description(stageDto.getDescription() != null ? stageDto.getDescription() : "")
                        .orderIndex(stageDto.getOrderIndex())
                        .transitionType(transitionType)
                        .scheduledAt(scheduledAt)
                        .triggerBaseId(triggerBaseId)
                        .isActive(isFirst) // first stage is active by default
                        .enforceBaseOrder(Boolean.TRUE.equals(stageDto.getEnforceBaseOrder()))
                        .build();
                stage = stageRepository.save(stage);
                stageEntityMap.put(stageDto.getTempId(), stage);
                isFirst = false;
            }

            // Assign bases to their stages using the stageTempId mapping
            for (BaseExportDto baseDto : data.getBases()) {
                if (baseDto.getStageTempId() != null) {
                    Stage stage = stageEntityMap.get(baseDto.getStageTempId());
                    Base base = baseEntityMap.get(baseDto.getTempId());
                    base.setStageId(stage.getId());
                    baseRepository.save(base);
                }
            }
        }

        Map<String, List<String>> fixedBaseTempIdsByChallengeTempId =
                buildFixedBaseTempIdsByChallenge(data.getBases());

        // Restore unlocks_bases relationships (challenges already created, bases now exist)
        for (ChallengeExportDto chDto : data.getChallenges()) {
            List<String> unlocksTempIds = chDto.getUnlocksBaseTempIds();
            if (unlocksTempIds == null || unlocksTempIds.isEmpty()) {
                continue;
            }

            Challenge challenge = challengeEntityMap.get(chDto.getTempId());
            if (challenge == null) {
                throw new BadRequestException("Invalid unlock relationship for challenge: " + chDto.getTempId());
            }

            if (!Boolean.TRUE.equals(challenge.getLocationBound())) {
                throw new BadRequestException("Challenge " + chDto.getTempId()
                        + " must be location-bound to unlock a base");
            }
            List<String> sourceBaseTempIds = fixedBaseTempIdsByChallengeTempId
                    .getOrDefault(chDto.getTempId(), List.of());
            if (sourceBaseTempIds.isEmpty()) {
                throw new BadRequestException("Challenge " + chDto.getTempId()
                        + " must be fixed to a base to unlock another base");
            }

            Set<Base> unlockTargets = new LinkedHashSet<>();
            for (String unlockTempId : unlocksTempIds) {
                Base targetBase = baseEntityMap.get(unlockTempId);
                if (targetBase == null) {
                    throw new BadRequestException("Invalid unlock relationship for challenge: " + chDto.getTempId());
                }

                if (sourceBaseTempIds.contains(unlockTempId)) {
                    throw new BadRequestException("Challenge " + chDto.getTempId()
                            + " cannot unlock its own fixed base");
                }
                if (!Boolean.TRUE.equals(targetBase.getHidden())) {
                    throw new BadRequestException("Unlock target base must be hidden for challenge: " + chDto.getTempId());
                }

                challengeRepository.findByUnlocksBasesContaining(targetBase.getId()).ifPresent(existing -> {
                    if (!existing.getId().equals(challenge.getId())) {
                        throw new BadRequestException("Multiple challenges cannot unlock the same base: "
                                + unlockTempId);
                    }
                });

                unlockTargets.add(targetBase);
            }

            challenge.getUnlocksBases().addAll(unlockTargets);
            challengeRepository.save(challenge);
        }

        for (AssignmentExportDto assignDto : data.getAssignments()) {
            Base base = baseEntityMap.get(assignDto.getBaseTempId());
            Challenge challenge = challengeEntityMap.get(assignDto.getChallengeTempId());
            Team team = assignDto.getTeamTempId() != null ?
                    teamEntityMap.get(assignDto.getTeamTempId()) : null;

            assignmentRepository.save(Assignment.builder()
                    .game(newGame).base(base).challenge(challenge).team(team).build());
        }

        if (data.getTeamVariables() != null) {
            for (TeamVariableExportDto tvDto : data.getTeamVariables()) {
                Team team = teamEntityMap.get(tvDto.getTeamTempId());
                if (team == null) continue;
                teamVariableRepository.save(TeamVariable.builder()
                        .game(newGame)
                        .team(team)
                        .variableKey(tvDto.getVariableKey())
                        .variableValue(tvDto.getVariableValue() != null ? tvDto.getVariableValue() : "")
                        .build());
            }
        }

        if (data.getChallengeTeamVariables() != null) {
            for (ChallengeTeamVariableExportDto ctvDto : data.getChallengeTeamVariables()) {
                Challenge challenge = challengeEntityMap.get(ctvDto.getChallengeTempId());
                Team team = teamEntityMap.get(ctvDto.getTeamTempId());
                if (challenge == null || team == null) continue;
                challengeTeamVariableRepository.save(ChallengeTeamVariable.builder()
                        .challenge(challenge)
                        .team(team)
                        .variableKey(ctvDto.getVariableKey())
                        .variableValue(ctvDto.getVariableValue() != null ? ctvDto.getVariableValue() : "")
                        .build());
            }
        }

        for (var challenge : data.getChallenges()) {
            var quiz = challenge.getQuiz();
            if (quiz == null) continue;
            if (!baseEntityMap.containsKey(quiz.hostBaseTempId())) throw new BadRequestException("Quiz requires a valid host base");
            assignmentRepository.flush();
            quizCatalog.save(newGame.getId(),baseEntityMap.get(quiz.hostBaseTempId()).getId(),
                    new com.prayer.pointfinder.quiz.QuizTypes.Config(challengeEntityMap.get(challenge.getTempId()).getId(),quiz.minPassMarks(),quiz.questions()),null,"*");
        }
        return toResponse(newGame);
    }

    // ── Validation helpers ───────────────────────────────────────────

    /**
     * Imports into an organization when the caller asked for one and may
     * create games there; null means the personal workspace.
     */
    private Organization resolveImportOrg(UUID orgId) {
        if (orgId == null) return null;
        Organization org = organizationService.findOrgOrThrow(orgId);
        organizationService.ensureCurrentUserHasPermission(orgId, OrgPermission.CREATE_GAMES);
        return org;
    }

    private void validateImportData(GameExportDto data) {
        if (!"1.0".equals(data.getExportVersion()) && !"1.1".equals(data.getExportVersion())) {
            throw new BadRequestException("Unsupported export version: " + data.getExportVersion());
        }
        if (data.getGame() == null) throw new BadRequestException("Game metadata is required");
        if (data.getBases() == null) throw new BadRequestException("Bases data is required");
        if (data.getChallenges() == null) throw new BadRequestException("Challenges data is required");
        Set<String> definedQuizHosts = data.getChallenges().stream().filter(challenge -> challenge.getQuiz() != null)
                .map(ChallengeExportDto::getTempId).collect(Collectors.toSet());
        List<String> expectedQuizHosts = data.getQuizHostChallengeTempIds();
        if ("1.1".equals(data.getExportVersion())) {
            if (definedQuizHosts.isEmpty() || expectedQuizHosts == null || expectedQuizHosts.size() != definedQuizHosts.size()
                    || !definedQuizHosts.equals(new HashSet<>(expectedQuizHosts))) {
                throw new BadRequestException("Export the original game again using a client that preserves quizzes.");
            }
        } else if (!definedQuizHosts.isEmpty() || (expectedQuizHosts != null && !expectedQuizHosts.isEmpty())) {
            throw new BadRequestException("Quiz definitions require export version 1.1");
        }
        if (data.getAssignments() == null) throw new BadRequestException("Assignments data is required");
        if (data.getGame().getName() == null || data.getGame().getName().isBlank()) {
            throw new BadRequestException("Game name is required");
        }

        Set<String> baseTempIds = new HashSet<>();
        Set<String> challengeTempIds = new HashSet<>();
        Set<String> teamTempIds = new HashSet<>();

        for (int i = 0; i < data.getBases().size(); i++) {
            BaseExportDto base = data.getBases().get(i);
            String fp = "bases[" + i + "]";
            requireNotBlank(base.getTempId(), fp + ".tempId");
            requireNotBlank(base.getName(), fp + ".name");
            requireNotNull(base.getLat(), fp + ".lat");
            requireNotNull(base.getLng(), fp + ".lng");
            if (base.getFixedChallengeTempId() != null && base.getFixedChallengeTempId().isBlank()) {
                throw new BadRequestException(fp + ".fixedChallengeTempId cannot be blank");
            }
            if (!baseTempIds.add(base.getTempId())) {
                throw new BadRequestException("Duplicate base tempId: " + base.getTempId());
            }
        }

        for (int i = 0; i < data.getChallenges().size(); i++) {
            ChallengeExportDto ch = data.getChallenges().get(i);
            String fp = "challenges[" + i + "]";
            requireNotBlank(ch.getTempId(), fp + ".tempId");
            requireNotBlank(ch.getTitle(), fp + ".title");
            requireNotNull(ch.getAnswerType(), fp + ".answerType");
            requireNotNull(ch.getPoints(), fp + ".points");
            if (ch.getPoints() < 0) {
                throw new BadRequestException(fp + ".points must be greater than or equal to 0");
            }
            if (ch.getUnlocksBaseTempIds() != null) {
                for (int j = 0; j < ch.getUnlocksBaseTempIds().size(); j++) {
                    String tempId = ch.getUnlocksBaseTempIds().get(j);
                    if (tempId == null || tempId.isBlank()) {
                        throw new BadRequestException(fp + ".unlocksBaseTempIds[" + j + "] cannot be blank");
                    }
                }
            }
            if (!challengeTempIds.add(ch.getTempId())) {
                throw new BadRequestException("Duplicate challenge tempId: " + ch.getTempId());
            }
        }

        if (data.getTeams() != null) {
            for (int i = 0; i < data.getTeams().size(); i++) {
                TeamExportDto team = data.getTeams().get(i);
                String fp = "teams[" + i + "]";
                requireNotBlank(team.getTempId(), fp + ".tempId");
                requireNotBlank(team.getName(), fp + ".name");
                requireNotBlank(team.getColor(), fp + ".color");
                if (team.getColor().length() > 7) {
                    throw new BadRequestException(fp + ".color must be at most 7 characters");
                }
                if (!teamTempIds.add(team.getTempId())) {
                    throw new BadRequestException("Duplicate team tempId: " + team.getTempId());
                }
            }
        }

        for (int i = 0; i < data.getAssignments().size(); i++) {
            AssignmentExportDto a = data.getAssignments().get(i);
            String fp = "assignments[" + i + "]";
            requireNotBlank(a.getBaseTempId(), fp + ".baseTempId");
            requireNotBlank(a.getChallengeTempId(), fp + ".challengeTempId");
            if (a.getTeamTempId() != null && a.getTeamTempId().isBlank()) {
                throw new BadRequestException(fp + ".teamTempId cannot be blank");
            }
            if (!baseTempIds.contains(a.getBaseTempId())) {
                throw new BadRequestException("Assignment references non-existent base: " + a.getBaseTempId());
            }
            if (!challengeTempIds.contains(a.getChallengeTempId())) {
                throw new BadRequestException("Assignment references non-existent challenge: " + a.getChallengeTempId());
            }
            if (a.getTeamTempId() != null && !teamTempIds.contains(a.getTeamTempId())) {
                throw new BadRequestException("Assignment references non-existent team: " + a.getTeamTempId());
            }
        }

        validateImportAssignmentConflicts(data.getAssignments());

        Set<String> stageTempIds = new HashSet<>();
        if (data.getStages() != null) {
            for (StageExportDto stage : data.getStages()) {
                requireNotNull(stage, "stage");
                requireNotBlank(stage.getTempId(), "stage.tempId");
                if (!stageTempIds.add(stage.getTempId())) throw new BadRequestException("Duplicate stage tempId");
                if (stage.getTriggerBaseTempId() != null && !baseTempIds.contains(stage.getTriggerBaseTempId())) {
                    throw new BadRequestException("Stage references non-existent trigger base");
                }
            }
        }
        for (int i = 0; i < data.getBases().size(); i++) {
            BaseExportDto base = data.getBases().get(i);
            if (base.getStageTempId() != null && !stageTempIds.contains(base.getStageTempId())) {
                throw new BadRequestException("Base references non-existent stage");
            }
            if (base.getFixedChallengeTempId() != null &&
                    !challengeTempIds.contains(base.getFixedChallengeTempId())) {
                throw new BadRequestException("Base at index " + i
                        + " references non-existent fixed challenge: " + base.getFixedChallengeTempId());
            }
        }

        for (int i = 0; i < data.getChallenges().size(); i++) {
            ChallengeExportDto ch = data.getChallenges().get(i);
            if (ch.getUnlocksBaseTempIds() != null) {
                for (String unlockTempId : ch.getUnlocksBaseTempIds()) {
                    if (!baseTempIds.contains(unlockTempId)) {
                        throw new BadRequestException("Challenge at index " + i
                                + " references non-existent unlock base: " + unlockTempId);
                    }
                }
            }
        }

        if (data.getTeamVariables() != null) {
            for (int i = 0; i < data.getTeamVariables().size(); i++) {
                TeamVariableExportDto tv = data.getTeamVariables().get(i);
                String fp = "teamVariables[" + i + "]";
                requireNotBlank(tv.getTeamTempId(), fp + ".teamTempId");
                requireNotBlank(tv.getVariableKey(), fp + ".variableKey");
                if (!teamTempIds.contains(tv.getTeamTempId())) {
                    throw new BadRequestException(fp + " references non-existent team: " + tv.getTeamTempId());
                }
            }
        }

        if (data.getChallengeTeamVariables() != null) {
            for (int i = 0; i < data.getChallengeTeamVariables().size(); i++) {
                ChallengeTeamVariableExportDto ctv = data.getChallengeTeamVariables().get(i);
                String fp = "challengeTeamVariables[" + i + "]";
                requireNotBlank(ctv.getChallengeTempId(), fp + ".challengeTempId");
                requireNotBlank(ctv.getTeamTempId(), fp + ".teamTempId");
                requireNotBlank(ctv.getVariableKey(), fp + ".variableKey");
                if (!challengeTempIds.contains(ctv.getChallengeTempId())) {
                    throw new BadRequestException(fp + " references non-existent challenge: " + ctv.getChallengeTempId());
                }
                if (!teamTempIds.contains(ctv.getTeamTempId())) {
                    throw new BadRequestException(fp + " references non-existent team: " + ctv.getTeamTempId());
                }
            }
        }

        Map<String, BaseExportDto> baseByTempId = data.getBases().stream()
                .collect(Collectors.toMap(BaseExportDto::getTempId, b -> b));
        Map<String, List<String>> fixedBaseTempIdsByChallengeTempId =
                buildFixedBaseTempIdsByChallenge(data.getBases());
        Set<String> seenUnlockTargetBaseTempIds = new HashSet<>();

        for (int i = 0; i < data.getChallenges().size(); i++) {
            ChallengeExportDto challenge = data.getChallenges().get(i);
            List<String> unlocksTempIds = challenge.getUnlocksBaseTempIds();
            if (unlocksTempIds == null || unlocksTempIds.isEmpty()) {
                continue;
            }

            if (!Boolean.TRUE.equals(challenge.getLocationBound())) {
                throw new BadRequestException("Challenge at index " + i
                        + " must be locationBound=true when unlocksBaseTempIds is set");
            }

            List<String> sourceBaseTempIds = fixedBaseTempIdsByChallengeTempId
                    .getOrDefault(challenge.getTempId(), List.of());
            if (sourceBaseTempIds.isEmpty()) {
                throw new BadRequestException("Challenge at index " + i
                        + " must be fixed to a base when unlocksBaseTempIds is set");
            }

            for (String unlockTempId : unlocksTempIds) {
                if (sourceBaseTempIds.contains(unlockTempId)) {
                    throw new BadRequestException("Challenge at index " + i
                            + " cannot unlock its own fixed base: " + unlockTempId);
                }

                BaseExportDto targetBase = baseByTempId.get(unlockTempId);
                if (targetBase == null || !Boolean.TRUE.equals(targetBase.getHidden())) {
                    throw new BadRequestException("Challenge at index " + i
                            + " must reference a hidden base as unlock target: " + unlockTempId);
                }
                if (!seenUnlockTargetBaseTempIds.add(unlockTempId)) {
                    throw new BadRequestException("Multiple challenges cannot unlock the same base: " + unlockTempId);
                }
            }
        }
    }

    private void validateImportDates(GameImportRequest request) {
        if (request.getStartDate() != null && request.getEndDate() != null
                && request.getEndDate().isBefore(request.getStartDate())) {
            throw new BadRequestException("End date must be after start date");
        }
    }

    private void validateImportAssignmentConflicts(List<AssignmentExportDto> assignments) {
        Set<String> seenTeamSpecific = new HashSet<>();
        Set<String> basesWithAllTeams = new HashSet<>();
        Set<String> basesWithTeamSpecific = new HashSet<>();

        for (AssignmentExportDto assignment : assignments) {
            String baseTempId = assignment.getBaseTempId();
            String teamTempId = assignment.getTeamTempId();

            if (teamTempId == null) {
                if (basesWithTeamSpecific.contains(baseTempId)) {
                    throw new ConflictException("Cannot mix 'All Teams' and team-specific assignments for base: " + baseTempId);
                }
                if (!basesWithAllTeams.add(baseTempId)) {
                    throw new ConflictException("Duplicate 'All Teams' assignment for base: " + baseTempId);
                }
                continue;
            }

            if (basesWithAllTeams.contains(baseTempId)) {
                throw new ConflictException("Cannot mix team-specific and 'All Teams' assignments for base: " + baseTempId);
            }

            String key = baseTempId + ":" + teamTempId;
            if (!seenTeamSpecific.add(key)) {
                throw new ConflictException("Duplicate assignment for base/team: " + key);
            }
            basesWithTeamSpecific.add(baseTempId);
        }
    }

    private Map<String, List<String>> buildFixedBaseTempIdsByChallenge(List<BaseExportDto> baseDtos) {
        Map<String, List<String>> fixedBaseTempIdsByChallengeTempId = new HashMap<>();
        for (BaseExportDto baseDto : baseDtos) {
            if (baseDto.getFixedChallengeTempId() != null) {
                fixedBaseTempIdsByChallengeTempId
                        .computeIfAbsent(baseDto.getFixedChallengeTempId(), ignored -> new ArrayList<>())
                        .add(baseDto.getTempId());
            }
        }
        return fixedBaseTempIdsByChallengeTempId;
    }

    // ── Utility helpers ──────────────────────────────────────────────

    private GameResponse toResponse(Game game) {
        return GameResponseMapper.toResponse(game, quotaService.effectiveLocationCheckInAllowed(game));
    }

    private String generateUniqueJoinCode() {
        for (int attempt = 0; attempt < 100; attempt++) {
            String code = CodeGenerator.generate(6, CodeGenerator.FULL_ALPHANUMERIC);
            if (teamRepository.findByJoinCode(code).isEmpty()) {
                return code;
            }
        }
        throw new IllegalStateException("Unable to generate unique join code");
    }

    private void requireNotBlank(String value, String fieldName) {
        if (value == null || value.isBlank()) {
            throw new BadRequestException(fieldName + " is required");
        }
    }

    private void requireNotNull(Object value, String fieldName) {
        if (value == null) {
            throw new BadRequestException(fieldName + " is required");
        }
    }

    /**
     * Collapses null/blank operator notes to {@code null}.
     */
    private String normalizeOperatorNotes(String raw) {
        if (raw == null) {
            return null;
        }
        String trimmed = raw.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    /**
     * Resolves tag labels to GameTag entities from the imported tag map,
     * creating missing tags on the fly with a palette color.
     */
    private Set<GameTag> resolveTagsByLabels(
            List<String> tagLabels,
            Map<String, GameTag> importedTagsByLabel,
            Game game,
            UUID gameId) {
        if (tagLabels == null || tagLabels.isEmpty()) {
            return new HashSet<>();
        }
        Set<GameTag> result = new HashSet<>();
        for (String label : tagLabels) {
            String normalizedLabel = label.trim().toLowerCase();
            GameTag tag = importedTagsByLabel.get(normalizedLabel);
            if (tag == null) {
                // Tag referenced by base/challenge but not in exported vocabulary —
                // create it with a palette color (defensive import handling)
                Set<String> usedColors = importedTagsByLabel.values().stream()
                        .map(GameTag::getColor)
                        .collect(Collectors.toSet());
                tag = GameTag.builder()
                        .game(game)
                        .label(label.trim())
                        .color(TagPalette.nextUnused(usedColors))
                        .build();
                tag = gameTagRepository.save(tag);
                importedTagsByLabel.put(normalizedLabel, tag);
            }
            result.add(tag);
        }
        return result;
    }

    private static String importedContentLanguage(String raw) {
        try {
            return GameService.normalizeContentLanguage(raw);
        } catch (BadRequestException ex) {
            return null;
        }
    }

    /** OW-34: a template's options go through the same rules as the editor, so a broken template fails loudly. */
    private static java.util.List<com.prayer.pointfinder.entity.ChoiceOption> importedOptions(ChallengeExportDto chDto) {
        if (!ChoiceGrading.isChoice(chDto.getAnswerType())) return null;
        java.util.List<com.prayer.pointfinder.dto.request.ChoiceOptionRequest> raw = chDto.getChoiceOptions() == null ? null
                : chDto.getChoiceOptions().stream().map(o -> {
                    var r = new com.prayer.pointfinder.dto.request.ChoiceOptionRequest();
                    r.setId(o.getId()); r.setText(o.getText()); r.setCorrect(o.isCorrect());
                    return r;
                }).toList();
        return ChoiceGrading.normalizeOptions(chDto.getAnswerType(), raw);
    }
}
