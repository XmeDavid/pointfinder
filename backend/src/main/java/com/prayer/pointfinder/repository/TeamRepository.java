package com.prayer.pointfinder.repository;

import com.prayer.pointfinder.entity.Team;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface TeamRepository extends JpaRepository<Team, UUID> {

    @Query(value = IncomingStructureReferences.EXISTS + IncomingStructureReferences.TEAM + IncomingStructureReferences.TARGET, nativeQuery = true)
    boolean hasIncomingForeignReferences(@Param("gameId") UUID gameId, @Param("targetId") UUID teamId);

    List<Team> findByGameId(UUID gameId);

    Optional<Team> findByJoinCode(String joinCode);

    long countByGameId(UUID gameId);

    @Query("SELECT t.game.id AS gameId, COUNT(t) AS total FROM Team t WHERE t.game.id IN :gameIds GROUP BY t.game.id")
    List<GameCount> countByGameIds(@Param("gameIds") List<UUID> gameIds);
}
