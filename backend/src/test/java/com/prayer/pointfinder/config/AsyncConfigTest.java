package com.prayer.pointfinder.config;

import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.scheduling.annotation.Async;
import org.springframework.scheduling.annotation.EnableAsync;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertTrue;

class AsyncConfigTest {

    /** WebSocket support registers executors too; Spring then stops picking one for {@code @Async}. */
    @Configuration
    @EnableAsync
    @Import(AsyncConfig.class)
    static class WithOtherExecutors {
        @Bean
        ThreadPoolTaskExecutor clientInboundChannelExecutor() {
            return new ThreadPoolTaskExecutor();
        }

        @Bean
        Worker worker() {
            return new Worker();
        }
    }

    static class Worker {
        @Async
        public CompletableFuture<String> background() {
            return CompletableFuture.completedFuture(Thread.currentThread().getName());
        }

        @Async("thumbnailExecutor")
        public CompletableFuture<String> thumbnail() {
            return CompletableFuture.completedFuture(Thread.currentThread().getName());
        }
    }

    @Test
    void backgroundWorkRunsOnLimitedPools() throws Exception {
        try (var context = new AnnotationConfigApplicationContext(WithOtherExecutors.class)) {
            Worker worker = context.getBean(Worker.class);

            String background = worker.background().get(10, TimeUnit.SECONDS);
            String thumbnail = worker.thumbnail().get(10, TimeUnit.SECONDS);

            assertTrue(background.startsWith("background-"), background);
            assertTrue(thumbnail.startsWith("thumb-"), thumbnail);
        }
    }
}
