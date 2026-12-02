package com.prayer.pointfinder.service;

import com.prayer.pointfinder.service.ratelimit.RateLimitStore;
import com.prayer.pointfinder.websocket.BroadcastCodeThrottle;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertAll;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.mockito.Mockito.mock;

class RateLimitProductionWiringReviewTest {
    @Test
    void componentsUseTheConfiguredSharedStore() {
        var configuredStore = mock(RateLimitStore.class);
        try (var context = new AnnotationConfigApplicationContext()) {
            context.registerBean(RateLimitStore.class, () -> configuredStore);
            context.register(LoginAttemptService.class, PlayerJoinRateLimiter.class, BroadcastCodeThrottle.class, PublicationRateLimiter.class);
            context.refresh();
            assertAll(List.of(LoginAttemptService.class, PlayerJoinRateLimiter.class, BroadcastCodeThrottle.class, PublicationRateLimiter.class)
                    .stream().map(type -> () -> assertSame(configuredStore,
                            ReflectionTestUtils.getField(context.getBean(type), "store"), type.getSimpleName())));
        }
    }
}
