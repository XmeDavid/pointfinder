package com.prayer.pointfinder.entity;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.DynamicUpdate;

import java.time.Instant;
import java.util.*;

@Entity
@DynamicUpdate
@Table(name = "games")
@Getter @Setter
@NoArgsConstructor @AllArgsConstructor
@Builder
public class Game {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(nullable = false)
    private String name;

    @Column(nullable = false, columnDefinition = "TEXT")
    private String description;

    @Column(name = "start_date")
    private Instant startDate;

    @Column(name = "end_date")
    private Instant endDate;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, columnDefinition = "game_status")
    private GameStatus status;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "created_by", nullable = false)
    private User createdBy;

    @Column(name = "creator_explicitly_invited", nullable = false)
    private boolean creatorExplicitlyInvited;

    public void grantOperator(User operator) {
        operators.add(operator);
        if (createdBy != null && createdBy.getId().equals(operator.getId())) creatorExplicitlyInvited = true;
    }

    public boolean hasImplicitCreatorSlot(UUID userId) {
        return organization != null && createdBy != null && createdBy.getId().equals(userId) && !creatorExplicitlyInvited
                && operators.stream().anyMatch(operator -> operator.getId().equals(userId));
    }

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "org_id")
    private Organization organization;

    @ManyToMany
    @JoinTable(
        name = "game_operators",
        joinColumns = @JoinColumn(name = "game_id"),
        inverseJoinColumns = @JoinColumn(name = "user_id")
    )
    @Builder.Default
    private Set<User> operators = new HashSet<>();

    @OneToMany(mappedBy = "game", cascade = {CascadeType.PERSIST, CascadeType.MERGE}, orphanRemoval = true)
    @Builder.Default
    private List<Base> bases = new ArrayList<>();

    @OneToMany(mappedBy = "game", cascade = {CascadeType.PERSIST, CascadeType.MERGE}, orphanRemoval = true)
    @Builder.Default
    private List<Challenge> challenges = new ArrayList<>();

    @OneToMany(mappedBy = "game", cascade = {CascadeType.PERSIST, CascadeType.MERGE}, orphanRemoval = true)
    @Builder.Default
    private List<Team> teams = new ArrayList<>();

    @Column(name = "uniform_assignment", nullable = false)
    @Builder.Default
    private Boolean uniformAssignment = false;

    @Column(name = "enforce_base_order", nullable = false)
    @Builder.Default
    private Boolean enforceBaseOrder = false;

    @Column(name = "broadcast_enabled", nullable = false)
    @Builder.Default
    private Boolean broadcastEnabled = false;

    @Column(name = "broadcast_code", length = 10)
    private String broadcastCode;

    /** PF-03: an operator-side multiplier on XP for featured games; 1 for everyone else. */
    @Builder.Default
    @Column(name = "xp_featured_multiplier", nullable = false, precision = 4, scale = 2)
    private java.math.BigDecimal xpFeaturedMultiplier = java.math.BigDecimal.ONE;

    @Column(name = "tile_source", nullable = false, length = 50)
    @Builder.Default
    private String tileSource = "osm-classic";

    @Enumerated(EnumType.STRING)
    @Column(name = "unlock_trigger", nullable = false, length = 20)
    @Builder.Default
    private UnlockTrigger unlockTrigger = UnlockTrigger.CHECK_IN;

    /**
     * Check-in method copied onto every base created in this game. Editable
     * during setup, read-only once the game is live.
     */
    @Enumerated(EnumType.STRING)
    @Column(name = "default_check_in_method", nullable = false, length = 16)
    @Builder.Default
    private CheckInMethod defaultCheckInMethod = CheckInMethod.NFC;

    /**
     * Default radius in metres for location bases that do not override it.
     * Clamped to 5..200 on write.
     */
    @Column(name = "default_check_in_radius_m", nullable = false)
    @Builder.Default
    private Integer defaultCheckInRadiusM = 15;

    /**
     * Set when this is a practice game created by a tutorial (the scenario id).
     * Practice games sit outside the personal active-game quota, take a single
     * player, and are ended by the scheduler at {@link #tutorialExpiresAt}.
     * "Keep" clears both fields and the game becomes a normal one.
     */
    @Column(name = "tutorial_scenario", length = 64)
    private String tutorialScenario;

    /**
     * OW-33: ISO 639-1 code of the language the organizer wrote the game's
     * content in (bases, challenges, documents). Null means unknown, never
     * "any"; it is shown where accounts choose or join a game.
     */
    @Column(name = "content_language", length = 8)
    private String contentLanguage;

    @Column(name = "tutorial_expires_at")
    private Instant tutorialExpiresAt;

    public boolean isPracticeGame() {
        return tutorialScenario != null;
    }

    /**
     * Monotonically-increasing state version for the snapshot / realtime
     * recovery contract (P0 Track 2 Slice 1).
     *
     * <p>Bumped by {@code GameEventBroadcaster} via
     * {@code GameRepository.incrementStateVersion} whenever a state-mutating,
     * snapshot-relevant event is broadcast for the game: {@code game_status},
     * {@code game_config}, {@code activity}, {@code submission_status},
     * {@code leaderboard}, {@code notification}. Transient high-frequency
     * events ({@code location}, {@code presence}) deliberately do NOT bump.
     *
     * <p>This is a plain field — NOT a Hibernate {@code @Version} column.
     * JPA optimistic locking would change save semantics at every mutation
     * site, which we explicitly do not want. The increment is performed by a
     * dedicated native UPDATE ... RETURNING statement so it stays atomic under
     * concurrency.
     *
     * <p>Clients store the last version they observed via realtime, then on
     * reconnect / foreground / missed event, call
     * {@code GET /api/games/{id}/snapshot} and compare the snapshot's
     * {@code stateVersion} with their cached value to decide whether to
     * replace cached state wholesale.
     */
    @Column(name = "state_version", nullable = false)
    @Builder.Default
    private Long stateVersion = 0L;

    @Builder.Default
    @Column(name = "quiz_run_id", nullable = false)
    private UUID quizRunId = UUID.randomUUID();

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;
}
