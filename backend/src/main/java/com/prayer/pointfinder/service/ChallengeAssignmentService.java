package com.prayer.pointfinder.service;

import com.prayer.pointfinder.entity.*;
import com.prayer.pointfinder.repository.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.security.SecureRandom;
import java.util.*;
import java.util.stream.Collectors;

/**
 * Handles automatic challenge-to-base assignment logic when a game goes live.
 * Extracted from GameService to reduce complexity.
 */
@Service
@RequiredArgsConstructor
public class ChallengeAssignmentService {

    private static final SecureRandom RANDOM = new SecureRandom();

    private final AssignmentRepository assignmentRepository;

    void savePlan(List<Assignment> rows) {
        if (!rows.isEmpty()) assignmentRepository.saveAll(rows);
    }

    record Plan(List<Assignment> rows, Set<Base> uncoveredBases) {}

    static Plan plan(Game game, List<Base> bases, List<Team> teams, List<Challenge> challenges,
                     List<Assignment> existingAssignments) {
        Set<Base> uncovered = new LinkedHashSet<>();
        if (teams.isEmpty() || challenges.isEmpty()) {
            return new Plan(List.of(), uncovered);
        }

        // Collect IDs of challenges used as fixed challenges on any base
        Set<UUID> fixedChallengeIds = bases.stream()
                .filter(b -> b.getFixedChallenge() != null)
                .map(b -> b.getFixedChallenge().getId())
                .collect(Collectors.toSet());

        // Build pool: non-location-bound and not already used as fixed challenges
        List<Challenge> randomPool = challenges.stream()
                .filter(c -> !Boolean.TRUE.equals(c.getLocationBound()))
                .filter(c -> !fixedChallengeIds.contains(c.getId()))
                .toList();

        Set<UUID> usedGlobally = new HashSet<>(fixedChallengeIds);
        Set<UUID> sharedChallenges = new HashSet<>();
        Map<UUID, List<Assignment>> rowsByBase = new HashMap<>();
        Map<UUID, Set<UUID>> teamAssignedChallenges = new HashMap<>();
        for (Assignment row : existingAssignments) {
            UUID challengeId = row.getChallenge().getId();
            rowsByBase.computeIfAbsent(row.getBase().getId(), unused -> new ArrayList<>()).add(row);
            usedGlobally.add(challengeId);
            if (row.getTeam() == null) sharedChallenges.add(challengeId);
            else teamAssignedChallenges.computeIfAbsent(row.getTeam().getId(), unused -> new HashSet<>()).add(challengeId);
        }
        for (Team team : teams) {
            teamAssignedChallenges.computeIfAbsent(team.getId(), unused -> new HashSet<>()).addAll(sharedChallenges);
        }

        List<Assignment> assignmentsToCreate = new ArrayList<>();
        Map<UUID, List<Challenge>> remainingByTeam = new HashMap<>();
        List<UniformGap> partial = new ArrayList<>();

        for (Base base : bases.stream().sorted(Comparator.comparing((Base item) -> item.getFixedChallenge() == null)
                .thenComparing(Base::getId)).toList()) {
            // The gap is per (base, team), not per base: a revert keeps the
            // plan, so a team added while the game sat in setup must still
            // get a challenge at every base when the game goes live again.
            List<Assignment> atBase = rowsByBase.getOrDefault(base.getId(), List.of());
            boolean allTeamsRow = atBase.stream().anyMatch(a -> a.getTeam() == null);
            Set<UUID> coveredTeamIds = atBase.stream()
                    .filter(a -> a.getTeam() != null)
                    .map(a -> a.getTeam().getId())
                    .collect(Collectors.toSet());
            List<Team> missingTeams = allTeamsRow
                    ? List.of()
                    : teams.stream().filter(t -> !coveredTeamIds.contains(t.getId())).toList();
            if (missingTeams.isEmpty()) {
                continue;
            }

            if (base.getFixedChallenge() != null) {
                for (Team team : missingTeams) {
                    assignmentsToCreate.add(Assignment.builder()
                            .game(game).base(base).challenge(base.getFixedChallenge()).team(team).build());
                    teamAssignedChallenges.get(team.getId()).add(base.getFixedChallenge().getId());
                }
            } else if (Boolean.TRUE.equals(game.getUniformAssignment())) {
                // Every team meets the same challenge at a base: reuse the one
                // already placed there for the teams that lack it, draw once
                // for a base nobody has yet.
                if (!atBase.isEmpty()) {
                    var candidates = atBase.stream().map(Assignment::getChallenge).distinct()
                            .filter(candidate -> missingTeams.stream().noneMatch(team ->
                                    teamAssignedChallenges.get(team.getId()).contains(candidate.getId())))
                            .sorted(Comparator.comparing(Challenge::getId)).toList();
                    partial.add(new UniformGap(base, missingTeams, candidates));
                    continue;
                }
                List<Challenge> sharedPool = randomPool.stream().filter(c -> !usedGlobally.contains(c.getId())).toList();
                if (sharedPool.isEmpty()) {
                    uncovered.add(base);
                    continue;
                }
                Challenge selected = sharedPool.get(RANDOM.nextInt(sharedPool.size()));
                usedGlobally.add(selected.getId());
                for (Team team : missingTeams) {
                    assignmentsToCreate.add(Assignment.builder()
                            .game(game).base(base).challenge(selected).team(team).build());
                    teamAssignedChallenges.get(team.getId()).add(selected.getId());
                }
            } else {
                for (Team team : missingTeams) {
                    List<Challenge> teamPool = remainingByTeam.computeIfAbsent(team.getId(), id -> {
                        var available = randomPool.stream().filter(candidate -> !teamAssignedChallenges.get(id).contains(candidate.getId()))
                                .collect(Collectors.toCollection(ArrayList::new));
                        Collections.shuffle(available, RANDOM);
                        return available;
                    });

                    if (!teamPool.isEmpty()) {
                        Challenge selected = teamPool.removeLast();
                        assignmentsToCreate.add(Assignment.builder()
                                .game(game).base(base).challenge(selected).team(team).build());
                    } else {
                        uncovered.add(base);
                    }
                }
            }
        }

        var selected = matchUniformGaps(partial);
        for (var gap : partial) {
            var challenge = selected.get(gap.base());
            if (challenge == null) uncovered.add(gap.base());
            else for (Team team : gap.teams()) assignmentsToCreate.add(Assignment.builder()
                    .game(game).base(gap.base()).challenge(challenge).team(team).build());
        }
        return new Plan(assignmentsToCreate, uncovered);
    }

    private record UniformGap(Base base, List<Team> teams, List<Challenge> candidates) {}

    private static Map<Base, Challenge> matchUniformGaps(List<UniformGap> gaps) {
        Map<Base, Challenge> selected = new HashMap<>();
        Map<UUID, UniformGap> owners = new HashMap<>();
        gaps.sort(Comparator.comparingInt(gap -> gap.candidates().size()));
        for (var gap : gaps) matchDistinct(gap, owners, selected, new HashSet<>());
        if (selected.size() == gaps.size() || gaps.getFirst().candidates().isEmpty()) return selected;

        var commonTeams = new HashSet<>(gaps.getFirst().teams());
        for (var gap : gaps) commonTeams.retainAll(gap.teams());
        if (!commonTeams.isEmpty()) return selected;

        Map<Base, Challenge> shared = new HashMap<>();
        return matchDisjointTeams(gaps, 0, new HashMap<>(), shared) ? shared : selected;
    }

    private static boolean matchDistinct(UniformGap gap, Map<UUID, UniformGap> owners, Map<Base, Challenge> selected,
                                         Set<UUID> visited) {
        for (var candidate : gap.candidates()) {
            var id = candidate.getId();
            if (!visited.add(id)) continue;
            var owner = owners.get(id);
            if (owner == null || matchDistinct(owner, owners, selected, visited)) {
                owners.put(id, gap);
                selected.put(gap.base(), candidate);
                return true;
            }
        }
        return false;
    }

    private static boolean matchDisjointTeams(List<UniformGap> gaps, int index, Map<UUID, Set<Team>> recipients,
                                              Map<Base, Challenge> selected) {
        if (index == gaps.size()) return true;
        var gap = gaps.get(index);
        for (var candidate : gap.candidates()) {
            var teams = recipients.computeIfAbsent(candidate.getId(), unused -> new HashSet<>());
            if (!Collections.disjoint(teams, gap.teams())) continue;
            teams.addAll(gap.teams());
            if (matchDisjointTeams(gaps, index + 1, recipients, selected)) {
                selected.put(gap.base(), candidate);
                return true;
            }
            teams.removeAll(gap.teams());
        }
        return false;
    }
}

