package com.prayer.pointfinder.repository;

import com.prayer.pointfinder.entity.Challenge;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface ChallengeRepository extends JpaRepository<Challenge, UUID> {

    @Query(value = IncomingStructureReferences.EXISTS + IncomingStructureReferences.CHALLENGE + IncomingStructureReferences.TARGET, nativeQuery = true)
    boolean hasIncomingForeignReferences(@Param("gameId") UUID gameId, @Param("targetId") UUID challengeId);

    List<Challenge> findByGameId(UUID gameId);

    List<Challenge> findByGameIdOrderByCreatedAtAsc(UUID gameId);

    List<Challenge> findByGameIdOrderByOrderIndexAscCreatedAtAsc(UUID gameId);

    long countByGameId(UUID gameId);

    @Query("SELECT c.game.id AS gameId, COUNT(c) AS total FROM Challenge c WHERE c.game.id IN :gameIds GROUP BY c.game.id")
    List<GameCount> countByGameIds(@Param("gameIds") List<UUID> gameIds);

    Optional<Challenge> findByGameIdAndIdempotencyKey(UUID gameId, UUID idempotencyKey);

    @Query("SELECT c FROM Challenge c WHERE c.game.id = :gameId AND c.unlocksBases IS NOT EMPTY")
    List<Challenge> findByGameIdAndUnlocksBasesNotEmpty(@Param("gameId") UUID gameId);

    @Query("SELECT c FROM Challenge c JOIN c.unlocksBases b WHERE b.id = :baseId AND c.game.id = b.game.id")
    Optional<Challenge> findByUnlocksBasesContaining(@Param("baseId") UUID baseId);

    @Modifying
    @Query("UPDATE Challenge c SET c.orderIndex = :orderIndex WHERE c.id = :id AND c.game.id = :gameId")
    int updateOrderIndex(@Param("id") UUID id, @Param("gameId") UUID gameId, @Param("orderIndex") int orderIndex);
}
