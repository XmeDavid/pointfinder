package com.prayer.pointfinder.security;

import com.prayer.pointfinder.exception.ForbiddenException;
import jakarta.servlet.http.HttpServletRequest;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.security.access.AccessDeniedException;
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
import java.util.Optional;
import java.util.regex.Pattern;

/**
 * Client address used as the key for abuse limits.
 *
 * <p>Only trusted socket peers may supply forwarding metadata. Walk from the
 * right and stop at the first untrusted address. HAProxy's direct API route
 * relies on the upstream edge to supply the client hop; frontend nginx appends
 * its observed peer. An incomplete chain is not evidence of a client address.
 *
 * <p>Once selected, IPv4 (including mapped IPv4) keeps its per-address key.
 * IPv6 shares a budget across the /64, including households or carriers on
 * that prefix. A socket zone may be discarded for keying, never for granting
 * proxy trust. An unresolved identity must never become a limiter key.
 */
@Slf4j
public final class RateLimitClientAddress implements HandshakeInterceptor {
    private static final String ATTRIBUTE = RateLimitClientAddress.class.getName();
    private static final String FORWARDED_FOR = "X-Forwarded-For";
    private static final Pattern IPV4 = Pattern.compile("(?:(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)\\.){3}(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)");
    private static final Pattern IPV6 = Pattern.compile("[0-9a-fA-F:.]*:[0-9a-fA-F:.]*");
    private static final Pattern SCOPED_IPV6 = Pattern.compile("(" + IPV6.pattern() + ")%[a-zA-Z0-9_.-]+");

    public static String fromRequest(HttpServletRequest request) {
        return resolve(request).orElseThrow(() -> {
            // Every visitor of a server behind an unlisted private-network proxy ends up here.
            log.warn("Refused {}: peer {} reported no usable client address. If clients reach this server over a private network, "
                    + "set app.ha.rate-limit.trusted-proxies to the proxy's address", request.getRequestURI(), request.getRemoteAddr());
            return new ForbiddenException("You are not authorized to perform this action");
        });
    }

    private record ClientKey(String value) {}

    private static Optional<String> resolve(HttpServletRequest request) {
        String peer = request.getRemoteAddr();
        if (peer == null || peer.isBlank()) {
            return Optional.empty();
        }
        var proxies = RateLimitProxyPolicy.forRequest(request);
        InetAddress peerAddress = parseLiteral(peer);
        if (peerAddress == null) {
            var scoped = SCOPED_IPV6.matcher(peer);
            InetAddress scopedAddress = scoped.matches() ? parseLiteral(scoped.group(1)) : null;
            if (scopedAddress != null && proxies.isConfigured() && proxies.trusts(scopedAddress)) {
                return Optional.empty();
            }
            return key(scopedAddress);
        }
        if (peerAddress.isAnyLocalAddress() || !proxies.trusts(peerAddress)) {
            return key(peerAddress);
        }
        List<String> hops = forwardedHops(request);
        if (hops.isEmpty() && !proxies.isConfigured()) {
            return key(peerAddress);
        }
        for (int i = hops.size() - 1; i >= 0; i--) {
            InetAddress hop = parseLiteral(hops.get(i));
            if (hop == null || hop.isAnyLocalAddress()) {
                return Optional.empty();
            }
            if (!proxies.trusts(hop)) {
                return key(hop);
            }
        }
        return Optional.empty();
    }

    private static Optional<String> key(InetAddress address) {
        if (address == null || address.isAnyLocalAddress()) {
            return Optional.empty();
        }
        if (address instanceof Inet4Address) {
            return Optional.of(address.getHostAddress());
        }
        var bytes = ByteBuffer.wrap(address.getAddress());
        return Optional.of("%x:%x:%x:%x::/64".formatted(bytes.getShort(), bytes.getShort(), bytes.getShort(), bytes.getShort()));
    }

    public static String fromSession(Map<String, Object> attributes) {
        if (attributes != null && attributes.get(ATTRIBUTE) instanceof ClientKey key) {
            return key.value();
        }
        throw new AccessDeniedException("Missing broadcast client identity");
    }

    private static List<String> forwardedHops(HttpServletRequest request) {
        List<String> hops = new ArrayList<>();
        for (String value : Collections.list(request.getHeaders(FORWARDED_FOR))) {
            for (String part : value.split(",", -1)) {
                hops.add(part.trim());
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

    @Override
    public boolean beforeHandshake(ServerHttpRequest request, ServerHttpResponse response,
                                   WebSocketHandler handler, Map<String, Object> attributes) {
        attributes.remove(ATTRIBUTE);
        if (request instanceof ServletServerHttpRequest servlet) {
            resolve(servlet.getServletRequest()).ifPresent(key -> attributes.put(ATTRIBUTE, new ClientKey(key)));
        }
        return true;
    }

    @Override
    public void afterHandshake(ServerHttpRequest request, ServerHttpResponse response,
                               WebSocketHandler handler, Exception exception) {
    }
}
