package com.prayer.pointfinder.service;

import com.prayer.pointfinder.entity.PushPlatform;
import com.prayer.pointfinder.repository.PlayerPushTokenRepository;
import com.prayer.pointfinder.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;
import org.springframework.transaction.event.TransactionalEventListener;

@Service
@RequiredArgsConstructor
class PushNoticeDelivery {
    private final UserRepository users;
    private final PlayerPushTokenRepository players;
    private final ApnsPushService apns;
    private final FcmPushService fcm;

    @Async("pushNotificationExecutor")
    @TransactionalEventListener
    public void deliver(PushNotice notice) {
        for (var platform : PushPlatform.values()) {
            var tokens = switch (notice) {
                case PushNotice.Operator operator -> users.operatorNoticeTokens(operator.gameId(), platform.name(), operator.kind().name());
                case PushNotice.Player player -> players.playerNoticeTokens(player.noticeId(), player.gameId(), player.teamId(), platform.name());
            };
            if (tokens.isEmpty()) continue;
            switch (platform) {
                case ios -> apns.sendPush(tokens, notice.title(), notice.body(), notice.data());
                case android -> fcm.sendPush(tokens, notice.title(), notice.body(), notice.data());
            }
        }
    }
}
