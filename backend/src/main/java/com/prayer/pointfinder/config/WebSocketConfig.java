package com.prayer.pointfinder.config;

import com.prayer.pointfinder.security.RateLimitClientAddress;
import com.prayer.pointfinder.websocket.RealtimeAccess;
import com.prayer.pointfinder.websocket.GameSubscriptionRegistry;
import com.prayer.pointfinder.websocket.SockJsDeliveryCodec;
import com.prayer.pointfinder.websocket.StompAuthErrorHandler;
import com.prayer.pointfinder.websocket.StompDeliveryGate;
import com.prayer.pointfinder.websocket.StompWriterBatch;
import com.prayer.pointfinder.websocket.WebSocketAuthChannelInterceptor;

import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.messaging.simp.config.ChannelRegistration;
import org.springframework.messaging.simp.broker.AbstractBrokerMessageHandler;
import org.springframework.messaging.simp.broker.SimpleBrokerMessageHandler;
import org.springframework.messaging.simp.user.UserDestinationResolver;
import org.springframework.messaging.simp.config.MessageBrokerRegistry;
import org.springframework.messaging.support.AbstractSubscribableChannel;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.config.annotation.DelegatingWebSocketMessageBrokerConfiguration;
import org.springframework.web.socket.config.annotation.StompEndpointRegistry;
import org.springframework.web.socket.config.annotation.WebSocketMessageBrokerConfigurer;

import java.util.concurrent.Executor;

@Configuration
@Import(WebSocketConfig.Broker.class)
@RequiredArgsConstructor
public class WebSocketConfig implements WebSocketMessageBrokerConfigurer {

    @Value("${app.cors.allowed-origins}")
    private String allowedOrigins;
    private final WebSocketAuthChannelInterceptor webSocketAuthChannelInterceptor;
    private final StompAuthErrorHandler stompAuthErrorHandler;

    @Configuration(proxyBeanMethods = false)
    @RequiredArgsConstructor
    static class Broker extends DelegatingWebSocketMessageBrokerConfiguration {
        private final RealtimeAccess access;

        @Bean
        @Override
        public AbstractBrokerMessageHandler simpleBrokerMessageHandler(
                @Qualifier("clientInboundChannel") AbstractSubscribableChannel inbound,
                @Qualifier("clientOutboundChannel") AbstractSubscribableChannel outbound,
                @Qualifier("brokerChannel") AbstractSubscribableChannel broker, UserDestinationResolver resolver) {
            var handler = super.simpleBrokerMessageHandler(inbound, outbound, broker, resolver);
            if (handler instanceof SimpleBrokerMessageHandler simple) simple.setSubscriptionRegistry(new GameSubscriptionRegistry(1024));
            return handler;
        }

        @Bean
        @Override
        public AbstractSubscribableChannel clientOutboundChannel(@Qualifier("clientOutboundChannelExecutor") Executor executor) {
            return super.clientOutboundChannel(StompWriterBatch.wrap(executor));
        }

        @Bean
        @Override
        public WebSocketHandler subProtocolWebSocketHandler(
                @Qualifier("clientInboundChannel") AbstractSubscribableChannel inbound,
                @Qualifier("clientOutboundChannel") AbstractSubscribableChannel outbound) {
            var handler = new StompDeliveryGate(inbound, outbound, access);
            handler.setPhase(getPhase());
            return handler;
        }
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
                .withSockJS().setMessageCodec(new SockJsDeliveryCodec());
        registry.addEndpoint("/ws-native")
                .addInterceptors(clientAddress)
                .setAllowedOrigins(allowedOrigins.split(","));
    }

    @Override
    public void configureClientInboundChannel(ChannelRegistration registration) {
        registration.interceptors(webSocketAuthChannelInterceptor);
    }
}
