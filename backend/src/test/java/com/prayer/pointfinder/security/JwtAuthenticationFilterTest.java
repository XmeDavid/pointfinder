package com.prayer.pointfinder.security;

import com.prayer.pointfinder.entity.Player;
import com.prayer.pointfinder.entity.User;
import com.prayer.pointfinder.entity.UserRole;
import com.prayer.pointfinder.repository.PlayerRepository;
import com.prayer.pointfinder.repository.UserRepository;
import jakarta.servlet.FilterChain;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.Answers;
import org.springframework.security.core.context.SecurityContextHolder;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class JwtAuthenticationFilterTest {

    @Mock
    private JwtTokenProvider tokenProvider;
    @Mock
    private UserRepository userRepository;
    @Mock(answer = Answers.CALLS_REAL_METHODS)
    private PlayerRepository playerRepository;
    @Mock
    private HttpServletRequest request;
    @Mock
    private HttpServletResponse response;
    @Mock
    private FilterChain filterChain;

    @InjectMocks
    private JwtAuthenticationFilter filter;

    @AfterEach
    void clearAuthentication() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void blockedAccountWithMatchingTokenVersionReturns401() throws Exception {
        User user = User.builder().id(UUID.randomUUID()).role(UserRole.participant).blockedAt(Instant.now()).build();
        String jwt = "account";
        when(request.getHeader("Authorization")).thenReturn("Bearer " + jwt);
        when(tokenProvider.validateToken(jwt)).thenReturn(true);
        when(tokenProvider.getTokenType(jwt)).thenReturn("user");
        when(tokenProvider.getUserIdFromToken(jwt)).thenReturn(user.getId());
        when(userRepository.findById(user.getId())).thenReturn(Optional.of(user));
        lenient().when(tokenProvider.isCurrentFor(jwt, user)).thenCallRealMethod();

        filter.doFilterInternal(request, response, filterChain);

        verify(response).setStatus(HttpServletResponse.SC_UNAUTHORIZED);
        verifyNoInteractions(filterChain);
    }

    private void authenticate(Player player) throws Exception {
        String jwt = "player";
        when(request.getHeader("Authorization")).thenReturn("Bearer " + jwt);
        when(tokenProvider.validateToken(jwt)).thenReturn(true);
        when(tokenProvider.getTokenType(jwt)).thenReturn("player");
        when(tokenProvider.getUserIdFromToken(jwt)).thenReturn(player.getId());
        when(playerRepository.findAuthPlayerById(player.getId())).thenReturn(Optional.of(player));
        filter.doFilterInternal(request, response, filterChain);
    }

    @Test
    void retiredPlayerGetsSame401AsDeletedPlayer() throws Exception {
        authenticate(Player.builder().id(UUID.randomUUID()).deviceId("retired:guest").build());
        verify(response).setStatus(HttpServletResponse.SC_UNAUTHORIZED);
        verifyNoInteractions(filterChain);
    }

    @Test
    void activePlayerKeepsPlayingAfterAccountBlock() throws Exception {
        User account = User.builder().blockedAt(Instant.now()).build();
        authenticate(Player.builder().id(UUID.randomUUID()).deviceId("phone").user(account).build());
        verify(filterChain).doFilter(request, response);
        verifyNoInteractions(userRepository);
    }

    @Test
    void deletedUserTokenReturns401() throws Exception {
        UUID userId = UUID.randomUUID();
        String jwt = "valid.user.token";

        when(request.getHeader("Authorization")).thenReturn("Bearer " + jwt);
        when(tokenProvider.validateToken(jwt)).thenReturn(true);
        when(tokenProvider.getTokenType(jwt)).thenReturn("user");
        when(tokenProvider.getUserIdFromToken(jwt)).thenReturn(userId);
        when(userRepository.findById(userId)).thenReturn(Optional.empty());

        filter.doFilterInternal(request, response, filterChain);

        verify(response).setStatus(HttpServletResponse.SC_UNAUTHORIZED);
        verify(filterChain, never()).doFilter(request, response);
    }

    @Test
    void repositoryFailurePropagatesInsteadOfContinuingAnonymously() {
        UUID userId = UUID.randomUUID();
        String jwt = "valid.user.token";

        when(request.getHeader("Authorization")).thenReturn("Bearer " + jwt);
        when(tokenProvider.validateToken(jwt)).thenReturn(true);
        when(tokenProvider.getTokenType(jwt)).thenReturn("user");
        when(tokenProvider.getUserIdFromToken(jwt)).thenReturn(userId);
        when(userRepository.findById(userId)).thenThrow(new IllegalStateException("db down"));

        assertThatThrownBy(() -> filter.doFilterInternal(request, response, filterChain))
                .isInstanceOf(IllegalStateException.class);

        verifyNoInteractions(filterChain);
        verify(response, never()).setStatus(anyInt());
    }

    @Test
    void deletedPlayerTokenReturns401() throws Exception {
        UUID playerId = UUID.randomUUID();
        String jwt = "valid.player.token";

        when(request.getHeader("Authorization")).thenReturn("Bearer " + jwt);
        when(tokenProvider.validateToken(jwt)).thenReturn(true);
        when(tokenProvider.getTokenType(jwt)).thenReturn("player");
        when(tokenProvider.getUserIdFromToken(jwt)).thenReturn(playerId);
        when(playerRepository.findAuthPlayerById(playerId)).thenReturn(Optional.empty());

        filter.doFilterInternal(request, response, filterChain);

        verify(response).setStatus(HttpServletResponse.SC_UNAUTHORIZED);
        verify(filterChain, never()).doFilter(request, response);
    }
}
