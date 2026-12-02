package com.prayer.pointfinder.security;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.server.HandshakeInterceptor;

import java.util.Map;

public final class RateLimitClientAddress implements HandshakeInterceptor {
    private static final String ATTRIBUTE = RateLimitClientAddress.class.getName();
    private static final String UNKNOWN = "unknown";

    public static String fromRequest(HttpServletRequest request) {
        String peer = request.getRemoteAddr();
        return peer == null || peer.isBlank() ? UNKNOWN : peer;
    }

    public static String fromSession(Map<String, Object> attributes) {
        return attributes != null && attributes.get(ATTRIBUTE) instanceof String peer ? peer : UNKNOWN;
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
