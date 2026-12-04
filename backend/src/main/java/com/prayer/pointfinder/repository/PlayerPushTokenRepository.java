package com.prayer.pointfinder.repository;

import com.prayer.pointfinder.entity.PlayerPushToken;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.UUID;

@Repository
public interface PlayerPushTokenRepository extends JpaRepository<PlayerPushToken, UUID> {

    List<PlayerPushToken> findByPlayerId(UUID playerId);

    void deleteByPlayerId(UUID playerId);

    List<PlayerPushToken> findByPlayerTeamId(UUID teamId);

    @Query("SELECT t FROM PlayerPushToken t WHERE t.player.team.game.id = :gameId")
    List<PlayerPushToken> findByGameId(@Param("gameId") UUID gameId);

    @Query(value = """
            SELECT DISTINCT registration.token FROM game_notifications notice
            JOIN teams team ON team.game_id = notice.game_id
            JOIN players player ON player.team_id = team.id AND player.game_id = notice.game_id AND player.device_id NOT LIKE 'retired:%'
            JOIN player_push_tokens registration ON registration.player_id = player.id
            WHERE notice.id = :noticeId AND notice.game_id = :gameId
              AND notice.target_team_id IS NOT DISTINCT FROM CAST(:teamId AS uuid)
              AND (notice.target_team_id IS NULL OR team.id = notice.target_team_id)
              AND registration.platform = :platform
            """, nativeQuery = true)
    List<String> playerNoticeTokens(UUID noticeId, UUID gameId, UUID teamId, String platform);

    /** A provider rejected this token: drop it from every phone that registered it. */
    @Modifying
    @Query("DELETE FROM PlayerPushToken t WHERE t.token = :token")
    void deleteByToken(@Param("token") String token);
}
