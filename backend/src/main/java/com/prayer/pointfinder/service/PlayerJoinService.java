package com.prayer.pointfinder.service;

import com.prayer.pointfinder.dto.request.PlayerJoinRequest;
import com.prayer.pointfinder.dto.response.PlayerAuthResponse;
import com.prayer.pointfinder.entity.Game;
import com.prayer.pointfinder.entity.GameStatus;
import com.prayer.pointfinder.entity.Player;
import com.prayer.pointfinder.entity.Team;
import com.prayer.pointfinder.exception.BadRequestException;
import com.prayer.pointfinder.exception.ErrorCode;
import com.prayer.pointfinder.entity.ActivityEvent;
import com.prayer.pointfinder.entity.ActivityEventType;
import com.prayer.pointfinder.repository.ActivityEventRepository;
import com.prayer.pointfinder.repository.GameRepository;
import com.prayer.pointfinder.repository.PlayerRepository;
import com.prayer.pointfinder.repository.TeamRepository;
import com.prayer.pointfinder.security.JwtTokenProvider;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;

@Service
@RequiredArgsConstructor
public class PlayerJoinService {

    private final TeamRepository teamRepository;
    private final JwtTokenProvider tokenProvider;
    private final QuotaService quotaService;
    private final PlayerRepository playerRepository;
    private final GameRepository gameRepository;
    private final ActivityEventRepository activityEventRepository;
    private final GameAccessService gameAccessService;

    @Transactional(timeout = 10)
    public PlayerAuthResponse joinTeam(PlayerJoinRequest request) {
        Team team = teamRepository.findByJoinCode(request.getJoinCode())
                .orElseThrow(() -> new BadRequestException("Invalid join code"));

        Game game = team.getGame();
        if (game.getStatus() == GameStatus.ended) {
            throw new BadRequestException("Game has ended");
        }

        // Find existing player by device ID in this game, or create a new one.
        // Device->team switching within the same game is rejected: once a device has
        // joined a team, rejoining is only idempotent for the SAME team. A different
        // team code means a different identity and would enable stealth takeover
        // of another team's score/history.
        // A limited team serializes joins on the game row before looking the device up, so a
        // retry from the same phone waits for its first request and is then seen as a rejoin
        // rather than refused because that first request took the last seat.
        if (team.getMaxPlayers() != null) {
            gameRepository.findByIdForUpdate(game.getId());
            // The game may have ended while this join waited for the lock; the entity is cached.
            if (GameStatus.ended.name().equals(gameRepository.currentStatus(game.getId()))) {
                throw new BadRequestException("Game has ended");
            }
        }
        Player player = playerRepository.findFirstByDeviceIdAndTeamGameIdOrderByCreatedAtDesc(request.getDeviceId(), game.getId())
                .orElse(null);

        boolean firstJoin = player == null;
        if (player == null) {
            // Enforce player limits only for new players (not rejoins)
            quotaService.enforcePracticeGamePlayerLimit(game);
            quotaService.enforcePlayersPerGameLimit(game);
            enforceTeamCapacity(team);
            player = Player.builder()
                    .team(team)
                    .game(game)
                    .deviceId(request.getDeviceId())
                    .displayName(request.getDisplayName())
                    .build();
        } else {
            // Existing device in this game -- must match the team they originally
            // joined. Force initialization of the lazy team proxy before comparing.
            UUID existingTeamId = player.getTeam() != null ? player.getTeam().getId() : null;
            if (existingTeamId != null && !existingTeamId.equals(team.getId())) {
                throw new BadRequestException(
                        "This device has already joined a different team in this game",
                        ErrorCode.DEVICE_ALREADY_IN_DIFFERENT_TEAM);
            }
            player.setDisplayName(request.getDisplayName());
        }

        try {
            player = playerRepository.save(player);
        } catch (DataIntegrityViolationException ex) {
            // Concurrent join with same deviceId -- re-fetch the winner; it wrote the team_join row.
            firstJoin = false;
            player = playerRepository.findFirstByDeviceIdAndTeamGameIdOrderByCreatedAtDesc(
                    request.getDeviceId(), game.getId())
                    .orElseThrow(() -> new BadRequestException("Join failed, please try again"));
            UUID existingTeamId = player.getTeam() != null ? player.getTeam().getId() : null;
            if (existingTeamId != null && !existingTeamId.equals(team.getId())) {
                throw new BadRequestException(
                        "This device has already joined a different team in this game",
                        ErrorCode.DEVICE_ALREADY_IN_DIFFERENT_TEAM);
            }
            player.setDisplayName(request.getDisplayName());
            player = playerRepository.save(player);
        }

        if (firstJoin) {
            // Membership history: the first join of a device is an audit event like a team switch.
            activityEventRepository.save(ActivityEvent.builder()
                    .game(game)
                    .type(ActivityEventType.team_join)
                    .team(team)
                    .message(player.getDisplayName() + " joined " + team.getName())
                    .timestamp(java.time.Instant.now())
                    .actorPlayer(player)
                    .actorDisplayNameSnapshot(player.getDisplayName())
                    .actorDeviceIdSnapshot(player.getDeviceId())
                    .sourceSurface("player_app")
                    .build());
        }
        // Generate JWT token using the persisted player ID
        String jwt = tokenProvider.generatePlayerToken(player.getId(), team.getId(), game.getId());

        return PlayerAuthResponse.of(jwt, player, team, game);
    }

    /**
     * OW-05: a limited team takes new players only while below its limit.
     * Joins to it serialize on the game row, the lock every admission path
     * takes first (Explore joins already hold it), so two phones cannot both
     * take the last seat. Retired guest rows do not count.
     */
    private void enforceTeamCapacity(Team team) {
        Integer max = team.getMaxPlayers();
        if (max == null) return;
        // The caller already holds the game row lock.
        if (playerRepository.countByTeamId(team.getId()) >= max) {
            throw new BadRequestException("This team is full", ErrorCode.TEAM_FULL);
        }
    }
}
