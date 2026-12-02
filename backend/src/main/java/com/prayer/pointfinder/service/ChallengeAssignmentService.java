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
                Challenge selected;
                if (!atBase.isEmpty()) {
                    selected = atBase.stream().map(Assignment::getChallenge)
                            .filter(candidate -> missingTeams.stream().noneMatch(team ->
                                    teamAssignedChallenges.get(team.getId()).contains(candidate.getId())))
                            .min(Comparator.comparing(Challenge::getId)).orElse(null);
                    if (selected == null) {
                        uncovered.add(base);
                        continue;
                    }
                } else {
                    List<Challenge> sharedPool = randomPool.stream()
                            .filter(c -> !usedGlobally.contains(c.getId()))
                            .toList();
                    if (sharedPool.isEmpty()) {
                        uncovered.add(base);
                        continue;
                    }
                    selected = sharedPool.get(RANDOM.nextInt(sharedPool.size()));
                    usedGlobally.add(selected.getId());
                }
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

        return new Plan(assignmentsToCreate, uncovered);
    }
}

