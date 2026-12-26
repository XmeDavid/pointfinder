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
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;


@Service
@RequiredArgsConstructor
public class PlayerJoinService {

    private final TeamRepository teamRepository;
    private final JwtTokenProvider tokenProvider;
    private final QuotaService quotaService;
    private final PlayerRepository playerRepository;
    private final GameRepository gameRepository;
    private final ActivityEventRepository activityEventRepository;

    @Transactional(timeout = 10)
    public PlayerAuthResponse joinTeam(PlayerJoinRequest request) {
        String joinCode = request.getJoinCode();
        boolean operatorCode = GuestProof.isCode(joinCode);
        Player player = null;
        Team team;
        if (operatorCode) {
            player = playerRepository.findByRejoinCodeHash(GuestProof.hash(joinCode))
                    .filter(candidate -> candidate.getUser() == null && candidate.participates()
                            && candidate.getRejoinCodeExpiresAt() != null && candidate.getRejoinCodeExpiresAt().isAfter(java.time.Instant.now()))
                    .orElseThrow(() -> new BadRequestException("Rejoin code invalid or expired", ErrorCode.REJOIN_CODE_INVALID_OR_EXPIRED));
            team = player.getTeam();
        } else {
            team = teamRepository.findByJoinCode(joinCode).orElseThrow(() -> new BadRequestException("Invalid join code", ErrorCode.INVALID_JOIN_CODE));
            if (request.getResumeSecret() != null) {
                player = playerRepository.findByResumeHash(GuestProof.hash(request.getResumeSecret()))
                        .filter(candidate -> candidate.getUser() == null && candidate.participates() && candidate.getTeam().getId().equals(team.getId()))
                        .orElseThrow(() -> new BadRequestException("Guest resume unavailable", ErrorCode.GUEST_RESUME_INVALID));
            }
        }
        Game game = team.getGame();
        if (game.getStatus() == GameStatus.ended) throw new BadRequestException("Game has ended", ErrorCode.GAME_ENDED);
        boolean firstJoin = player == null;
        if (firstJoin) {
            if (team.getMaxPlayers() != null) {
                gameRepository.findByIdForUpdate(game.getId());
                if (GameStatus.ended.name().equals(gameRepository.currentStatus(game.getId()))) throw new BadRequestException("Game has ended", ErrorCode.GAME_ENDED);
            }
            playerRepository.findFirstByDeviceIdAndTeamGameIdOrderByCreatedAtDesc(request.getDeviceId(), game.getId())
                    .filter(previous -> !team.getId().equals(previous.getTeam().getId())).ifPresent(previous -> {
                        throw new BadRequestException("This device already joined another team", ErrorCode.DEVICE_ALREADY_IN_DIFFERENT_TEAM);
                    });
            quotaService.enforcePracticeGamePlayerLimit(game);
            quotaService.enforcePlayersPerGameLimit(game);
            enforceTeamCapacity(team);
            player = Player.builder().team(team).game(game).build();
        }
        String secret = request.getResumeSecret();
        if (firstJoin || operatorCode) {
            secret = GuestProof.secret();
            player.clearGuestProofs();
            player.setResumeHash(GuestProof.hash(secret));
        }
        player.setDisplayName(request.getDisplayName());
        player.setDeviceId(request.getDeviceId());
        player = playerRepository.save(player);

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
        if (operatorCode) {
            activityEventRepository.save(ActivityEvent.builder().game(game).team(team).type(ActivityEventType.team_join)
                    .actorPlayer(player).actorDisplayNameSnapshot(player.getDisplayName()).sourceSurface("player_app")
                    .message("Guest rejoined with an operator code").metadata(java.util.Map.of("action", "guest_rejoin_redeem")).build());
        }
        String jwt = tokenProvider.generatePlayerToken(player.getId(), team.getId(), game.getId());

        var session = PlayerAuthResponse.of(jwt, player, team, game);
        return new PlayerAuthResponse(jwt, session.player(), session.team(), session.game(), new PlayerAuthResponse.GuestResume(team.getJoinCode(), secret));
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
