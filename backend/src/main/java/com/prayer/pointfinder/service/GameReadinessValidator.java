package com.prayer.pointfinder.service;

import com.prayer.pointfinder.dto.response.GameReadinessResponse;
import com.prayer.pointfinder.dto.response.GameReadinessResponse.Code;
import com.prayer.pointfinder.dto.response.GameReadinessResponse.Issue;
import com.prayer.pointfinder.entity.*;
import com.prayer.pointfinder.exception.BadRequestException;
import com.prayer.pointfinder.repository.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.*;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class GameReadinessValidator {
    private final BaseRepository baseRepository;
    private final ChallengeRepository challengeRepository;
    private final TeamRepository teamRepository;
    private final AssignmentRepository assignmentRepository;
    private final TeamVariableService teamVariableService;
    private final StageRepository stageRepository;
    private final QuotaService quotaService;

    private record Evaluation(GameReadinessResponse response, List<Assignment> newAssignments) {}

    public GameReadinessResponse evaluate(Game game) {
        return inspect(game).response();
    }

    public List<Assignment> validateGoLivePrerequisites(Game game) {
        Evaluation evaluation = inspect(game);
        var issues = evaluation.response().issues();
        if (!issues.isEmpty()) throw issues.getFirst().rejection();
        return evaluation.newAssignments();
    }

    private Evaluation inspect(Game game) {
        UUID gameId = game.getId();
        List<Issue> issues = new ArrayList<>();
        List<Issue> additional = new ArrayList<>();
        if (game.getStatus() == GameStatus.live) {
            issues.add(new Issue(Code.alreadyLive, gameId, Map.of(), "Game is already in live state"));
        } else if (game.getOrganization() != null) {
            checkQuota(issues, Code.orgLiveLimit, game.getOrganization().getId(), Map.of("name", game.getOrganization().getName()),
                    () -> quotaService.enforceOrgLiveGameLimit(game.getOrganization()));
        } else if (game.getStatus() == GameStatus.ended && !game.isPracticeGame()) {
            checkQuota(issues, Code.activeGameLimit, gameId, Map.of(), () -> quotaService.enforceActiveGameLimit(game.getCreatedBy()));
        }
        if (game.getStartDate() != null && game.getStartDate().isAfter(Instant.now())) {
            issues.add(new Issue(Code.scheduledStart, gameId, Map.of("start", game.getStartDate().toString()),
                    "Cannot go live before the scheduled start date"));
        }
        var bases = baseRepository.findByGameId(gameId).stream().sorted(Comparator.comparing(Base::getId)).toList();
        var challenges = challengeRepository.findByGameId(gameId).stream().sorted(Comparator.comparing(Challenge::getId)).toList();
        var teams = teamRepository.findByGameId(gameId).stream().sorted(Comparator.comparing(Team::getId)).toList();
        var assignments = assignmentRepository.findByGameId(gameId).stream().sorted(Comparator
                .comparing((Assignment row) -> row.getBase().getId()).thenComparing(row -> row.getChallenge().getId())
                .thenComparing(Assignment::getId, Comparator.nullsLast(Comparator.naturalOrder()))).toList();
        if (bases.isEmpty()) issues.add(new Issue(Code.noBases, gameId, Map.of(), "Game must have at least one base before going live"));
        var nfc = bases.stream().filter(base -> base.getCheckInMethod() == CheckInMethod.NFC).toList();
        long linked = nfc.stream().filter(base -> Boolean.TRUE.equals(base.getNfcLinked())).count();
        for (Base base : nfc) {
            if (!Boolean.TRUE.equals(base.getNfcLinked())) issues.add(baseIssue(Code.nfcUnlinked, base,
                    "All NFC bases must have tags linked before going live. %d of %d bases linked".formatted(linked, nfc.size())));
        }

        var baseIds = bases.stream().map(Base::getId).collect(Collectors.toSet());
        var teamIds = teams.stream().map(Team::getId).collect(Collectors.toSet());
        var challengeIds = challenges.stream().map(Challenge::getId).collect(Collectors.toSet());
        Set<UUID> linkedChallenges = new HashSet<>();
        Set<UUID> coordinateRequired = new HashSet<>();
        List<Assignment> valid = new ArrayList<>();
        for (Base base : bases) {
            var fixed = base.getFixedChallenge();
            if (fixed == null) continue;
            if (!challengeIds.contains(fixed.getId())) additional.add(baseIssue(Code.invalidPin, base, "Unavailable fixed challenge"));
            else link(base, fixed, linkedChallenges, coordinateRequired);
        }
        for (Assignment row : assignments) {
            boolean localBase = baseIds.contains(row.getBase().getId());
            if (!localBase || !challengeIds.contains(row.getChallenge().getId())
                    || (row.getTeam() != null && !teamIds.contains(row.getTeam().getId()))) {
                additional.add(new Issue(Code.invalidLink, row.getId(), Map.of("assignment", row.getId().toString()),
                        "Assignment references an entity outside this game"));
            } else {
                valid.add(row);
                link(row.getBase(), row.getChallenge(), linkedChallenges, coordinateRequired);
            }
        }
        checkLocations(game, bases, coordinateRequired, issues, additional);
        if (teams.isEmpty()) issues.add(new Issue(Code.noTeams, gameId, Map.of(), "Game must have at least one team before going live"));
        if (challenges.size() < bases.size()) issues.add(new Issue(Code.challengeCount, gameId,
                Map.of("required", "" + bases.size(), "available", "" + challenges.size()),
                "Need at least %d challenges (one per base), but only %d available.".formatted(bases.size(), challenges.size())));
        issues.addAll(BaseOrderService.dependencyConflicts(game, bases, challenges,
                stageRepository.findByGameIdOrderByOrderIndexAsc(gameId), valid));
        for (Issue issue : teamVariableService.variableIssues(gameId, teams, challenges)) {
            (issue.additional() ? additional : issues).add(issue);
        }
        for (Challenge challenge : challenges) {
            if (Boolean.TRUE.equals(challenge.getLocationBound()) && !linkedChallenges.contains(challenge.getId())) {
                issues.add(new Issue(Code.locationUnassigned, challenge.getId(), Map.of("name", challenge.getTitle()),
                        "Location-bound challenge not assigned to any base"));
            }
        }
        issues.addAll(additional);
        var plan = ChallengeAssignmentService.plan(game, bases, teams, challenges, valid);
        if (challenges.size() >= bases.size()) {
            for (Base base : plan.uncoveredBases()) issues.add(baseIssue(Code.assignmentPool, base,
                    "Not enough available challenges to assign every team at this base"));
        }
        var planned = new ArrayList<>(valid);
        planned.addAll(plan.rows());
        checkConflicts(planned, issues);
        boolean legacyNote = bases.size() != nfc.size();
        boolean choiceNote = challenges.stream().anyMatch(challenge -> linkedChallenges.contains(challenge.getId())
                && (challenge.getAnswerType() == AnswerType.single_choice || challenge.getAnswerType() == AnswerType.multiple_choice));
        return new Evaluation(new GameReadinessResponse(List.copyOf(issues), Code.values().length, legacyNote, choiceNote), plan.rows());
    }

    private static void link(Base base, Challenge challenge, Set<UUID> linked, Set<UUID> coordinateRequired) {
        linked.add(challenge.getId());
        if (Boolean.TRUE.equals(challenge.getLocationBound())) coordinateRequired.add(base.getId());
    }

    private static void checkConflicts(List<Assignment> rows, List<Issue> issues) {
        Set<Base> conflicts = new LinkedHashSet<>();
        Map<UUID, Set<UUID>> bases = new HashMap<>(), challenges = new HashMap<>();
        for (Assignment row : rows) {
            UUID scope = row.getTeam() == null ? null : row.getTeam().getId();
            boolean newBase = bases.computeIfAbsent(scope, unused -> new HashSet<>()).add(row.getBase().getId());
            boolean newChallenge = challenges.computeIfAbsent(scope, unused -> new HashSet<>()).add(row.getChallenge().getId());
            if (!newBase || !newChallenge) conflicts.add(row.getBase());
        }
        for (Assignment row : rows) {
            if (row.getTeam() != null && (bases.getOrDefault(null, Set.of()).contains(row.getBase().getId())
                    || challenges.getOrDefault(null, Set.of()).contains(row.getChallenge().getId()))) conflicts.add(row.getBase());
        }
        for (Base base : conflicts) issues.add(baseIssue(Code.invalidAssignment, base, "Conflicting assignments at this base"));
    }

    private static Issue baseIssue(Code code, Base base, String message) {
        return new Issue(code, base.getId(), Map.of("name", base.getName()), message);
    }

    private static void checkQuota(List<Issue> issues, Code code, UUID entityId, Map<String, String> params, Runnable check) {
        try {
            check.run();
        } catch (BadRequestException rejected) {
            issues.add(new Issue(code, entityId, params, rejected.getMessage()));
        }
    }

    private void checkLocations(Game game, List<Base> bases, Set<UUID> coordinateRequired, List<Issue> issues, List<Issue> additional) {
        List<Base> rings = new ArrayList<>();
        List<Issue> overlaps = new ArrayList<>();
        boolean covered = bases.stream().noneMatch(base -> base.getCheckInMethod() == CheckInMethod.LOCATION)
                || quotaService.effectiveLocationCheckInAllowed(game);
        for (Base base : bases) {
            boolean location = base.getCheckInMethod() == CheckInMethod.LOCATION;
            if (!location && !coordinateRequired.contains(base.getId())) continue;
            if (location && !covered) issues.add(baseIssue(Code.locationPlan, base, "Location check-in is not included in your plan"));
            boolean hasPoint = base.getLat() != null && base.getLng() != null
                    && (base.getLat() != 0 || base.getLng() != 0);
            if (!hasPoint || !(Math.abs(base.getLat()) <= 90 && Math.abs(base.getLng()) <= 180)) {
                (location && !hasPoint ? issues : additional).add(baseIssue(Code.coordinates, base, "Base needs real coordinates before going live"));
            }
            if (!location) continue;
            int radius = base.resolvedCheckInRadiusM();
            if (radius < CheckInVerificationService.MIN_RADIUS_M || radius > CheckInVerificationService.MAX_RADIUS_M) {
                issues.add(new Issue(Code.radius, base.getId(), Map.of("name", base.getName(),
                        "min", "" + CheckInVerificationService.MIN_RADIUS_M, "max", "" + CheckInVerificationService.MAX_RADIUS_M),
                        "Base check-in radius is outside the supported range"));
            } else if (hasPoint) {
                for (Base other : rings) {
                    if (CheckInVerificationService.haversineMeters(base.getLat(), base.getLng(), other.getLat(), other.getLng())
                            < radius + other.resolvedCheckInRadiusM()) {
                        overlaps.add(new Issue(Code.overlap, base.getId(), Map.of("name", base.getName(), "other", other.getName(),
                                "otherId", other.getId().toString()), "Location bases have overlapping rings"));
                    }
                }
                rings.add(base);
            }
        }
        issues.addAll(overlaps);
    }
}
