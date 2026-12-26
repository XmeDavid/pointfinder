package com.prayer.pointfinder.service;

import com.prayer.pointfinder.dto.response.GameListSummary;
import com.prayer.pointfinder.entity.CheckInMethod;
import com.prayer.pointfinder.entity.Game;
import com.prayer.pointfinder.repository.BaseRepository;
import com.prayer.pointfinder.repository.ChallengeRepository;
import com.prayer.pointfinder.repository.GameCount;
import com.prayer.pointfinder.repository.SubmissionRepository;
import com.prayer.pointfinder.repository.TeamRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Counts and base positions for a list of games in four queries, however long the
 * list is. Callers pass only games the current user may already see.
 */
@Service
@RequiredArgsConstructor
public class GameListSummaryService {

    private final BaseRepository baseRepository;
    private final ChallengeRepository challengeRepository;
    private final TeamRepository teamRepository;
    private final SubmissionRepository submissionRepository;

    public Map<UUID, GameListSummary> summarize(List<Game> games) {
        if (games.isEmpty()) return Map.of();
        List<UUID> ids = games.stream().map(Game::getId).toList();
        Map<UUID, List<BaseRepository.BaseSpot>> bases = baseRepository.findSpotsByGameIds(ids).stream()
                .collect(Collectors.groupingBy(BaseRepository.BaseSpot::getGameId));
        Map<UUID, Integer> challenges = byGame(challengeRepository.countByGameIds(ids));
        Map<UUID, Integer> teams = byGame(teamRepository.countByGameIds(ids));
        Map<UUID, Integer> pending = byGame(submissionRepository.countPendingByGameIds(ids));
        return ids.stream().collect(Collectors.toMap(Function.identity(), id -> {
            List<BaseRepository.BaseSpot> spots = bases.getOrDefault(id, List.of());
            return new GameListSummary(
                    spots.size(),
                    challenges.getOrDefault(id, 0),
                    teams.getOrDefault(id, 0),
                    (int) spots.stream()
                            .filter(spot -> spot.getCheckInMethod() == CheckInMethod.NFC && !Boolean.TRUE.equals(spot.getNfcLinked()))
                            .count(),
                    pending.getOrDefault(id, 0),
                    spots.stream().map(spot -> new GameListSummary.Position(spot.getLat(), spot.getLng())).toList());
        }));
    }

    private static Map<UUID, Integer> byGame(List<GameCount> rows) {
        return rows.stream().collect(Collectors.toMap(GameCount::getGameId, row -> (int) row.getTotal()));
    }
}
