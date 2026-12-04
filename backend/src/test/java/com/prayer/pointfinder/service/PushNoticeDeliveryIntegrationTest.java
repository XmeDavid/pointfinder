package com.prayer.pointfinder.service;

import com.prayer.pointfinder.IntegrationTestBase;
import com.prayer.pointfinder.dto.request.CreateNotificationRequest;
import com.prayer.pointfinder.entity.GameStatus;
import com.prayer.pointfinder.entity.PushPlatform;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.ArrayDeque;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Executor;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

class PushNoticeDeliveryIntegrationTest extends IntegrationTestBase {
    @Autowired NotificationService notices;
    @Autowired OperatorPushNotificationService operators;
    @Autowired PushTokenService registrations;
    @Autowired JdbcTemplate jdbc;
    @Autowired TransactionTemplate transactions;
    @MockitoBean(name = "pushNotificationExecutor") Executor executor;
    @MockitoBean ApnsPushService apns;
    @MockitoBean FcmPushService fcm;
    private final ArrayDeque<Runnable> queued = new ArrayDeque<>();

    @BeforeEach void holdDelivery() {
        doAnswer(call -> { queued.add(call.getArgument(0)); return null; }).when(executor).execute(any());
    }

    @AfterEach void logout() { SecurityContextHolder.clearContext(); }

    @Test void committedTeamNoticeUsesOnlyCurrentPhoneOwnersAndLiveParticipations() {
        var owner = createOperator(UUID.randomUUID() + "@example.test", "fixture");
        var game = createGame(owner, "Delivery", GameStatus.live);
        var team = createTeam(game, "One", "PUSH01");
        var other = createTeam(game, "Two", "PUSH02");
        var player = createPlayer(team, "One", "first");
        var retired = createPlayer(team, "Former", "former");
        var foreign = createPlayer(other, "Two", "second");
        registrations.registerPlayer(player.getId(), "first", "reassigned", PushPlatform.ios);
        registrations.registerPlayer(retired.getId(), "former", "retired-token", PushPlatform.android);
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(owner, null, List.of()));
        var request = new CreateNotificationRequest();
        request.setMessage("Team message");
        request.setTargetTeamId(team.getId());
        transactions.executeWithoutResult(status -> { notices.createNotification(game.getId(), request); status.setRollbackOnly(); });
        assertThat(queued).isEmpty();
        notices.createNotification(game.getId(), request);
        assertThat(queued).hasSize(1);
        registrations.registerPlayer(foreign.getId(), "second", "reassigned", PushPlatform.ios);
        registrations.registerPlayer(player.getId(), "first", "new-owner-token", PushPlatform.android);
        jdbc.update("UPDATE players SET device_id = 'retired:former' WHERE id = ?", retired.getId());
        queued.remove().run();
        verifyNoInteractions(apns);
        verify(fcm).sendPush(eq(List.of("new-owner-token")), eq("Delivery"), eq("Team message"), anyMap());
    }

    @Test void queuedOperatorNoticeRechecksCurrentPreferencesGrantAndRegistration() {
        var owner = createOperator(UUID.randomUUID() + "@example.test", "fixture");
        var game = createGame(owner, "Operators", GameStatus.live);
        var team = createTeam(game, "One", "PUSH01");
        var base = createBase(game, "Base");
        var admin = createAdmin(UUID.randomUUID() + "@example.test", "fixture");
        registrations.registerOperator(owner.getId(), "original", PushPlatform.ios);
        registrations.registerOperator(admin.getId(), "admin-phone", PushPlatform.android);
        assertThat(userRepository.operatorNoticeTokens(game.getId(), "ios", "PENDING")).containsExactly("original");
        assertThat(userRepository.operatorNoticeTokens(game.getId(), "ios", "SUBMISSION")).isEmpty();
        jdbc.update("INSERT INTO operator_notification_settings (game_id, user_id, notify_check_ins) VALUES (?, ?, true)", game.getId(), owner.getId());
        Runnable notify = () -> operators.notifyOperatorsForCheckIn(game, team, base);
        notify.run();
        jdbc.update("UPDATE operator_notification_settings SET notify_check_ins=false WHERE game_id=?", game.getId());
        queued.remove().run();
        verifyNoInteractions(apns, fcm);
        notify.run();
        jdbc.update("UPDATE operator_notification_settings SET notify_check_ins=true WHERE game_id=?", game.getId());
        registrations.registerOperator(admin.getId(), "original", PushPlatform.ios);
        registrations.registerOperator(owner.getId(), "replacement", PushPlatform.android);
        queued.remove().run();
        verify(fcm).sendPush(eq(List.of("replacement")), anyString(), anyString(), anyMap());
        notify.run();
        jdbc.update("UPDATE users SET blocked_at=now() WHERE id=?", owner.getId());
        queued.remove().run();
        verifyNoInteractions(apns);
        verifyNoMoreInteractions(fcm);
    }
}
