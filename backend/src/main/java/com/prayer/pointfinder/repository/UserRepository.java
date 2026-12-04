package com.prayer.pointfinder.repository;

import com.prayer.pointfinder.entity.User;
import com.prayer.pointfinder.entity.UserRole;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface UserRepository extends JpaRepository<User, UUID> {

    Optional<User> findByEmail(String email);

    /**
     * Account-row locks that serialize a block with that account's in-flight publish.
     * Lock order is always account row, then game row. The block takes FOR NO KEY UPDATE
     * (what its own row update takes anyway), not FOR UPDATE: inserts referencing the user
     * take FOR KEY SHARE on this row, and FOR UPDATE would deadlock with a request that
     * holds a game row and writes an audit row for this account.
     */
    @Query(value = "SELECT * FROM users WHERE id = :id FOR NO KEY UPDATE", nativeQuery = true)
    Optional<User> findByIdForBlock(@Param("id") UUID id);

    /**
     * Locks the account row (same lock as a block) and reports its state as committed now:
     * "blocked", "claimed" (verified or no longer a participant) or "parked". An invite
     * takeover decides on this, not on an entity read before a concurrent block committed.
     */
    @Query(value = """
            SELECT CASE WHEN blocked_at IS NOT NULL THEN 'blocked'
                        WHEN email_verified OR CAST(role AS text) <> 'participant' THEN 'claimed'
                        ELSE 'parked' END
            FROM users WHERE id = :id FOR NO KEY UPDATE
            """, nativeQuery = true)
    Optional<String> lockParkedAccountState(@Param("id") UUID id);

    /** Committed token version; read after {@link #lockParkedAccountState} so it cannot move. */
    @Query(value = "SELECT COALESCE(token_version, 0) FROM users WHERE id = :id", nativeQuery = true)
    int currentTokenVersion(@Param("id") UUID id);

    @Lock(LockModeType.PESSIMISTIC_READ)
    @Query("SELECT u FROM User u WHERE u.id = :id")
    Optional<User> findByIdForShare(@Param("id") UUID id);

    /**
     * Email matching for the paths where the address was typed by someone
     * else — an admin standing a club up, an invitee registering. Addresses
     * are case-insensitive in practice, so an exact match there silently
     * creates an invite nobody can accept.
     */
    Optional<User> findByEmailIgnoreCase(String email);

    boolean existsByEmail(String email);

    boolean existsByEmailIgnoreCase(String email);

    List<User> findByRole(UserRole role);

    @Query("SELECT u FROM User u WHERE LOWER(u.name) LIKE LOWER(CONCAT('%', :search, '%')) OR LOWER(u.email) LIKE LOWER(CONCAT('%', :search, '%'))")
    Page<User> searchByNameOrEmail(@Param("search") String search, Pageable pageable);

    @Query("""
            SELECT DISTINCT u
            FROM Game g
            JOIN g.operators u
            WHERE g.id = :gameId
              AND u.pushToken IS NOT NULL
              AND (u.role = com.prayer.pointfinder.entity.UserRole.admin OR g.createdBy IS NULL OR u.id <> g.createdBy.id
                   OR g.organization IS NULL OR g.creatorExplicitlyInvited = true
                   OR EXISTS (SELECT m.id FROM OrgMembership m WHERE m.organization = g.organization AND m.user = u))
            """)
    List<User> findGameOperatorsWithPushToken(@Param("gameId") UUID gameId);
}
