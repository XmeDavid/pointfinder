package com.prayer.pointfinder.repository;

import com.prayer.pointfinder.entity.Resource;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.UUID;

public interface ResourceRepository extends JpaRepository<Resource, UUID> {
    @Query("""
            select r from Resource r where r.id in :ids and (
                (r.game.id = :gameId and r.organization is null) or
                (r.game is null and r.organization.id = :orgId and (:admin = true or exists (
                    select m.id from OrgMembership m where m.organization = r.organization and m.user.id = :userId))))
            """)
    List<Resource> findEmbeddable(@Param("ids") java.util.Set<UUID> ids, @Param("gameId") UUID gameId,
                                  @Param("orgId") UUID orgId, @Param("userId") UUID userId, @Param("admin") boolean admin);

    List<Resource> findByFolderId(UUID folderId);
    List<Resource> findByOrganizationIdAndGameIdIsNull(UUID orgId);
    List<Resource> findByOrganizationIdAndGameIdIsNullAndFolderId(UUID orgId, UUID folderId);
    List<Resource> findByGameId(UUID gameId);
    List<Resource> findByGameIdAndFolderId(UUID gameId, UUID folderId);
    List<Resource> findByGameIdAndSharedWithPlayersTrue(UUID gameId);
    List<Resource> findByOrganizationIdAndGameIdIsNullAndNameContainingIgnoreCase(UUID orgId, String name);
    List<Resource> findByGameIdAndNameContainingIgnoreCase(UUID gameId, String name);

    @Query("SELECT COALESCE(SUM(r.sizeBytes), 0) FROM Resource r WHERE r.organization.id = :orgId")
    long sumSizeBytesByOrganizationId(@Param("orgId") UUID orgId);

    @Query("SELECT COALESCE(SUM(r.sizeBytes), 0) FROM Resource r WHERE r.game.id = :gameId AND r.organization IS NULL")
    long sumSizeBytesByGameIdAndOrganizationIsNull(@Param("gameId") UUID gameId);

    @Query("SELECT COALESCE(SUM(r.sizeBytes), 0) FROM Resource r WHERE r.createdBy.id = :userId AND r.organization IS NULL")
    long sumSizeBytesByCreatedByIdAndOrganizationIsNull(@Param("userId") UUID userId);
}
