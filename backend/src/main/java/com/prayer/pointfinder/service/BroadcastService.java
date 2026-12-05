package com.prayer.pointfinder.service;

import com.prayer.pointfinder.dto.response.*;
import com.prayer.pointfinder.entity.Game;
import com.prayer.pointfinder.entity.GameStatus;
import com.prayer.pointfinder.exception.BroadcastCodeNotFoundException;
import com.prayer.pointfinder.repository.BaseRepository;
import com.prayer.pointfinder.repository.GameRepository;
import com.prayer.pointfinder.repository.TeamRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.LinkedHashMap;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class BroadcastService {

    private final GameRepository gameRepository;
    private final TeamRepository teamRepository;
    private final BaseRepository baseRepository;
    private final MonitoringService monitoringService;

    @Transactional(readOnly = true)
    public BroadcastDataResponse getBroadcastData(String code) {
        Game game = resolveGame(code);
        UUID gameId = game.getId();

        List<BroadcastTeamResponse> teams = teamRepository.findByGameId(gameId).stream()
                .limit(500)
                .map(t -> new BroadcastTeamResponse(
                        t.getId(),
                        t.getName(),
                        t.getColor()))
                .toList();

        List<BroadcastBaseResponse> bases = baseRepository.findByGameId(gameId).stream()
                .filter(b -> !Boolean.TRUE.equals(b.getHidden()))
                .limit(500)
                .map(b -> new BroadcastBaseResponse(
                        b.getId(),
                        b.getName(),
                        b.getLat(),
                        b.getLng()))
                .toList();

        List<LeaderboardEntry> leaderboard = monitoringService.computeLeaderboard(gameId);
        if (leaderboard.size() > 100) {
            leaderboard = leaderboard.subList(0, 100);
        }

        return new BroadcastDataResponse(
                gameId,
                game.getName(),
                game.getStatus().name(),
                game.getTileSource(),
                leaderboard,
                teams,
                bases,
                liveTeamLocations(game).stream().limit(500).toList(),
                monitoringService.computeProgress(gameId, false)
        );
    }

    @Transactional(readOnly = true)
    public UUID resolveGameId(String code) {
        return resolveGame(code).getId();
    }

    @Transactional(readOnly = true)
    public List<LeaderboardEntry> getLeaderboard(String code) {
        Game game = resolveGame(code);
        return monitoringService.computeLeaderboard(game.getId());
    }

    @Transactional(readOnly = true)
    public List<TeamLocationResponse> getLocations(String code) {
        return liveTeamLocations(resolveGame(code));
    }

    private List<TeamLocationResponse> liveTeamLocations(Game game) {
        if (game.getStatus() != GameStatus.live) return List.of();
        var latest = new LinkedHashMap<UUID, TeamLocationResponse>();
        for (var fix : monitoringService.computeLocations(game.getId())) {
            latest.merge(fix.teamId(), fix, (first, next) -> next.updatedAt().isAfter(first.updatedAt()) ? next : first);
        }
        return latest.values().stream().map(fix -> new TeamLocationResponse(
                fix.teamId(), null, null, fix.lat(), fix.lng(), fix.updatedAt())).toList();
    }

    @Transactional(readOnly = true)
    public List<TeamBaseProgressResponse> getProgress(String code) {
        Game game = resolveGame(code);
        return monitoringService.computeProgress(game.getId(), false);
    }

    private Game resolveGame(String code) {
        return gameRepository.findByBroadcastCodeAndBroadcastEnabledTrue(code.toUpperCase())
                .orElseThrow(() -> new BroadcastCodeNotFoundException(code));
    }
}
