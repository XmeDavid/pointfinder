package com.prayer.pointfinder.controller;

import com.prayer.pointfinder.dto.response.*;
import com.prayer.pointfinder.exception.BroadcastCodeNotFoundException;
import com.prayer.pointfinder.security.RateLimitClientAddress;
import com.prayer.pointfinder.service.BroadcastService;
import com.prayer.pointfinder.websocket.BroadcastCodeThrottle;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.function.Supplier;

/**
 * Unauthenticated broadcast endpoints for public game viewers.
 *
 * <p><strong>Security (audit 12.3):</strong> These endpoints are fully
 * unauthenticated and accept a broadcast code as a path parameter.
 * The broadcast code is 10 characters from a 28-char alphabet (~280
 * trillion combinations after V57 widening), making brute-force
 * impractical. Additionally, nginx enforces a {@code broadcast_limit}
 * rate-limit zone (10 requests/minute per IP, burst=5) on
 * {@code /api/broadcast/} to further mitigate enumeration attempts.
 * Broadcast data includes team locations; preserve code and access boundaries.
 *
 * Nginx edge limits apply only on that ingress path; HAProxy routes rely on
 * application controls unless separately configured (docs/product/open-work.md OW-27).
 */
@RestController
@RequestMapping("/api/broadcast")
@RequiredArgsConstructor
public class BroadcastController {

    private final BroadcastService broadcastService;
    private final BroadcastCodeThrottle throttle;

    @GetMapping("/{code}")
    public ResponseEntity<BroadcastDataResponse> getBroadcastData(@PathVariable String code, HttpServletRequest request) {
        return lookup(request, () -> broadcastService.getBroadcastData(code));
    }

    @GetMapping("/{code}/leaderboard")
    public ResponseEntity<List<LeaderboardEntry>> getLeaderboard(@PathVariable String code, HttpServletRequest request) {
        return lookup(request, () -> broadcastService.getLeaderboard(code));
    }

    @GetMapping("/{code}/locations")
    public ResponseEntity<List<TeamLocationResponse>> getLocations(@PathVariable String code, HttpServletRequest request) {
        return lookup(request, () -> broadcastService.getLocations(code));
    }

    @GetMapping("/{code}/progress")
    public ResponseEntity<List<TeamBaseProgressResponse>> getProgress(@PathVariable String code, HttpServletRequest request) {
        return lookup(request, () -> broadcastService.getProgress(code));
    }

    private <T> ResponseEntity<T> lookup(HttpServletRequest request, Supplier<T> read) {
        String peer = RateLimitClientAddress.fromRequest(request);
        throttle.checkAllowed(peer);
        try {
            return ResponseEntity.ok(read.get());
        } catch (BroadcastCodeNotFoundException missing) {
            throttle.recordFailure(peer);
            throw missing;
        }
    }
}
