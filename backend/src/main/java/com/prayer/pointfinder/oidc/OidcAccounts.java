package com.prayer.pointfinder.oidc;

import com.prayer.pointfinder.dto.response.AuthResponse;
import com.prayer.pointfinder.entity.IndividualTier;
import com.prayer.pointfinder.entity.Player;
import com.prayer.pointfinder.entity.SubscriptionStatus;
import com.prayer.pointfinder.entity.User;
import com.prayer.pointfinder.entity.UserRole;
import com.prayer.pointfinder.entity.UserSubscription;
import com.prayer.pointfinder.exception.BadRequestException;
import com.prayer.pointfinder.exception.ConflictException;
import com.prayer.pointfinder.exception.ErrorCode;
import com.prayer.pointfinder.repository.PlayerRepository;
import com.prayer.pointfinder.repository.UserRepository;
import com.prayer.pointfinder.repository.UserSubscriptionRepository;
import com.prayer.pointfinder.service.AuthService;
import com.prayer.pointfinder.service.InviteService;
import com.prayer.pointfinder.service.LoginAttemptService;
import com.prayer.pointfinder.xp.XpService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;

/**
 * Which PointFinder account belongs to a person at the login service.
 *
 * <p>The person is the pair (issuer, subject), never an address: an account that merely holds the
 * same address stays untouched until its owner proves it once with its old password.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class OidcAccounts {

    /** Tables whose rows about a brand-new account say nothing worth keeping. */
    private static final List<String> DISPOSABLE = List.of("refresh_tokens", "oidc_sessions", "oidc_handoffs",
            "user_subscriptions", "password_reset_tokens", "email_change_tokens", "user_tutorial_progress", "operator_presence");

    private final OidcProperties properties;
    private final UserRepository users;
    private final UserSubscriptionRepository subscriptions;
    private final PlayerRepository players;
    private final OidcSessionRepository sessions;
    private final InviteService invites;
    private final AuthService auth;
    private final LoginAttemptService loginAttempts;
    private final PasswordEncoder passwords;
    private final XpService xp;
    private final JdbcTemplate jdbc;
    private final TransactionTemplate transactions;

    /**
     * @param olderAccount somebody else's row, or this person's own from before, still holds the address
     * @param gameId       the game an accepted invitation leads to
     */
    public record SignedIn(User user, UUID sessionId, boolean olderAccount, UUID gameId) {
    }

    /** Finds or creates the account, redeems the invitation and records the sign-in, all or nothing. */
    public SignedIn signIn(OidcClient.Identity identity, boolean organizer, String inviteToken) {
        return retryingOnce(() -> transactions.execute(status -> {
            UUID known = users.findIdByAuthIdentity(identity.issuer(), identity.subject()).orElse(null);
            User user;
            if (known != null) {
                user = users.findByIdForBlock(known).orElseThrow();
                AuthService.ensureNotBlocked(user);
                copyIdentity(user, identity);
            } else {
                user = create(identity);
            }

            boolean olderAccount = known == null && user.hasOlderAccount();
            UUID gameId = null;
            // Somebody new whose address is taken connects the older account first; the invitation
            // then goes to that one instead of to a second, empty account.
            if (inviteToken != null && !olderAccount) {
                if (!identity.emailVerified()) throw new InviteService.InviteNotForYouException();
                gameId = invites.acceptByToken(inviteToken, user);
            }
            if (organizer && !olderAccount && user.getRole() == UserRole.participant) {
                user.setRole(UserRole.operator);
                if (known != null) user.setTokenVersion(user.getTokenVersion() + 1);
            }
            users.saveAndFlush(user);
            UUID sessionId = sessions.saveAndFlush(newSession(user, identity)).getId();
            log.info("[OIDC] operation=signIn userId={} created={} role={} invite={} olderAccount={}",
                    user.getId(), known == null, user.getRole(), inviteToken != null, olderAccount);
            return new SignedIn(user, sessionId, olderAccount, gameId);
        }));
    }

    /** Copies a changed name or address after a check; the login service is where people change them. */
    public void sync(UUID userId, OidcClient.Identity identity) {
        retryingOnce(() -> transactions.execute(status -> {
            users.findByIdForBlock(userId).ifPresent(user -> copyIdentity(user, identity));
            return null;
        }));
    }

    /**
     * Connects an older password account to the person who is signed in, once, on proof of its
     * password. The account made by signing in is dropped if it is still empty; games already
     * played with it move over.
     */
    public AuthResponse connectOlderAccount(User caller, UUID sessionId, String email, String password) {
        if (!properties.enabled() || sessionId == null || caller.getAuthSubject() == null) {
            throw new BadRequestException("Sign in through the login page first", ErrorCode.INVALID_CREDENTIALS);
        }
        if (loginAttempts.isBlocked(email)) {
            throw new BadRequestException("Too many login attempts. Please try again later.");
        }
        User found = users.findByEmailIgnoreCase(email).orElse(null);
        if (found == null || found.getPasswordHash() == null || !passwords.matches(password, found.getPasswordHash())) {
            loginAttempts.recordFailure(email);
            throw new BadRequestException("Invalid credentials", ErrorCode.INVALID_CREDENTIALS);
        }
        loginAttempts.recordSuccess(email);
        AuthResponse response = transactions.execute(status -> connect(caller.getId(), found.getId(), sessionId));
        log.info("[OIDC] operation=connectOlderAccount newUserId={} userId={}", caller.getId(), found.getId());
        return response;
    }

    private AuthResponse connect(UUID newId, UUID olderId, UUID sessionId) {
        if (newId.equals(olderId)) throw alreadyConnected();
        // Always in the same order, so two attempts at once cannot wait for each other.
        List.of(newId, olderId).stream().sorted().forEach(users::findByIdForBlock);
        User fresh = users.findById(newId).orElseThrow(() -> new BadRequestException("User not found"));
        User older = users.findById(olderId).orElseThrow(() -> new BadRequestException("User not found"));
        AuthService.ensureNotBlocked(fresh);
        AuthService.ensureNotBlocked(older);
        if (older.getAuthSubject() != null) throw alreadyConnected();
        if (!sessions.existsById(sessionId)) throw new BadRequestException("Session ended", ErrorCode.INVALID_CREDENTIALS);

        for (Player played : players.findByUserIdOrderByCreatedAtDesc(newId)) {
            if (players.findByUserIdAndGameId(olderId, played.getGame().getId()).isPresent()) throw notEmpty();
            played.setUser(older);
            players.saveAndFlush(played);
            xp.reassignPlayer(played.getId(), olderId);
        }
        requireEmpty(newId);

        String issuer = fresh.getAuthIssuer();
        String subject = fresh.getAuthSubject();
        String loginEmail = fresh.contactEmail();
        String name = fresh.getName();
        boolean organizer = fresh.getRole() == UserRole.operator;
        sessions.giveTo(sessionId, olderId);
        // The rest of the new account (its other sessions, its free plan row) goes with it.
        users.deleteById(newId);
        users.flush();

        older = users.findById(olderId).orElseThrow();
        older.setAuthIssuer(issuer);
        older.setAuthSubject(subject);
        older.setName(name);
        older.setEmailVerified(true);
        if (organizer && older.getRole() == UserRole.participant) older.setRole(UserRole.operator);
        copyEmail(older, loginEmail);
        users.saveAndFlush(older);
        return auth.openSession(older, sessionId);
    }

    /**
     * Refuses to drop an account that owns anything. Asks the database which tables point at
     * accounts instead of listing them, so a table added later counts without a change here.
     */
    private void requireEmpty(UUID userId) {
        List<Map<String, Object>> references = jdbc.queryForList("""
                SELECT c.conrelid::regclass::text AS tbl, quote_ident(a.attname) AS col
                FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
                WHERE c.contype = 'f' AND c.confrelid = 'users'::regclass
                """);
        for (Map<String, Object> reference : references) {
            String table = (String) reference.get("tbl");
            if (DISPOSABLE.contains(table)) continue;
            Boolean used = jdbc.queryForObject("SELECT EXISTS (SELECT 1 FROM " + table + " WHERE " + reference.get("col") + " = ?)",
                    Boolean.class, userId);
            if (Boolean.TRUE.equals(used)) throw notEmpty();
        }
        boolean plan = subscriptions.findByUserId(userId).filter(sub -> sub.getTier() != IndividualTier.free
                || sub.getStripeCustomerId() != null || sub.getStripeSubscriptionId() != null).isPresent();
        if (plan) throw notEmpty();
    }

    private User create(OidcClient.Identity identity) {
        User user = User.builder()
                .email(unusedEmail())
                .name(nameOf(identity))
                .role(UserRole.participant)
                .emailVerified(identity.emailVerified())
                .authIssuer(identity.issuer())
                .authSubject(identity.subject())
                .build();
        copyIdentity(user, identity);
        user = users.saveAndFlush(user);
        // Every account owns a free personal plan row so billing lookups never miss.
        subscriptions.save(UserSubscription.builder().user(user).tier(IndividualTier.free)
                .status(SubscriptionStatus.active).build());
        return user;
    }

    private void copyIdentity(User user, OidcClient.Identity identity) {
        if (identity.name() != null) user.setName(nameOf(identity));
        if (identity.email() == null || !identity.emailVerified() || identity.email().length() > 255) return;
        user.setEmailVerified(true);
        copyEmail(user, identity.email());
    }

    /**
     * The address is taken over only when it is free. While another account holds it, this account
     * keeps the one it has: {@link User#contactEmail()} is what everybody sees either way.
     */
    private void copyEmail(User user, String email) {
        user.setLoginEmail(email);
        if (email.equalsIgnoreCase(user.getEmail())) return;
        // Asked of the table, not through the entities: a flush here would write the row half done.
        Boolean taken = jdbc.queryForObject("SELECT EXISTS (SELECT 1 FROM users WHERE lower(email) = lower(?))", Boolean.class, email);
        if (!Boolean.TRUE.equals(taken)) user.setEmail(email);
    }

    private static OidcSession newSession(User user, OidcClient.Identity identity) {
        java.time.Instant now = java.time.Instant.now();
        return OidcSession.builder().userId(user.getId()).subject(identity.subject())
                .refreshToken(identity.refreshToken()).idToken(identity.idToken())
                .confirmedAt(now).checkAt(now.plus(OidcSessions.CHECK_EVERY)).build();
    }

    private static String nameOf(OidcClient.Identity identity) {
        String name = identity.name() != null ? identity.name().strip()
                : identity.email() != null ? identity.email().split("@")[0] : "PointFinder";
        return name.length() > 255 ? name.substring(0, 255) : name;
    }

    /** Stands in for an address that is taken. {@code .invalid} never receives mail and nobody can own it. */
    private static String unusedEmail() {
        return "account-" + UUID.randomUUID() + "@pointfinder.invalid";
    }

    /** Two sign-ins at once can both decide on the same free address or person; the second one looks again. */
    private static <T> T retryingOnce(Supplier<T> work) {
        try {
            return work.get();
        } catch (DataIntegrityViolationException ex) {
            return work.get();
        }
    }

    private static ConflictException alreadyConnected() {
        return new ConflictException("This account is already connected", ErrorCode.OLDER_ACCOUNT_ALREADY_CONNECTED);
    }

    private static ConflictException notEmpty() {
        return new ConflictException("This account is already in use", ErrorCode.ACCOUNT_NOT_EMPTY);
    }
}
