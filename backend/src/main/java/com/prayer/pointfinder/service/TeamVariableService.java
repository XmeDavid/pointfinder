package com.prayer.pointfinder.service;

import com.prayer.pointfinder.dto.request.TeamVariablesBulkRequest;
import com.prayer.pointfinder.dto.response.TeamVariablesResponse;
import com.prayer.pointfinder.dto.response.GameReadinessResponse.Code;
import com.prayer.pointfinder.dto.response.GameReadinessResponse.Issue;
import com.prayer.pointfinder.dto.response.VariableCompletenessResponse;
import com.prayer.pointfinder.entity.*;
import com.prayer.pointfinder.exception.BadRequestException;
import com.prayer.pointfinder.exception.ResourceNotFoundException;
import com.prayer.pointfinder.repository.ChallengeRepository;
import com.prayer.pointfinder.repository.ChallengeTeamVariableRepository;
import com.prayer.pointfinder.repository.TeamRepository;
import com.prayer.pointfinder.repository.TeamVariableRepository;
import com.prayer.pointfinder.websocket.GameEventBroadcaster;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class TeamVariableService {

    private final TeamVariableRepository teamVariableRepository;
    private final ChallengeTeamVariableRepository challengeTeamVariableRepository;
    private final TeamRepository teamRepository;
    private final ChallengeRepository challengeRepository;
    private final GameAccessService gameAccessService;
    private final GameEventBroadcaster eventBroadcaster;

    // ── Game-level variables ──

    @Transactional(readOnly = true)
    public TeamVariablesResponse getGameVariables(UUID gameId) {
        gameAccessService.ensureCurrentUserCanAccessGame(gameId);
        List<TeamVariable> all = teamVariableRepository.findByGameId(gameId);
        return groupGameVariables(all);
    }

    @Transactional(timeout = 10)
    public TeamVariablesResponse saveGameVariables(UUID gameId, TeamVariablesBulkRequest request) {
        Game game = gameAccessService.getAccessibleGameForEdit(gameId);
        List<Team> teams = teamRepository.findByGameId(gameId);
        Map<UUID, Team> teamMap = teams.stream()
                .collect(Collectors.toMap(Team::getId, t -> t));

        teamVariableRepository.deleteByGameId(gameId);
        teamVariableRepository.flush();

        List<TeamVariable> newVars = new ArrayList<>();
        for (TeamVariablesBulkRequest.TeamVariableEntry entry : request.getVariables()) {
            validateVariableKey(entry.getKey());
            for (Map.Entry<UUID, String> tv : entry.getTeamValues().entrySet()) {
                Team team = teamMap.get(tv.getKey());
                if (team == null) throw new BadRequestException("Team not found: " + tv.getKey());
                newVars.add(TeamVariable.builder()
                        .game(game)
                        .team(team)
                        .variableKey(entry.getKey())
                        .variableValue(tv.getValue() != null ? tv.getValue() : "")
                        .build());
            }
        }
        teamVariableRepository.saveAll(newVars);

        eventBroadcaster.broadcastGameConfig(gameId, "variables", "updated");
        return getGameVariables(gameId);
    }

    // ── Challenge-level variables ──

    @Transactional(readOnly = true)
    public TeamVariablesResponse getChallengeVariables(UUID gameId, UUID challengeId) {
        gameAccessService.ensureCurrentUserCanAccessGame(gameId);
        Challenge challenge = challengeRepository.findById(challengeId)
                .orElseThrow(() -> new ResourceNotFoundException("Challenge", challengeId));
        ensureChallengeBelongsToGame(challenge, gameId);

        List<ChallengeTeamVariable> all = challengeTeamVariableRepository.findByChallengeId(challengeId);
        return groupChallengeVariables(all);
    }

    @Transactional(timeout = 10)
    public TeamVariablesResponse saveChallengeVariables(UUID gameId, UUID challengeId,
                                                         TeamVariablesBulkRequest request) {
        gameAccessService.getAccessibleGameForEdit(gameId);
        Challenge challenge = challengeRepository.findById(challengeId)
                .orElseThrow(() -> new ResourceNotFoundException("Challenge", challengeId));
        ensureChallengeBelongsToGame(challenge, gameId);

        List<Team> teams = teamRepository.findByGameId(gameId);
        Map<UUID, Team> teamMap = teams.stream()
                .collect(Collectors.toMap(Team::getId, t -> t));

        challengeTeamVariableRepository.deleteByChallengeId(challengeId);
        challengeTeamVariableRepository.flush();

        List<ChallengeTeamVariable> newVars = new ArrayList<>();
        for (TeamVariablesBulkRequest.TeamVariableEntry entry : request.getVariables()) {
            validateVariableKey(entry.getKey());
            for (Map.Entry<UUID, String> tv : entry.getTeamValues().entrySet()) {
                Team team = teamMap.get(tv.getKey());
                if (team == null) throw new BadRequestException("Team not found: " + tv.getKey());
                newVars.add(ChallengeTeamVariable.builder()
                        .challenge(challenge)
                        .team(team)
                        .variableKey(entry.getKey())
                        .variableValue(tv.getValue() != null ? tv.getValue() : "")
                        .build());
            }
        }
        challengeTeamVariableRepository.saveAll(newVars);

        eventBroadcaster.broadcastGameConfig(gameId, "variables", "updated");
        return getChallengeVariables(gameId, challengeId);
    }

    // ── Completeness validation ──

    @Transactional(readOnly = true)
    public VariableCompletenessResponse checkCompleteness(UUID gameId) {
        gameAccessService.ensureCurrentUserCanAccessGame(gameId);
        List<String> errors = validateVariableCompleteness(gameId);
        return new VariableCompletenessResponse(errors.isEmpty(), errors);
    }

    public List<String> validateVariableCompleteness(UUID gameId) {
        return variableIssues(gameId, teamRepository.findByGameId(gameId), challengeRepository.findByGameId(gameId))
                .stream().map(Issue::message).toList();
    }

    List<Issue> variableIssues(UUID gameId, List<Team> teams, List<Challenge> challenges) {
        if (teams.isEmpty()) return List.of();
        Map<String, Map<UUID, Boolean>> gameValues = new TreeMap<>();
        Map<UUID, Map<String, Map<UUID, Boolean>>> challengeValues = new TreeMap<>();
        for (TeamVariable value : teamVariableRepository.findByGameId(gameId)) {
            recordValue(gameValues, value.getVariableKey(), value.getTeam(), value.getVariableValue());
        }
        for (ChallengeTeamVariable value : challengeTeamVariableRepository.findByGameId(gameId)) {
            var keys = challengeValues.computeIfAbsent(value.getChallenge().getId(), unused -> new TreeMap<>());
            recordValue(keys, value.getVariableKey(), value.getTeam(), value.getVariableValue());
        }
        List<Issue> issues = new ArrayList<>();
        gameValues.forEach((key, filled) -> {
            var missing = teams.stream().filter(team -> !filled.getOrDefault(team.getId(), false)).toList();
            if (!missing.isEmpty()) issues.add(new Issue(Code.gameVariable, missing.getFirst().getId(), Map.of("variable", key),
                    "Game variable '%s' missing for %d team(s)".formatted(key, missing.size()), filled.size() >= teams.size()));
        });
        var titles = challenges.stream().collect(Collectors.toMap(Challenge::getId, Challenge::getTitle));
        challengeValues.forEach((id, keys) -> keys.forEach((key, filled) -> {
            long missing = teams.stream().filter(team -> !filled.getOrDefault(team.getId(), false)).count();
            String title = titles.getOrDefault(id, "Unknown");
            if (missing > 0) issues.add(new Issue(Code.challengeVariable, id, Map.of("name", title, "variable", key),
                    "Challenge '%s' variable '%s' missing for %d team(s)".formatted(title, key, missing), filled.size() >= teams.size()));
        }));
        for (Challenge challenge : challenges) {
            var local = challengeValues.getOrDefault(challenge.getId(), Map.of());
            for (String key : extractReferences(challenge)) {
                for (Team team : teams) {
                    var globalValues = gameValues.getOrDefault(key, Map.of());
                    var localValues = local.getOrDefault(key, Map.of());
                    if (globalValues.getOrDefault(team.getId(), false) || localValues.getOrDefault(team.getId(), false)) continue;
                    issues.add(new Issue(Code.variableReference, challenge.getId(), Map.of("name", challenge.getTitle(),
                            "team", team.getName(), "teamId", team.getId().toString(), "variable", key),
                            "Challenge '%s' references variable '%s' but team '%s' has no value defined"
                                    .formatted(challenge.getTitle(), key, team.getName()),
                            globalValues.containsKey(team.getId()) || localValues.containsKey(team.getId())));
                }
            }
        }
        return issues;
    }

    private static void recordValue(Map<String, Map<UUID, Boolean>> values, String key, Team team, String value) {
        values.computeIfAbsent(key, unused -> new HashMap<>()).put(team.getId(), value != null && !value.isBlank());
    }

    // ── Helpers ──

    private void validateVariableKey(String key) {
        if (!key.matches("^[a-zA-Z][a-zA-Z0-9_]*$")) {
            throw new BadRequestException(
                    "Variable key '" + key + "' is invalid. Must start with a letter and contain only letters, digits, and underscores.");
        }
    }

    private void ensureChallengeBelongsToGame(Challenge challenge, UUID gameId) {
        gameAccessService.ensureBelongsToGame("Challenge", challenge.getGame().getId(), gameId);
    }

    private TeamVariablesResponse groupGameVariables(List<TeamVariable> vars) {
        Map<String, Map<UUID, String>> grouped = new LinkedHashMap<>();
        for (TeamVariable v : vars) {
            grouped.computeIfAbsent(v.getVariableKey(), k -> new LinkedHashMap<>())
                    .put(v.getTeam().getId(), v.getVariableValue());
        }
        List<TeamVariablesResponse.VariableDefinition> defs = grouped.entrySet().stream()
                .map(e -> new TeamVariablesResponse.VariableDefinition(e.getKey(), e.getValue()))
                .toList();
        return new TeamVariablesResponse(defs);
    }

    private TeamVariablesResponse groupChallengeVariables(List<ChallengeTeamVariable> vars) {
        Map<String, Map<UUID, String>> grouped = new LinkedHashMap<>();
        for (ChallengeTeamVariable v : vars) {
            grouped.computeIfAbsent(v.getVariableKey(), k -> new LinkedHashMap<>())
                    .put(v.getTeam().getId(), v.getVariableValue());
        }
        List<TeamVariablesResponse.VariableDefinition> defs = grouped.entrySet().stream()
                .map(e -> new TeamVariablesResponse.VariableDefinition(e.getKey(), e.getValue()))
                .toList();
        return new TeamVariablesResponse(defs);
    }

    // ── Challenge-reference scanning ──

    /**
     * Matches {@code {{key}}} where {@code key} starts with a letter and
     * contains only letters, digits, and underscores — mirrors
     * {@link #validateVariableKey(String)}.
     */
    private static final Pattern VARIABLE_REF_PATTERN =
            Pattern.compile("\\{\\{([a-zA-Z][a-zA-Z0-9_]*)}}");

    private Set<String> extractReferences(Challenge ch) {
        Set<String> out = new LinkedHashSet<>();
        addRefs(out, ch.getContent());
        addRefs(out, ch.getCompletionContent());
        if (ch.getCorrectAnswer() != null) {
            ch.getCorrectAnswer().forEach(ans -> addRefs(out, ans));
        }
        return out;
    }

    private void addRefs(Set<String> out, String text) {
        if (text == null || text.isEmpty()) return;
        Matcher m = VARIABLE_REF_PATTERN.matcher(text);
        while (m.find()) out.add(m.group(1));
    }
}
