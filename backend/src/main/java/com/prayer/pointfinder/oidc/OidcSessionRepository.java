package com.prayer.pointfinder.oidc;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.UUID;

public interface OidcSessionRepository extends JpaRepository<OidcSession, UUID> {

    /**
     * Takes the turn to ask the login service. One caller on one instance gets 1; everybody else
     * gets 0 until {@code retryAt}, which is also when the turn frees itself after a crash.
     */
    @Transactional
    @Modifying
    @Query("UPDATE OidcSession s SET s.checkAt = :retryAt WHERE s.id = :id AND s.checkAt <= :now")
    int claimCheck(@Param("id") UUID id, @Param("now") Instant now, @Param("retryAt") Instant retryAt);

    /** 0 when the person signed out while the login service was answering. */
    @Modifying(flushAutomatically = true)
    @Query("""
            UPDATE OidcSession s SET s.refreshToken = :refreshToken, s.idToken = :idToken,
                   s.confirmedAt = :now, s.checkAt = :checkAt WHERE s.id = :id
            """)
    int confirm(@Param("id") UUID id, @Param("refreshToken") String refreshToken, @Param("idToken") String idToken,
                @Param("now") Instant now, @Param("checkAt") Instant checkAt);

    /** The database takes every PointFinder session and unused handoff of this sign-in with it. */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("DELETE FROM OidcSession s WHERE s.id = :id")
    int end(@Param("id") UUID id);

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("UPDATE OidcSession s SET s.userId = :userId WHERE s.id = :id")
    int giveTo(@Param("id") UUID id, @Param("userId") UUID userId);

    /** Sign-ins no PointFinder session or handoff uses any more. */
    @Modifying
    @Query(value = """
            DELETE FROM oidc_sessions s WHERE s.created_at < :before
              AND NOT EXISTS (SELECT 1 FROM refresh_tokens r WHERE r.oidc_session_id = s.id)
              AND NOT EXISTS (SELECT 1 FROM oidc_handoffs h WHERE h.oidc_session_id = s.id)
            """, nativeQuery = true)
    int deleteUnused(@Param("before") Instant before);
}
