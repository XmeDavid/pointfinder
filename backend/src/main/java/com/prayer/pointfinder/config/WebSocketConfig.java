package com.prayer.pointfinder.config;

import com.prayer.pointfinder.security.RateLimitClientAddress;
import com.prayer.pointfinder.websocket.StompAuthErrorHandler;
import com.prayer.pointfinder.websocket.StompDeliveryGate;
import com.prayer.pointfinder.websocket.WebSocketAuthChannelInterceptor;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.messaging.simp.config.MessageBrokerRegistry;
import org.springframework.messaging.simp.config.ChannelRegistration;
import org.springframework.web.socket.config.annotation.EnableWebSocketMessageBroker;
import org.springframework.web.socket.config.annotation.StompEndpointRegistry;
import org.springframework.web.socket.config.annotation.WebSocketMessageBrokerConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketTransportRegistration;

@Configuration
@EnableWebSocketMessageBroker
@RequiredArgsConstructor
public class WebSocketConfig implements WebSocketMessageBrokerConfigurer {

    @Value("${app.cors.allowed-origins}")
    private String allowedOrigins;
    private final WebSocketAuthChannelInterceptor webSocketAuthChannelInterceptor;
    private final StompAuthErrorHandler stompAuthErrorHandler;
    private final StompDeliveryGate deliveryGate;

    @Override
    public void configureWebSocketTransport(WebSocketTransportRegistration registration) {
        registration.addDecoratorFactory(deliveryGate);
    }

    @Override
    public void configureClientOutboundChannel(ChannelRegistration registration) {
        registration.interceptors(deliveryGate);
    }

    @Override
    public void configureMessageBroker(MessageBrokerRegistry config) {
        config.enableSimpleBroker("/topic");
        config.setApplicationDestinationPrefixes("/app");
    }

    @Override
    public void registerStompEndpoints(StompEndpointRegistry registry) {
        registry.setErrorHandler(stompAuthErrorHandler);
        var clientAddress = new RateLimitClientAddress();
        registry.addEndpoint("/ws")
                .addInterceptors(clientAddress)
                .setAllowedOrigins(allowedOrigins.split(","))
                .withSockJS();
        registry.addEndpoint("/ws-native")
                .addInterceptors(clientAddress)
                .setAllowedOrigins(allowedOrigins.split(","));
    }

    @Override
    public void configureClientInboundChannel(ChannelRegistration registration) {
        registration.interceptors(webSocketAuthChannelInterceptor);
    }
}
