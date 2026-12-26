package com.prayer.pointfinder.service;

import com.prayer.pointfinder.service.ratelimit.RateLimitStore;
import com.prayer.pointfinder.service.ratelimit.RateLimitStoreUnavailableException;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.Instant;

/**
 * Per-IP and per-device limits for joining a game and for account sign-up and recovery.
 *
 * <p>Independent buckets, each per {@value #WINDOW_SECONDS}s:
 * <ul>
 *   <li>Devices joining from one IP: {@value #MAX_IP_JOINS}. A whole event scans its codes
 *       at the same moment from one venue Wi-Fi or one mobile carrier address, so this only
 *       stops floods. Guessing is not a concern at this rate: team codes have 36^8
 *       combinations and rejoin codes 2^64.</li>
 *   <li>Devices signing up or recovering with a password from one IP: {@value #MAX_IP_ATTEMPTS}.</li>
 *   <li>Either, from one device: {@value #MAX_DEVICE_ATTEMPTS}.</li>
 * </ul>
 *
 * <p>Application limits protect both nginx and direct HAProxy ingress. The
 * nginx {@code player_join_limit} zone adds an edge limit only on paths
 * routed through nginx; HAProxy does not inherit that configuration.
 *
 * <p>Counters live in the shared {@link RateLimitStore} so alternating join
 * attempts between two backends draw from one allowance. If the store cannot
 * answer, the join is refused rather than allowed.
 */
@Service
public class PlayerJoinRateLimiter {

    static final int MAX_IP_JOINS = 300;
    static final int MAX_IP_ATTEMPTS = 10;
    static final int MAX_DEVICE_ATTEMPTS = 20;
    static final long WINDOW_SECONDS = 60;

    static final String SCOPE_IP = "join_ip";
    static final String SCOPE_ACCOUNT_IP = "account_ip";
    static final String SCOPE_DEVICE = "join_device";
    /**
     * (ip, deviceId) pairs already counted toward the IP bucket in the
     * current window, so a single device reusing the same IP does not
     * double-dip. The device bucket handles same-device abuse; the IP bucket
     * is meant to catch multi-device flood from one IP.
     */
    static final String SCOPE_PAIR = "join_pair";
    static final String SCOPE_ACCOUNT_PAIR = "account_pair";

    private static final Duration WINDOW = Duration.ofSeconds(WINDOW_SECONDS);

    private final RateLimitStore store;

    public PlayerJoinRateLimiter(RateLimitStore store) {
        this.store = store;
    }

    /** Records one attempt to join a game; {@code false} means the caller must refuse it. */
    public boolean tryJoin(String ip, String deviceId) {
        return tryAcquire(ip, deviceId, SCOPE_IP, SCOPE_PAIR, MAX_IP_JOINS);
    }

    /** Records one sign-up or password attempt; {@code false} means the caller must refuse it. */
    public boolean tryAcquire(String ip, String deviceId) {
        return tryAcquire(ip, deviceId, SCOPE_ACCOUNT_IP, SCOPE_ACCOUNT_PAIR, MAX_IP_ATTEMPTS);
    }

    private boolean tryAcquire(String ip, String deviceId, String ipScope, String pairScope, int maxPerIp) {
        try {
            Instant now = Instant.now();
            boolean deviceBlocked = deviceId != null
                    && store.hit(SCOPE_DEVICE, deviceId, WINDOW, now).count() > MAX_DEVICE_ATTEMPTS;

            boolean ipBlocked = false;
            if (ip != null) {
                boolean countTowardIp;
                if (deviceId == null) {
                    countTowardIp = true;
                } else {
                    // count == 1 means this pair opened a fresh window: first sighting.
                    countTowardIp = store.hit(pairScope, ip + "|" + deviceId, WINDOW, now).count() == 1;
                }
                if (countTowardIp) {
                    ipBlocked = store.hit(ipScope, ip, WINDOW, now).count() > maxPerIp;
                } else {
                    ipBlocked = store.get(ipScope, ip)
                            .filter(bucket -> !bucket.windowExpired(now, WINDOW))
                            .map(bucket -> bucket.count() > maxPerIp)
                            .orElse(false);
                }
            }
            return !(ipBlocked || deviceBlocked);
        } catch (DataAccessException ex) {
            throw new RateLimitStoreUnavailableException("Join limiter unavailable", ex);
        }
    }

    // visible for testing
    int getIpCount(String ip) {
        return currentCount(SCOPE_IP, ip);
    }

    // visible for testing
    int getDeviceCount(String deviceId) {
        return currentCount(SCOPE_DEVICE, deviceId);
    }

    private int currentCount(String scope, String key) {
        Instant now = Instant.now();
        return store.get(scope, key)
                .filter(bucket -> !bucket.windowExpired(now, WINDOW))
                .map(RateLimitStore.Bucket::count)
                .orElse(0);
    }
}
