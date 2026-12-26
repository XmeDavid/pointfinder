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

    /** The account of a person at the login service. Read the row under {@link #findByIdForBlock} afterwards. */
    @Query("SELECT u.id FROM User u WHERE u.authIssuer = :issuer AND u.authSubject = :subject")
    Optional<UUID> findIdByAuthIdentity(@Param("issuer") String issuer, @Param("subject") String subject);

    /** Ends every access token of the account, without writing back any other column. */
    @org.springframework.data.jpa.repository.Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("UPDATE User u SET u.tokenVersion = u.tokenVersion + 1 WHERE u.id = :id")
    void bumpTokenVersion(@Param("id") UUID id);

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

    String PUSH_CANDIDATES = """
            FROM users u JOIN games g ON g.id = :gameId
            LEFT JOIN operator_notification_settings prefs ON prefs.user_id = u.id AND prefs.game_id = g.id
            WHERE u.push_token IS NOT NULL AND (prefs.id IS NOT NULL OR
            """ + GameOperatorEligibility.ROSTERED + ") AND " + GameOperatorEligibility.PREDICATE;

    @Query(value = "SELECT u.* " + PUSH_CANDIDATES, nativeQuery = true)
    List<User> findGameOperatorsWithPushToken(@Param("gameId") UUID gameId);

    @Query(value = "SELECT DISTINCT u.push_token " + PUSH_CANDIDATES + """
             AND u.push_platform = :platform AND CASE :kind
               WHEN 'CHECK_IN' THEN coalesce(prefs.notify_check_ins, false)
               WHEN 'PENDING' THEN coalesce(prefs.notify_pending_submissions, true) OR coalesce(prefs.notify_all_submissions, false)
               WHEN 'SUBMISSION' THEN coalesce(prefs.notify_all_submissions, false)
               ELSE false END
            """, nativeQuery = true)
    List<String> operatorNoticeTokens(UUID gameId, String platform, String kind);
}
