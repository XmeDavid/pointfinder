package com.prayer.pointfinder.integration;

import com.prayer.pointfinder.IntegrationTestBase;
import com.prayer.pointfinder.entity.*;
import com.prayer.pointfinder.repository.*;
import com.prayer.pointfinder.service.GameService;
import com.prayer.pointfinder.service.InviteService;
import com.prayer.pointfinder.service.UserService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.*;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;

class CreatorGrantIntegrationTest extends IntegrationTestBase {
    enum Change { ACCEPT, DIRECT, REMOVE }

    @Autowired TransactionTemplate transactions;
    @Autowired GameService games;
    @Autowired InviteService invites;
    @Autowired OperatorInviteRepository inviteRepository;
    @Autowired OrganizationRepository organizations;
    @Autowired GameLifecycleEventRepository lifecycle;
    @Autowired UserService users;

    @Test
    void rosteredOperatorStillReceivesPushAfterCreatorDeletion() {
        var owner = createOperator("owner-" + UUID.randomUUID() + "@example.test", "password");
        var creator = createOperator("creator-" + UUID.randomUUID() + "@example.test", "password");
        var invited = createOperator("invited-" + UUID.randomUUID() + "@example.test", "password");
        invited.setPushToken("invited-device");
        userRepository.save(invited);
        var game = createGame(creator, "Archived camp", GameStatus.ended);
        game.setOrganization(organizations.save(Organization.builder().name("Club").slug(UUID.randomUUID().toString()).createdBy(owner).build()));
        game.getOperators().clear();
        game.grantOperator(invited);
        gameRepository.save(game);

        users.deleteAccount(creator.getId());

        assertNull(gameRepository.findById(game.getId()).orElseThrow().getCreatedBy());
        assertEquals(List.of(invited.getId()), userRepository.findGameOperatorsWithPushToken(game.getId()).stream().map(User::getId).toList());
    }

    @ParameterizedTest @EnumSource(Change.class)
    void creatorGrantAndOverlappingLifecycleChangeBothCommit(Change change) {
        var admin = createAdmin("grant-" + UUID.randomUUID() + "@example.test", "password");
        var creator = createOperator("creator-" + UUID.randomUUID() + "@example.test", "password");
        var game = createGame(creator, "Camp", GameStatus.live);
        game.setOrganization(organizations.save(Organization.builder().name("Club").slug(UUID.randomUUID().toString()).createdBy(admin).build()));
        game.setCreatorExplicitlyInvited(change == Change.REMOVE);
        gameRepository.save(game);
        var invite = inviteRepository.save(OperatorInvite.builder().game(game).email(creator.getEmail()).invitedBy(admin)
                .status(InviteStatus.pending).token(UUID.randomUUID().toString()).build());
        var actor = change == Change.ACCEPT ? creator : admin;
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(actor, null));
        try {
            transactions.executeWithoutResult(transaction -> {
                assertEquals(GameStatus.live, gameRepository.findById(game.getId()).orElseThrow().getStatus());
                var ended = restTemplate.exchange("/api/games/" + game.getId() + "/status", HttpMethod.PATCH,
                        new HttpEntity<>(Map.of("status", "ended"), headersWithAuth(operatorAuthHeader(admin))), String.class);
                assertEquals(HttpStatus.OK, ended.getStatusCode());
                switch (change) {
                    case ACCEPT -> invites.acceptInvite(invite.getId());
                    case DIRECT -> games.addOperator(game.getId(), creator.getId());
                    case REMOVE -> games.removeOperator(game.getId(), creator.getId());
                }
            });
        } finally {
            SecurityContextHolder.clearContext();
        }
        var result = gameRepository.findById(game.getId()).orElseThrow();
        assertEquals(GameStatus.ended, result.getStatus());
        assertEquals(GameStatus.ended, lifecycle.findByGameIdOrderByCreatedAtAsc(game.getId()).getLast().getToStatus());
        assertEquals(change != Change.REMOVE, result.isCreatorExplicitlyInvited());
        assertEquals(change != Change.REMOVE, gameRepository.isUserOperator(game.getId(), creator.getId()));
    }
}
