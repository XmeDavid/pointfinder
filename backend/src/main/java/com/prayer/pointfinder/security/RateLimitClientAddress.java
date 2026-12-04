package com.prayer.pointfinder.security;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.server.HandshakeInterceptor;

import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.UnknownHostException;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * Client address used as the key for abuse limits.
 *
 * <p>Production traffic reaches the backend through private-network proxies
 * (tunnel ingress, frontend nginx), each of which appends the address it saw
 * to {@code X-Forwarded-For}. The header is honoured only when the socket peer
 * is itself on a private network, and it is read from right to left: trusted
 * private hops are skipped and the first public address is the client. Entries
 * a client wrote into the header itself sit to the left of that address and
 * are never reached. A request whose socket peer is public is keyed by that
 * peer and its header is ignored.
 *
 * <p>Once selected, IPv4 (including mapped IPv4) keeps its per-address key.
 * IPv6 shares a budget across the /64, including households or carriers on
 * that prefix. A socket zone may be discarded for keying, never for granting
 * proxy trust. Unidentifiable peers share only the reserved unknown bucket.
 */
public final class RateLimitClientAddress implements HandshakeInterceptor {
    private static final String ATTRIBUTE = RateLimitClientAddress.class.getName();
    private static final String UNKNOWN = "unknown";
    private static final String FORWARDED_FOR = "X-Forwarded-For";
    private static final Pattern IPV4 = Pattern.compile("(?:(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)\\.){3}(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)");
    private static final Pattern IPV6 = Pattern.compile("[0-9a-fA-F:.]*:[0-9a-fA-F:.]*");
    private static final Pattern SCOPED_IPV6 = Pattern.compile("(" + IPV6.pattern() + ")%[a-zA-Z0-9_.-]+");

    public static String fromRequest(HttpServletRequest request) {
        String peer = request.getRemoteAddr();
        if (peer == null || peer.isBlank()) {
            return UNKNOWN;
        }
        InetAddress peerAddress = parseLiteral(peer);
        if (peerAddress == null) {
            var scoped = SCOPED_IPV6.matcher(peer);
            return scoped.matches() ? key(parseLiteral(scoped.group(1))) : UNKNOWN;
        }
        if (!isTrustedProxy(peerAddress)) {
            return key(peerAddress);
        }
        List<String> hops = forwardedHops(request);
        InetAddress client = peerAddress;
        for (int i = hops.size() - 1; i >= 0; i--) {
            InetAddress hop = parseLiteral(hops.get(i));
            if (hop == null) {
                break;
            }
            client = hop;
            if (!isTrustedProxy(hop)) {
                break;
            }
        }
        return key(client);
    }

    private static String key(InetAddress address) {
        if (address == null) {
            return UNKNOWN;
        }
        if (address instanceof Inet4Address) {
            return address.getHostAddress();
        }
        var bytes = ByteBuffer.wrap(address.getAddress());
        return "%x:%x:%x:%x::/64".formatted(bytes.getShort(), bytes.getShort(), bytes.getShort(), bytes.getShort());
    }

    public static String fromSession(Map<String, Object> attributes) {
        return attributes != null && attributes.get(ATTRIBUTE) instanceof String peer ? peer : UNKNOWN;
    }

    private static List<String> forwardedHops(HttpServletRequest request) {
        List<String> hops = new ArrayList<>();
        for (String value : Collections.list(request.getHeaders(FORWARDED_FOR))) {
            for (String part : value.split(",")) {
                String hop = part.trim();
                if (!hop.isEmpty()) {
                    hops.add(hop);
                }
            }
        }
        return hops;
    }

    /** Parses an IP literal without ever performing a name lookup. */
    static InetAddress parseLiteral(String value) {
        if (!IPV4.matcher(value).matches() && !IPV6.matcher(value).matches()) {
            return null;
        }
        try {
            return InetAddress.getByName(value);
        } catch (UnknownHostException | SecurityException e) {
            return null;
        }
    }

    static boolean isTrustedProxy(InetAddress address) {
        if (address.isLoopbackAddress() || address.isSiteLocalAddress() || address.isLinkLocalAddress()) {
            return true;
        }
        byte[] bytes = address.getAddress();
        if (bytes.length == 4) {
            // 100.64.0.0/10 shared address space (overlay and carrier-grade NAT)
            return (bytes[0] & 0xff) == 100 && (bytes[1] & 0xc0) == 64;
        }
        // fc00::/7 unique local addresses
        return (bytes[0] & 0xfe) == 0xfc;
    }

    @Override
    public boolean beforeHandshake(ServerHttpRequest request, ServerHttpResponse response,
                                   WebSocketHandler handler, Map<String, Object> attributes) {
        attributes.put(ATTRIBUTE, request instanceof ServletServerHttpRequest servlet
                ? fromRequest(servlet.getServletRequest()) : UNKNOWN);
        return true;
    }

    @Override
    public void afterHandshake(ServerHttpRequest request, ServerHttpResponse response,
                               WebSocketHandler handler, Exception exception) {
    }
}
