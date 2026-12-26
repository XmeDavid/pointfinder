package com.prayer.pointfinder.service;

import com.prayer.pointfinder.service.ratelimit.InMemoryRateLimitStore;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class PlayerJoinRateLimiterTest {

    private static final String VENUE = "203.0.113.7";

    private final PlayerJoinRateLimiter limiter = new PlayerJoinRateLimiter(new InMemoryRateLimitStore());

    @Test
    void aWholeEventCanJoinFromOneAddressButAFloodCannot() {
        for (int i = 1; i <= PlayerJoinRateLimiter.MAX_IP_JOINS; i++) {
            assertTrue(limiter.tryJoin(VENUE, "phone-" + i), "phone " + i + " joins");
        }
        assertFalse(limiter.tryJoin(VENUE, "one-too-many"));
        assertTrue(limiter.tryJoin("198.51.100.1", "elsewhere"));
    }

    @Test
    void aBusyJoinDoesNotUseUpSignUpAndRecovery() {
        for (int i = 1; i <= 50; i++) {
            limiter.tryJoin(VENUE, "phone-" + i);
        }
        for (int i = 1; i <= PlayerJoinRateLimiter.MAX_IP_ATTEMPTS; i++) {
            assertTrue(limiter.tryAcquire(VENUE, "account-" + i), "sign-up " + i);
        }
        assertFalse(limiter.tryAcquire(VENUE, "account-11"));
    }

    @Test
    void oneDeviceRetryingStopsAtItsOwnLimitAndCountsOnceForTheAddress() {
        for (int i = 1; i <= PlayerJoinRateLimiter.MAX_DEVICE_ATTEMPTS; i++) {
            assertTrue(limiter.tryJoin(VENUE, "stuck-phone"), "retry " + i);
        }
        assertFalse(limiter.tryJoin(VENUE, "stuck-phone"));
        assertEquals(1, limiter.getIpCount(VENUE));
    }
}
