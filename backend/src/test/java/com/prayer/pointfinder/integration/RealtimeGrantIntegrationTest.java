package com.prayer.pointfinder.integration;

import com.prayer.pointfinder.IntegrationTestBase;
import com.prayer.pointfinder.entity.GameStatus;
import com.prayer.pointfinder.entity.OrgMembership;
import com.prayer.pointfinder.entity.Organization;
import com.prayer.pointfinder.entity.Player;
import com.prayer.pointfinder.repository.OrgMembershipRepository;
import com.prayer.pointfinder.repository.OrganizationRepository;
import com.prayer.pointfinder.websocket.RealtimeAccess;
import com.prayer.pointfinder.websocket.RealtimeGrant;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

class RealtimeGrantIntegrationTest extends IntegrationTestBase {
    @Autowired RealtimeAccess access;
    @Autowired JdbcTemplate jdbc;
    @Autowired OrganizationRepository organizations;
    @Autowired OrgMembershipRepository memberships;

    @Test
    void currentParticipationTracksRemovalRetirementAndTeamChanges() {
        var creator = createOperator("realtime-player-" + UUID.randomUUID() + "@test.local", "password123");
        var game = createGame(creator, "Scope", GameStatus.live);
        var first = createTeam(game, "First", "RTC001");
        var second = createTeam(game, "Second", "RTC002");
        var player = createPlayer(first, "Scout", "original");
        var expires = Instant.now().plusSeconds(300);
        var original = new RealtimeGrant.Player(player.getId(), game.getId(), first.getId(), expires);
        assertThat(access.current(original, game.getId())).isTrue();
        player.setTeam(second);
        playerRepository.save(player);
        assertThat(access.current(original, game.getId())).isFalse();
        var moved = new RealtimeGrant.Player(player.getId(), game.getId(), second.getId(), expires);
        assertThat(access.current(moved, game.getId())).isTrue();
        player.setDeviceId(Player.RETIRED_DEVICE_PREFIX + "original");
        playerRepository.save(player);
        assertThat(access.current(moved, game.getId())).isFalse();
        playerRepository.deleteById(player.getId());
        assertThat(access.current(moved, game.getId())).isFalse();
    }

    @Test
    void currentOperatorGrantTracksMembershipInvitationVersionAndBlock() {
        var creator = createOperator("realtime-owner-" + UUID.randomUUID() + "@test.local", "password123");
        var staff = createOperator("realtime-staff-" + UUID.randomUUID() + "@test.local", "password123");
        var game = createGame(creator, "Scope", GameStatus.live);
        var expires = Instant.now().plusSeconds(300);
        var owner = new RealtimeGrant.Operator(creator.getId(), 0, expires);
        var invited = new RealtimeGrant.Operator(staff.getId(), 0, expires);
        assertThat(access.current(owner, game.getId())).isTrue();
        assertThat(access.current(invited, game.getId())).isFalse();
        var org = organizations.save(Organization.builder().name("Realtime").slug("rt-" + UUID.randomUUID()).createdBy(creator).build());
        var member = memberships.save(OrgMembership.builder().organization(org).user(creator).build());
        jdbc.update("UPDATE games SET org_id = ? WHERE id = ?", org.getId(), game.getId());
        jdbc.update("INSERT INTO game_operators(game_id, user_id) VALUES (?, ?)", game.getId(), staff.getId());
        assertThat(access.current(owner, game.getId())).isTrue();
        assertThat(access.current(invited, game.getId())).isTrue();
        memberships.deleteById(member.getId());
        assertThat(access.current(owner, game.getId())).isFalse();
        assertThat(access.current(invited, game.getId())).isTrue();
        staff.setTokenVersion(1);
        userRepository.save(staff);
        assertThat(access.current(invited, game.getId())).isFalse();
        var renewed = new RealtimeGrant.Operator(staff.getId(), 1, expires);
        assertThat(access.current(renewed, game.getId())).isTrue();
        staff.setBlockedAt(Instant.now());
        userRepository.save(staff);
        assertThat(access.current(renewed, game.getId())).isFalse();
        staff.setBlockedAt(null);
        userRepository.save(staff);
        jdbc.update("DELETE FROM game_operators WHERE game_id = ? AND user_id = ?", game.getId(), staff.getId());
        assertThat(access.current(renewed, game.getId())).isFalse();
    }
}
