package com.prayer.pointfinder.oidc;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.hibernate.annotations.CreationTimestamp;

import java.time.Instant;
import java.util.UUID;

/** One sign-in at the login service. Every PointFinder session that came from it points here. */
@Entity
@Table(name = "oidc_sessions")
@Getter @Setter
@NoArgsConstructor @AllArgsConstructor
@Builder
public class OidcSession {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(name = "user_id", nullable = false)
    private UUID userId;

    @Column(nullable = false)
    private String subject;

    @Column(name = "refresh_token", nullable = false, columnDefinition = "text")
    private String refreshToken;

    @Column(name = "id_token", nullable = false, columnDefinition = "text")
    private String idToken;

    /** When the login service last said this sign-in is still good. */
    @Column(name = "confirmed_at", nullable = false)
    private Instant confirmedAt;

    /** When to ask it again. */
    @Column(name = "check_at", nullable = false)
    private Instant checkAt;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;
}
