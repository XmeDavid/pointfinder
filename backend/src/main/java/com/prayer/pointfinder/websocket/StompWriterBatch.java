package com.prayer.pointfinder.websocket;

import org.springframework.messaging.support.MessageHandlingRunnable;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

public final class StompWriterBatch {
    public static final String HEADER = "pointfinderWriterBatch";
    private static final int MAX_WRITERS = 64;
    private static final ThreadLocal<Slot> CURRENT = new ThreadLocal<>();
    private final List<Runnable> tasks = new ArrayList<>();
    private Executor outbound;
    private boolean closed;

    public static Executor wrap(Executor executor) {
        return task -> {
            if (task instanceof MessageHandlingRunnable send && send.getMessageHandler() instanceof StompDeliveryGate
                    && send.getMessage().getHeaders().get(HEADER) instanceof StompWriterBatch batch
                    && batch.offer(executor, task)) return;
            executor.execute(task);
        };
    }

    private synchronized boolean offer(Executor executor, Runnable task) {
        if (closed) return false;
        outbound = executor;
        tasks.add(task);
        if (tasks.size() == MAX_WRITERS) submit();
        return true;
    }

    public synchronized void finish() {
        closed = true;
        if (!tasks.isEmpty()) submit();
    }

    private void submit() {
        var group = List.copyOf(tasks);
        tasks.clear();
        outbound.execute(() -> {
            if (group.size() == 1) {
                group.getFirst().run();
                return;
            }
            var ready = new CountDownLatch(group.size());
            var checks = new ReadyGrantChecks();
            try (var writers = Executors.newVirtualThreadPerTaskExecutor()) {
                for (var send : group) writers.execute(() -> {
                    var slot = new Slot(ready, checks);
                    CURRENT.set(slot);
                    try { send.run(); }
                    finally { slot.arrive(); CURRENT.remove(); }
                });
            }
        });
    }

    static Slot current() { return CURRENT.get(); }

    static final class Slot {
        private final CountDownLatch ready;
        final ReadyGrantChecks checks;
        private boolean arrived;

        Slot(CountDownLatch ready, ReadyGrantChecks checks) { this.ready = ready; this.checks = checks; }

        private void arrive() {
            if (!arrived) { arrived = true; ready.countDown(); }
        }

        boolean atReadyWriter() {
            if (this != current() || arrived) return false;
            arrive();
            try { return ready.await(1, TimeUnit.SECONDS); }
            catch (InterruptedException ex) { Thread.currentThread().interrupt(); return false; }
        }
    }
}
