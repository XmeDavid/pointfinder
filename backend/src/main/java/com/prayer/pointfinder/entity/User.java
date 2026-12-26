package com.prayer.pointfinder.entity;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;

import java.time.Instant;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;

@Entity
@Table(name = "users")
@Getter @Setter
@NoArgsConstructor @AllArgsConstructor
@Builder
public class User {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(nullable = false, unique = true)
    private String email;

    @Column(nullable = false)
    private String name;

    /** Null for an account that only ever signed in through the login service. */
    @Column(name = "password_hash")
    private String passwordHash;

    /** Who this is at the login service, together with {@link #authSubject}. Null while not connected. */
    @Column(name = "auth_issuer")
    private String authIssuer;

    @Column(name = "auth_subject")
    private String authSubject;

    /** The address the login service last reported. See {@link #contactEmail()}. */
    @Column(name = "login_email")
    private String loginEmail;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, columnDefinition = "user_role")
    private UserRole role;

    @Column(name = "push_token")
    private String pushToken;

    @Enumerated(EnumType.STRING)
    @Column(name = "push_platform")
    private PushPlatform pushPlatform;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    /**
     * Monotonically-increasing version used to invalidate JWTs issued before
     * a security-sensitive event (password reset, role change, or explicit
     * logout-everywhere). Every issued token embeds this value; the
     * authentication filter rejects any token whose embedded version is less
     * than the user's current version.
     *
     * <p>Defaults to 0 for backward compatibility with pre-V54 rows. Bumps
     * happen inside the same transaction that mutates the triggering field
     * (password, role) so a token minted before the bump can never outlive
     * the commit.
     */
    @Builder.Default
    @Column(name = "token_version", nullable = false)
    private Integer tokenVersion = 0;

    /** False only for participant self-signups until they open the verification email. */
    @Builder.Default
    @Column(name = "email_verified", nullable = false)
    private Boolean emailVerified = true;

    /** Set when a platform admin blocks the account: no sign-in, no session, listings held. */
    @Column(name = "blocked_at")
    private Instant blockedAt;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "blocked_by")
    private User blockedBy;

    @Column(name = "blocked_reason", length = 500)
    private String blockedReason;

    /**
     * The address to show and to write to. {@link #email} is only unique bookkeeping once the
     * login service owns the address: it lags behind while another account still holds it.
     */
    public String contactEmail() {
        return loginEmail != null ? loginEmail : email;
    }

    /** Another account still holds the address this person signs in with. */
    public boolean hasOlderAccount() {
        return loginEmail != null && !loginEmail.equalsIgnoreCase(email);
    }

    public boolean isBlocked() {
        return blockedAt != null;
    }

    @ManyToMany(mappedBy = "operators")
    @Builder.Default
    private Set<Game> operatedGames = new HashSet<>();
}
