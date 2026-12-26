package com.prayer.pointfinder.repository;

import com.prayer.pointfinder.entity.Base;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.UUID;

public interface BaseRepository extends JpaRepository<Base, UUID> {

    @Query(value = IncomingStructureReferences.EXISTS + IncomingStructureReferences.BASE + IncomingStructureReferences.TARGET, nativeQuery = true)
    boolean hasIncomingForeignReferences(@Param("gameId") UUID gameId, @Param("targetId") UUID baseId);

    List<Base> findByGameId(UUID gameId);

    List<Base> findByGameIdOrderByCreatedAtAsc(UUID gameId);

    List<Base> findByGameIdOrderByOrderIndexAscCreatedAtAsc(UUID gameId);

    long countByGameId(UUID gameId);

    interface BaseSpot {
        UUID getGameId();
        Double getLat();
        Double getLng();
        Boolean getNfcLinked();
        com.prayer.pointfinder.entity.CheckInMethod getCheckInMethod();
    }

    /** Just what a games list draws, in route order. */
    @Query("SELECT b.game.id AS gameId, b.lat AS lat, b.lng AS lng, b.nfcLinked AS nfcLinked, b.checkInMethod AS checkInMethod " +
           "FROM Base b WHERE b.game.id IN :gameIds ORDER BY b.orderIndex, b.createdAt, b.id")
    List<BaseSpot> findSpotsByGameIds(@Param("gameIds") List<UUID> gameIds);

    long countByGameIdAndNfcLinkedTrue(UUID gameId);

    @Query("SELECT b FROM Base b WHERE b.fixedChallenge.id = :challengeId AND b.game.id = b.fixedChallenge.game.id")
    List<Base> findByFixedChallengeId(@Param("challengeId") UUID challengeId);

    boolean existsByIdAndGameId(UUID id, UUID gameId);

    List<Base> findByGameIdAndStageId(UUID gameId, UUID stageId);

    boolean existsByStageIdAndGameIdNot(UUID stageId, UUID gameId);

    @Modifying
    @Query("UPDATE Base b SET b.stageId = null WHERE b.game.id = :gameId AND b.stageId = :stageId")
    void clearStageId(@Param("gameId") UUID gameId, @Param("stageId") UUID stageId);

    @Modifying
    @Query("UPDATE Base b SET b.stageId = :stageId WHERE b.game.id = :gameId")
    void setStageIdForAllInGame(@Param("stageId") UUID stageId, @Param("gameId") UUID gameId);

    @Modifying
    @Query("UPDATE Base b SET b.orderIndex = :orderIndex WHERE b.id = :id AND b.game.id = :gameId")
    void updateOrderIndex(@Param("id") UUID id, @Param("gameId") UUID gameId, @Param("orderIndex") int orderIndex);
}
