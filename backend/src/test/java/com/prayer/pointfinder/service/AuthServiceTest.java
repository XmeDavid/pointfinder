package com.prayer.pointfinder.service;

import com.prayer.pointfinder.dto.request.LoginRequest;
import com.prayer.pointfinder.dto.request.RegisterRequest;
import com.prayer.pointfinder.dto.response.AuthResponse;
import com.prayer.pointfinder.entity.*;
import com.prayer.pointfinder.exception.BadRequestException;
import com.prayer.pointfinder.repository.EmailChangeTokenRepository;
import com.prayer.pointfinder.repository.OperatorInviteRepository;
import com.prayer.pointfinder.repository.PasswordResetTokenRepository;
import com.prayer.pointfinder.repository.RefreshTokenRepository;
import com.prayer.pointfinder.repository.UserRepository;
import com.prayer.pointfinder.repository.UserSubscriptionRepository;
import com.prayer.pointfinder.security.JwtTokenProvider;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class AuthServiceTest {

    @Mock private UserRepository userRepository;
    @Mock private RefreshTokenRepository refreshTokenRepository;
    @Mock private PasswordResetTokenRepository passwordResetTokenRepository;
    @Mock private OperatorInviteRepository inviteRepository;
    @Mock private PasswordEncoder passwordEncoder;
    @Mock private JwtTokenProvider tokenProvider;
    @Mock private EmailService emailService;
    @Mock private LoginAttemptService loginAttemptService;
    @Mock private EmailChangeTokenRepository emailChangeTokenRepository;
    @Mock private UserSubscriptionRepository userSubRepository;

    // Registering through a game invite answers to the per-game operator limit.
    @Mock private QuotaService quotaService;
    @Mock private com.prayer.pointfinder.repository.PlayerRepository playerRepository;
    @InjectMocks private AuthService authService;

    private User testUser;

    @BeforeEach
    void setUp() {
        testUser = User.builder()
                .id(UUID.randomUUID())
                .email("operator@example.com")
                .name("Operator")
                .passwordHash("encoded-hash")
                .role(UserRole.operator)
                .createdAt(Instant.now())
                .build();
    }

    // --- Helper methods ---

    private void stubTokenGeneration() {
        when(tokenProvider.generateAccessToken(any(), anyString(), anyString(), anyInt(), any(Instant.class))).thenReturn("access-token");
        when(tokenProvider.generateRefreshTokenString()).thenReturn("refresh-token");
        when(tokenProvider.getRefreshTokenExpirationMs()).thenReturn(604800000L);
        when(refreshTokenRepository.save(any(RefreshToken.class))).thenAnswer(inv -> inv.getArgument(0));
        when(refreshTokenRepository.countByUserId(any())).thenReturn(1L);
    }

    @Nested
    class Login {

        @Test
        void successfulLogin() {
            when(loginAttemptService.isBlocked("operator@example.com")).thenReturn(false);
            when(userRepository.findByEmail("operator@example.com")).thenReturn(Optional.of(testUser));
            when(passwordEncoder.matches("Password1", testUser.getPasswordHash())).thenReturn(true);
            stubTokenGeneration();

            LoginRequest request = new LoginRequest();
            request.setEmail("operator@example.com");
            request.setPassword("Password1");

            Instant before = Instant.now();
            AuthResponse response = authService.login(request);

            assertNotNull(response);
            verify(refreshTokenRepository).save(argThat(row -> row.getSessionStartedAt() != null
                    && !row.getSessionStartedAt().isBefore(before) && !row.getSessionStartedAt().isAfter(Instant.now())));
            verify(loginAttemptService).recordSuccess("operator@example.com");
        }

        @Test
        void loginBlockedAfterTooManyAttempts() {
            when(loginAttemptService.isBlocked("operator@example.com")).thenReturn(true);

            LoginRequest request = new LoginRequest();
            request.setEmail("operator@example.com");
            request.setPassword("Password1");

            BadRequestException ex = assertThrows(BadRequestException.class, () -> authService.login(request));
            assertTrue(ex.getMessage().contains("Too many login attempts"));
            verify(userRepository, never()).findByEmail(any());
        }

        @Test
        void loginRecordsFailureOnBadCredentials() {
            when(loginAttemptService.isBlocked("operator@example.com")).thenReturn(false);
            when(userRepository.findByEmail("operator@example.com")).thenReturn(Optional.of(testUser));
            when(passwordEncoder.matches("wrong", testUser.getPasswordHash())).thenReturn(false);

            LoginRequest request = new LoginRequest();
            request.setEmail("operator@example.com");
            request.setPassword("wrong");

            assertThrows(BadCredentialsException.class, () -> authService.login(request));
            verify(loginAttemptService).recordFailure("operator@example.com");
        }

        @Test
        void loginRecordsFailureOnUserNotFound() {
            when(loginAttemptService.isBlocked("unknown@example.com")).thenReturn(false);
            when(userRepository.findByEmail("unknown@example.com")).thenReturn(Optional.empty());

            LoginRequest request = new LoginRequest();
            request.setEmail("unknown@example.com");
            request.setPassword("Password1");

            assertThrows(BadCredentialsException.class, () -> authService.login(request));
            verify(loginAttemptService).recordFailure("unknown@example.com");
        }
    }

    @Nested
    class Register {

        @Test
        void registerRejectsAlreadyUsedInvite() {
            OperatorInvite invite = OperatorInvite.builder()
                    .id(UUID.randomUUID())
                    .token("tok123")
                    .email("new@test.com")
                    .status(InviteStatus.accepted)
                    .build();

            when(inviteRepository.findByToken("tok123")).thenReturn(Optional.of(invite));

            RegisterRequest request = new RegisterRequest();
            request.setEmail("new@test.com");
            request.setName("New");
            request.setPassword("Password1");

            assertThrows(BadRequestException.class, () -> authService.register("tok123", request));
            verify(userRepository, never()).save(any());
        }

        @Test
        void registerRejectsDuplicateEmail() {
            OperatorInvite invite = OperatorInvite.builder()
                    .id(UUID.randomUUID())
                    .token("tok123")
                    .email("dup@test.com")
                    .status(InviteStatus.pending)
                    .build();

            when(inviteRepository.findByToken("tok123")).thenReturn(Optional.of(invite));
            when(userRepository.existsByEmailIgnoreCase("dup@test.com")).thenReturn(true);

            RegisterRequest request = new RegisterRequest();
            request.setEmail("dup@test.com");
            request.setName("Dup");
            request.setPassword("Password1");

            assertThrows(BadRequestException.class, () -> authService.register("tok123", request));
            verify(userRepository, never()).save(any());
        }

        @Test
        void registerRejectsEmailMismatch() {
            OperatorInvite invite = OperatorInvite.builder()
                    .id(UUID.randomUUID())
                    .email("invited@example.com")
                    .token("invite-token")
                    .status(InviteStatus.pending)
                    .invitedBy(testUser)
                    .build();

            when(inviteRepository.findByToken("invite-token")).thenReturn(Optional.of(invite));

            RegisterRequest request = new RegisterRequest();
            request.setName("New User");
            request.setEmail("different@example.com");
            request.setPassword("Password1");

            BadRequestException ex = assertThrows(BadRequestException.class,
                    () -> authService.register("invite-token", request));
            assertEquals("Email does not match the invitation", ex.getMessage());
        }

        @Test
        void registerAcceptsCaseInsensitiveEmailMatch() {
            OperatorInvite invite = OperatorInvite.builder()
                    .id(UUID.randomUUID())
                    .email("Invited@Example.com")
                    .token("invite-token")
                    .status(InviteStatus.pending)
                    .invitedBy(testUser)
                    .build();

            when(inviteRepository.findByToken("invite-token")).thenReturn(Optional.of(invite));
            when(userRepository.existsByEmailIgnoreCase("invited@example.com")).thenReturn(false);
            when(passwordEncoder.encode(anyString())).thenReturn("encoded");
            when(userRepository.save(any(User.class))).thenAnswer(inv -> {
                User u = inv.getArgument(0);
                u.setId(UUID.randomUUID());
                u.setCreatedAt(Instant.now());
                return u;
            });
            when(inviteRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));
            stubTokenGeneration();

            RegisterRequest request = new RegisterRequest();
            request.setName("New User");
            request.setEmail("invited@example.com");
            request.setPassword("Password1");

            AuthResponse response = authService.register("invite-token", request);
            assertNotNull(response);
        }
    }

    @Nested
    class PasswordValidation {

        @Test
        void rejectsShortPassword() {
            BadRequestException ex = assertThrows(BadRequestException.class,
                    () -> authService.validatePassword("Short1"));
            assertTrue(ex.getMessage().contains("at least 8 characters"));
        }

        @Test
        void rejectsTooLongPassword() {
            String longPassword = "A1" + "a".repeat(127);
            BadRequestException ex = assertThrows(BadRequestException.class,
                    () -> authService.validatePassword(longPassword));
            assertTrue(ex.getMessage().contains("128 characters"));
        }

        @Test
        void rejectsPasswordWithoutUppercase() {
            BadRequestException ex = assertThrows(BadRequestException.class,
                    () -> authService.validatePassword("password1"));
            assertTrue(ex.getMessage().contains("uppercase"));
        }

        @Test
        void rejectsPasswordWithoutDigit() {
            BadRequestException ex = assertThrows(BadRequestException.class,
                    () -> authService.validatePassword("Password"));
            assertTrue(ex.getMessage().contains("digit"));
        }

        @Test
        void acceptsValidPassword() {
            // Should not throw
            authService.validatePassword("Password1");
        }

        @Test
        void acceptsMinLengthPassword() {
            authService.validatePassword("Passwor1");
        }

        @Test
        void acceptsMaxLengthPassword() {
            String password = "A1" + "a".repeat(126);
            authService.validatePassword(password);
        }
    }

    @Nested
    class RefreshTokenLimits {

        @Test
        void refreshTokenRejectsExpiredToken() {
            RefreshToken expired = RefreshToken.builder()
                    .id(UUID.randomUUID())
                    .token("expired-token")
                    .expiresAt(Instant.now().minusSeconds(3600))
                    .user(User.builder().id(UUID.randomUUID()).build())
                    .build();

            when(refreshTokenRepository.findByToken("expired-token")).thenReturn(Optional.of(expired));

            assertThrows(BadRequestException.class, () -> authService.refreshToken("expired-token"));
            verify(refreshTokenRepository).delete(expired);
        }

        @Test
        void refreshTokenRejectsExpiredSession() {
            RefreshToken storedToken = RefreshToken.builder()
                    .id(UUID.randomUUID())
                    .user(testUser)
                    .token("old-token")
                    .expiresAt(Instant.now().plus(7, ChronoUnit.DAYS))
                    .createdAt(Instant.now())
                    .sessionStartedAt(Instant.now().minus(31, ChronoUnit.DAYS))
                    .build();

            when(refreshTokenRepository.findByToken("old-token")).thenReturn(Optional.of(storedToken));

            BadRequestException ex = assertThrows(BadRequestException.class,
                    () -> authService.refreshToken("old-token"));
            assertTrue(ex.getMessage().contains("Session expired"));
            verify(refreshTokenRepository).delete(storedToken);
        }

        @Test
        void refreshTokenAcceptsRecentSession() {
            Instant familyStart = Instant.now().minus(5, ChronoUnit.DAYS);
            RefreshToken storedToken = RefreshToken.builder()
                    .id(UUID.randomUUID())
                    .user(testUser)
                    .token("recent-token")
                    .expiresAt(Instant.now().plus(7, ChronoUnit.DAYS))
                    .createdAt(Instant.now())
                    .sessionStartedAt(familyStart)
                    .build();

            when(refreshTokenRepository.findByToken("recent-token")).thenReturn(Optional.of(storedToken));
            stubTokenGeneration();

            Instant before = Instant.now();
            AuthResponse response = authService.refreshToken("recent-token");
            assertNotNull(response);
            assertTrue(!storedToken.getExpiresAt().isBefore(before.plusSeconds(30))
                    && !storedToken.getExpiresAt().isAfter(Instant.now().plusSeconds(30)));
            verify(refreshTokenRepository).save(argThat(row -> row != storedToken && familyStart.equals(row.getSessionStartedAt())
                    && !row.getExpiresAt().isBefore(before.plus(7, ChronoUnit.DAYS))
                    && !row.getExpiresAt().isAfter(Instant.now().plus(7, ChronoUnit.DAYS))));
        }

        @Test
        void theFinalRotationAndGraceCannotExtendTheFamilyDeadline() {
            Instant deadline = Instant.now().plusSeconds(20);
            Instant start = deadline.minus(30, ChronoUnit.DAYS);
            RefreshToken parent = RefreshToken.builder().user(testUser).token("parent").createdAt(Instant.now())
                    .sessionStartedAt(start).expiresAt(Instant.now().plusSeconds(600)).build();
            when(refreshTokenRepository.findByToken("parent")).thenReturn(Optional.of(parent));
            stubTokenGeneration();

            authService.refreshToken("parent");

            assertEquals(deadline, parent.getExpiresAt());
            verify(tokenProvider).generateAccessToken(testUser.getId(), testUser.getEmail(), testUser.getRole().name(), 0, deadline);
            verify(refreshTokenRepository).save(argThat(row -> row != parent && start.equals(row.getSessionStartedAt())
                    && deadline.equals(row.getExpiresAt())));
        }

        @Test
        void retryDuringGraceKeepsThePredecessorsEarlierExpiry() {
            Instant now = Instant.now();
            Instant expiry = now.plusSeconds(15);
            RefreshToken parent = RefreshToken.builder().user(testUser).token("parent").createdAt(now)
                    .sessionStartedAt(now.minus(5, ChronoUnit.DAYS)).expiresAt(expiry).build();
            when(refreshTokenRepository.findByToken("parent")).thenReturn(Optional.of(parent));
            stubTokenGeneration();

            assertNotNull(authService.refreshToken("parent").refreshToken());
            assertEquals(expiry, parent.getExpiresAt());
        }

        @Test
        void enforcesMaxConcurrentTokens() {
            // Setup: user already has 5 tokens, refreshing creates a 6th
            RefreshToken storedToken = RefreshToken.builder()
                    .id(UUID.randomUUID())
                    .user(testUser)
                    .token("current-token")
                    .expiresAt(Instant.now().plus(7, ChronoUnit.DAYS))
                    .createdAt(Instant.now().minus(1, ChronoUnit.DAYS))
                    .sessionStartedAt(Instant.now().minus(2, ChronoUnit.DAYS))
                    .build();

            when(refreshTokenRepository.findByToken("current-token")).thenReturn(Optional.of(storedToken));
            when(tokenProvider.generateAccessToken(any(), anyString(), anyString(), anyInt(), any(Instant.class))).thenReturn("access");
            when(tokenProvider.generateRefreshTokenString()).thenReturn("new-refresh");
            when(tokenProvider.getRefreshTokenExpirationMs()).thenReturn(604800000L);
            when(refreshTokenRepository.save(any(RefreshToken.class))).thenAnswer(inv -> inv.getArgument(0));

            // After saving the new token, count returns 6 (exceeds limit of 5)
            when(refreshTokenRepository.countByUserId(testUser.getId())).thenReturn(6L);

            // Return list of tokens ordered by createdAt ASC (oldest first)
            List<RefreshToken> existingTokens = new ArrayList<>();
            for (int i = 0; i < 6; i++) {
                existingTokens.add(RefreshToken.builder()
                        .id(UUID.randomUUID())
                        .user(testUser)
                        .token("token-" + i)
                        .createdAt(Instant.now().minus(6 - i, ChronoUnit.DAYS))
                        .build());
            }
            when(refreshTokenRepository.findByUserIdOrderByCreatedAtAsc(testUser.getId()))
                    .thenReturn(existingTokens);

            AuthResponse response = authService.refreshToken("current-token");
            assertNotNull(response);

            // Oldest token should have been deleted
            verify(refreshTokenRepository).delete(existingTokens.get(0));
        }
    }

    @org.junit.jupiter.api.Nested
    class Participants {
        @Test
        void registerParticipantCreatesAnUnverifiedAccountAndMailsTheLink() {
            when(userRepository.existsByEmailIgnoreCase("ana@example.com")).thenReturn(false);
            when(passwordEncoder.encode("Secret123")).thenReturn("hash");
            when(userRepository.saveAndFlush(any(com.prayer.pointfinder.entity.User.class))).thenAnswer(inv -> { var u = (com.prayer.pointfinder.entity.User) inv.getArgument(0); if (u.getId() == null) u.setId(java.util.UUID.randomUUID()); return u; });
            when(emailChangeTokenRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));
            when(tokenProvider.generateAccessToken(any(), any(), any(), anyInt(), any(Instant.class))).thenReturn("access");
            when(tokenProvider.generateRefreshTokenString()).thenReturn("refresh");

            var response = authService.registerParticipant("ana@example.com", "Ana", "Secret123", "app.example.test");

            assertEquals("participant", response.user().role());
            org.mockito.ArgumentCaptor<com.prayer.pointfinder.entity.User> saved = org.mockito.ArgumentCaptor.forClass(com.prayer.pointfinder.entity.User.class);
            verify(userRepository).saveAndFlush(saved.capture());
            assertEquals(com.prayer.pointfinder.entity.UserRole.participant, saved.getValue().getRole());
            assertEquals(Boolean.FALSE, saved.getValue().getEmailVerified());
            verify(userSubRepository).save(any());
            verify(emailService).sendParticipantVerification(eq("ana@example.com"), any(), eq("app.example.test"));
        }

        @Test
        void inviteRegistrationTakesOverAnUnverifiedParticipantThatParkedTheAddress() {
            // Someone created a participant with the club owner's address from a game; the mailed invite wins.
            com.prayer.pointfinder.entity.User parked = com.prayer.pointfinder.entity.User.builder()
                    .id(java.util.UUID.randomUUID()).email("owner@club.test").name("Mallory").passwordHash("old")
                    .role(com.prayer.pointfinder.entity.UserRole.participant).emailVerified(false).tokenVersion(0).build();
            com.prayer.pointfinder.entity.OperatorInvite invite = com.prayer.pointfinder.entity.OperatorInvite.builder()
                    .email("owner@club.test").token("invite-token").status(com.prayer.pointfinder.entity.InviteStatus.pending).build();
            when(inviteRepository.findByToken("invite-token")).thenReturn(Optional.of(invite));
            when(userRepository.findByEmailIgnoreCase("owner@club.test")).thenReturn(Optional.of(parked));
            when(userRepository.lockParkedAccountState(parked.getId())).thenReturn(Optional.of("parked"));
            when(passwordEncoder.encode("Owner123")).thenReturn("new-hash");
            when(userRepository.save(any(com.prayer.pointfinder.entity.User.class))).thenAnswer(inv -> inv.getArgument(0));
            when(inviteRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));
            when(tokenProvider.generateAccessToken(any(), any(), any(), anyInt(), any(Instant.class))).thenReturn("access");
            when(tokenProvider.generateRefreshTokenString()).thenReturn("refresh");
            com.prayer.pointfinder.dto.request.RegisterRequest request = new com.prayer.pointfinder.dto.request.RegisterRequest();
            request.setEmail("owner@club.test"); request.setName("Owner"); request.setPassword("Owner123");

            var response = authService.register("invite-token", request);

            assertEquals("operator", response.user().role());
            assertEquals("Owner", parked.getName());
            assertEquals("new-hash", parked.getPasswordHash());
            assertEquals(Boolean.TRUE, parked.getEmailVerified());
            assertEquals(1, parked.getTokenVersion(), "every token the parker minted stops working");
            verify(refreshTokenRepository).deleteByUserId(parked.getId());
            verify(playerRepository).unlinkAllForUser(parked.getId());
            verify(userSubRepository, never()).save(any());
        }

        @Test
        void inviteRegistrationLosesToABlockThatCommittedAfterTheLookup() {
            // The unlocked lookup still saw the account unblocked; the locked re-read sees the block.
            com.prayer.pointfinder.entity.User parked = com.prayer.pointfinder.entity.User.builder()
                    .id(java.util.UUID.randomUUID()).email("owner@club.test").name("Mallory").passwordHash("old")
                    .role(com.prayer.pointfinder.entity.UserRole.participant).emailVerified(false).tokenVersion(0).build();
            com.prayer.pointfinder.entity.OperatorInvite invite = com.prayer.pointfinder.entity.OperatorInvite.builder()
                    .email("owner@club.test").token("invite-token").status(com.prayer.pointfinder.entity.InviteStatus.pending).build();
            when(inviteRepository.findByToken("invite-token")).thenReturn(Optional.of(invite));
            when(userRepository.findByEmailIgnoreCase("owner@club.test")).thenReturn(Optional.of(parked));
            when(userRepository.lockParkedAccountState(parked.getId())).thenReturn(Optional.of("blocked"));
            com.prayer.pointfinder.dto.request.RegisterRequest request = new com.prayer.pointfinder.dto.request.RegisterRequest();
            request.setEmail("owner@club.test"); request.setName("Owner"); request.setPassword("Owner123");

            var thrown = org.junit.jupiter.api.Assertions.assertThrows(com.prayer.pointfinder.exception.ForbiddenException.class,
                    () -> authService.register("invite-token", request));
            assertEquals(com.prayer.pointfinder.exception.ErrorCode.ACCOUNT_BLOCKED, thrown.getErrorCode());
            assertEquals("Mallory", parked.getName());
            verify(userRepository, never()).save(any(com.prayer.pointfinder.entity.User.class));
        }

        @Test
        void inviteRegistrationStillRefusesAVerifiedAddress() {
            com.prayer.pointfinder.entity.OperatorInvite invite = com.prayer.pointfinder.entity.OperatorInvite.builder()
                    .email("real@club.test").token("invite-token").status(com.prayer.pointfinder.entity.InviteStatus.pending).build();
            when(inviteRepository.findByToken("invite-token")).thenReturn(Optional.of(invite));
            when(userRepository.findByEmailIgnoreCase("real@club.test")).thenReturn(Optional.of(
                    com.prayer.pointfinder.entity.User.builder().id(java.util.UUID.randomUUID()).email("real@club.test").role(com.prayer.pointfinder.entity.UserRole.participant).emailVerified(true).build()));
            when(userRepository.existsByEmailIgnoreCase("real@club.test")).thenReturn(true);
            com.prayer.pointfinder.dto.request.RegisterRequest request = new com.prayer.pointfinder.dto.request.RegisterRequest();
            request.setEmail("real@club.test"); request.setName("X"); request.setPassword("Owner123");

            assertThrows(BadRequestException.class, () -> authService.register("invite-token", request));
        }
    }
}
