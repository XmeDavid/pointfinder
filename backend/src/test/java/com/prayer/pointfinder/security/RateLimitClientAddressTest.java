package com.prayer.pointfinder.security;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

class RateLimitClientAddressTest {

    private static MockHttpServletRequest request(String peer, String... forwardedFor) {
        var request = new MockHttpServletRequest();
        request.setRemoteAddr(peer);
        for (String value : forwardedFor) {
            request.addHeader("X-Forwarded-For", value);
        }
        return request;
    }

    @Test
    void tunnelIngressPathKeysByTheAddressTheEdgeAppended() {
        // edge appends the connecting client; the private ingress proxy connects to the backend
        assertEquals("198.51.100.7", RateLimitClientAddress.fromRequest(request("10.0.1.5", "198.51.100.7")));
    }

    @Test
    void frontendNginxPathSkipsEveryPrivateHop() {
        assertEquals("198.51.100.7",
                RateLimitClientAddress.fromRequest(request("172.18.0.4", "198.51.100.7, 10.0.1.5")));
    }

    @Test
    void distinctClientsBehindTheSameProxyGetDistinctKeys() {
        assertEquals("198.51.100.7", RateLimitClientAddress.fromRequest(request("10.0.1.5", "198.51.100.7")));
        assertEquals("203.0.113.9", RateLimitClientAddress.fromRequest(request("10.0.1.5", "203.0.113.9")));
    }

    @Test
    void entriesWrittenByTheClientAreIgnored() {
        assertEquals("198.51.100.7",
                RateLimitClientAddress.fromRequest(request("10.0.1.5", "203.0.113.1, 198.51.100.7")));
        assertEquals("198.51.100.7",
                RateLimitClientAddress.fromRequest(request("10.0.1.5", "203.0.113.1", "198.51.100.7, 10.0.1.6")));
    }

    @Test
    void publicPeerHeaderIsIgnored() {
        assertEquals("192.0.2.41", RateLimitClientAddress.fromRequest(request("192.0.2.41", "198.51.100.41")));
    }

    @Test
    void privatePeerWithoutHeaderUsesThePeer() {
        assertEquals("10.0.1.5", RateLimitClientAddress.fromRequest(request("10.0.1.5")));
    }

    @Test
    void malformedHopStopsAtTheLastTrustedAddress() {
        assertEquals("10.0.1.6",
                RateLimitClientAddress.fromRequest(request("10.0.1.5", "198.51.100.7, not-an-ip, 10.0.1.6")));
        assertEquals("10.0.1.5", RateLimitClientAddress.fromRequest(request("10.0.1.5", "999.1.1.1")));
    }

    @Test
    void ipv6ClientsAndPrivateRangesAreRecognised() {
        assertEquals("2001:db8:0:0:0:0:0:7",
                RateLimitClientAddress.fromRequest(request("fd00::5", "2001:db8::7")));
        assertEquals("198.51.100.7", RateLimitClientAddress.fromRequest(request("100.64.3.2", "198.51.100.7")));
        assertEquals("198.51.100.7", RateLimitClientAddress.fromRequest(request("127.0.0.1", "198.51.100.7")));
    }

    @Test
    void nonLiteralValuesAreNeverResolved() {
        assertNull(RateLimitClientAddress.parseLiteral("localhost"));
        assertNull(RateLimitClientAddress.parseLiteral("example.org"));
        assertNull(RateLimitClientAddress.parseLiteral("1.2.3"));
    }

    @Test
    void blankPeerUsesTheSharedUnknownKey() {
        assertEquals("unknown", RateLimitClientAddress.fromRequest(request("")));
    }
}
