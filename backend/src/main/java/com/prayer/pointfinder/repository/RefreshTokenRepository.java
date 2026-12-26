package com.prayer.pointfinder.repository;

import com.prayer.pointfinder.entity.RefreshToken;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface RefreshTokenRepository extends JpaRepository<RefreshToken, UUID> {

    @Modifying
    @Query("DELETE FROM RefreshToken rt WHERE rt.expiresAt < :cutoff")
    int deleteExpiredBefore(@Param("cutoff") Instant cutoff);

    Optional<RefreshToken> findByToken(String token);

    /** The user's tokens that stay valid past the given moment, longest unused first. */
    @Query("SELECT rt.id FROM RefreshToken rt WHERE rt.user.id = :userId AND rt.expiresAt > :after ORDER BY rt.createdAt ASC")
    List<UUID> findIdsExpiringAfter(@Param("userId") UUID userId, @Param("after") Instant after);

    @Modifying
    @Query("DELETE FROM RefreshToken rt WHERE rt.id IN :ids")
    void deleteByIds(@Param("ids") List<UUID> ids);

    @Modifying
    @Query("DELETE FROM RefreshToken rt WHERE rt.user.id = :userId")
    void deleteByUserId(@Param("userId") UUID userId);

    @Modifying
    void deleteByToken(String token);

    @Modifying
    @Query("DELETE FROM RefreshToken t WHERE t.user.id = :userId AND t.token <> :keepToken")
    void deleteByUserIdAndTokenNot(@Param("userId") UUID userId, @Param("keepToken") String keepToken);
}
