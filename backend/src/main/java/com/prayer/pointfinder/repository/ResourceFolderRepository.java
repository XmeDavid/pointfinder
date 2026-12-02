package com.prayer.pointfinder.repository;

import com.prayer.pointfinder.entity.ResourceFolder;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface ResourceFolderRepository extends JpaRepository<ResourceFolder, UUID> {
    @Query(value = "select * from resource_folders where id = :id for update", nativeQuery = true)
    Optional<ResourceFolder> findByIdForUpdate(@Param("id") UUID id);

    List<ResourceFolder> findByOrganizationIdAndGameIdIsNull(UUID orgId);
    List<ResourceFolder> findByGameId(UUID gameId);
    List<ResourceFolder> findByParentId(UUID parentId);
    boolean existsByParentId(UUID parentId);
}
