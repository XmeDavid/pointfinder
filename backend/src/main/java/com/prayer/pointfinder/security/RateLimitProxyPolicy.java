package com.prayer.pointfinder.security;

import jakarta.servlet.ServletContext;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.web.servlet.ServletContextInitializer;
import org.springframework.security.web.util.matcher.IpAddressMatcher;
import org.springframework.stereotype.Component;

import java.net.InetAddress;
import java.util.Arrays;
import java.util.List;

@Component
final class RateLimitProxyPolicy implements ServletContextInitializer {
    private static final String ATTRIBUTE = RateLimitProxyPolicy.class.getName();
    private static final RateLimitProxyPolicy DEFAULT = new RateLimitProxyPolicy("");
    private final List<IpAddressMatcher> allowed;

    RateLimitProxyPolicy(@Value("${app.ha.rate-limit.trusted-proxies:}") String entries) {
        allowed = entries.isBlank() ? List.of() : Arrays.stream(entries.split(",", -1))
                .map(String::trim).map(RateLimitProxyPolicy::matcher).toList();
    }

    private static IpAddressMatcher matcher(String entry) {
        String[] parts = entry.split("/", -1);
        if (RateLimitClientAddress.parseLiteral(parts[0]) == null || parts.length > 2
                || (parts.length == 2 && !parts[1].matches("[1-9][0-9]{0,2}"))) {
            throw new IllegalArgumentException("Expected a literal proxy address or a nonzero CIDR prefix");
        }
        return new IpAddressMatcher(entry);
    }

    @Override
    public void onStartup(ServletContext context) {
        context.setAttribute(ATTRIBUTE, this);
    }

    static RateLimitProxyPolicy forRequest(HttpServletRequest request) {
        return request.getServletContext().getAttribute(ATTRIBUTE) instanceof RateLimitProxyPolicy policy ? policy : DEFAULT;
    }

    boolean isConfigured() {
        return !allowed.isEmpty();
    }

    boolean trusts(InetAddress address) {
        if (isConfigured()) {
            return allowed.stream().anyMatch(proxy -> proxy.matches(address.getHostAddress()));
        }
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
}
