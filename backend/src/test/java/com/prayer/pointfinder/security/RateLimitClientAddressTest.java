package com.prayer.pointfinder.security;

import com.prayer.pointfinder.exception.ForbiddenException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.mock.web.MockHttpServletRequest;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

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

    @ParameterizedTest
    @ValueSource(strings = {"198.51.100.7, not-an-ip, 10.0.1.6", "999.1.1.1", "198.51.100.7,", "", "fd01::1, 10.0.1.6"})
    void unresolvedForwardingDoesNotIdentifyTheClient(String chain) {
        assertThrows(ForbiddenException.class, () -> RateLimitClientAddress.fromRequest(request("10.0.1.5", chain)));
    }

    @Test
    void ipv6ClientsAndPrivateRangesAreRecognised() {
        assertEquals("2001:db8:0:0::/64",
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

    @ParameterizedTest
    @ValueSource(strings = {"2001:DB8:ABCD:FFFF::1", "2001:0db8:abcd:ffff:1234:0:ffff:beef"})
    void ipv6KeyUsesExactlyTheFirst64Bits(String peer) {
        assertEquals("2001:db8:abcd:ffff::/64", RateLimitClientAddress.fromRequest(request(peer, "192.0.2.5")));
    }

    @ParameterizedTest
    @ValueSource(strings = {"192.0.2.5", "::ffff:192.0.2.5", "0:0:0:0:0:FFFF:C000:0205"})
    void mappedAndNativeIpv4ShareTheSamePerAddressKey(String peer) {
        assertEquals("192.0.2.5", RateLimitClientAddress.fromRequest(request(peer)));
        assertEquals("192.0.2.5", RateLimitClientAddress.fromRequest(request("10.0.1.5", peer)));
    }

    @Test
    void ipv6ChainSkipsOnlyTrustedHopsBeforeNormalizing() {
        assertEquals("2001:db8:cafe:42::/64", RateLimitClientAddress.fromRequest(request("fd01::1",
                "192.0.2.7, 2001:db8:cafe:42::1", "::ffff:10.0.1.5, fe80::7")));
        assertThrows(ForbiddenException.class, () -> RateLimitClientAddress.fromRequest(request("fd01::1",
                "192.0.2.7, unknown, fd01:0:0:1::9")));
    }

    @ParameterizedTest
    @ValueSource(strings = {"fe80::1%eth0", "fe80::aa%4"})
    void socketZoneDoesNotChangeTheKeyOrGrantTrustToTheHeader(String peer) {
        assertEquals("fe80:0:0:0::/64", RateLimitClientAddress.fromRequest(request(peer, "192.0.2.7")));
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {" ", "unknown", "example.org", "2001:db8:::7", "198.51.100.1%eth0", "fe80::1%", "fe80::1%a%b",
            "::", "::%eth0", "0.0.0.0", "::ffff:0.0.0.0"})
    void unidentifiablePeerIsRefused(String peer) {
        assertThrows(ForbiddenException.class, () -> RateLimitClientAddress.fromRequest(request(peer, "192.0.2.7")));
    }

    @Test
    void configuredHopsCanIdentifyAPrivateClientButCannotBeUsedAsClients() {
        var proxies = new RateLimitProxyPolicy("10.0.1.5, fd01::/64");
        var request = request("fd01::3");
        proxies.onStartup(request.getServletContext());
        assertThrows(ForbiddenException.class, () -> RateLimitClientAddress.fromRequest(request));
        request.addHeader("X-Forwarded-For", "10.0.1.5");
        assertThrows(ForbiddenException.class, () -> RateLimitClientAddress.fromRequest(request));
        request.removeHeader("X-Forwarded-For");
        request.addHeader("X-Forwarded-For", "192.0.2.7, 10.0.2.8, 10.0.1.5");
        assertEquals("10.0.2.8", RateLimitClientAddress.fromRequest(request));
        request.setRemoteAddr("10.0.2.9");
        assertEquals("10.0.2.9", RateLimitClientAddress.fromRequest(request));
        request.setRemoteAddr("fd01::3%eth0");
        assertThrows(ForbiddenException.class, () -> RateLimitClientAddress.fromRequest(request));
    }

    @ParameterizedTest
    @ValueSource(strings = {"localhost", "10.0.1.2,", "10.0.1.2/-1", "10.0.1.2/33", "::/0"})
    void invalidProxyConfigurationIsRefusedAtStartup(String entries) {
        assertThrows(IllegalArgumentException.class, () -> new RateLimitProxyPolicy(entries));
    }
}
