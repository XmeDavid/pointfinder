package com.prayer.pointfinder.realtime;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.prayer.pointfinder.config.HaProperties;
import com.prayer.pointfinder.ha.InstanceIdentity;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class RealtimeOutboxConsumerTest {

    private final RealtimeOutboxRepository repository = mock(RealtimeOutboxRepository.class);
    private final RealtimeDispatcher dispatcher = mock(RealtimeDispatcher.class);
    private RealtimeOutboxConsumer consumer;

    @BeforeEach
    void setUp() {
        when(repository.loadCursor(anyString())).thenReturn(Optional.of(100L));
        when(repository.snapshot()).thenReturn(new RealtimeOutboxRepository.Snapshot(100, 100));
        UUID gameId = UUID.randomUUID();
        RealtimeOutboxRepository.Row row = new RealtimeOutboxRepository.Row(
                1, 105, "node-a", gameId, "ALL", null, "activity", "{\"type\":\"activity\"}", Instant.now());
        when(repository.fetch(anyLong(), anyLong(), anyLong(), anyInt())).thenAnswer(call -> {
            long from = call.getArgument(0);
            long to = call.getArgument(1);
            return from <= row.txId() && row.txId() < to ? List.of(row) : List.of();
        });
        consumer = new RealtimeOutboxConsumer(repository, dispatcher, new ObjectMapper(),
                new InstanceIdentity("node-a"), new HaProperties.Outbox(), new SimpleMeterRegistry());
        consumer.start();
    }

    @Test
    void rowsTheCursorHasPassedAreNotReportedAsLagging() {
        when(repository.snapshot()).thenReturn(new RealtimeOutboxRepository.Snapshot(110, 110));

        assertEquals(1, consumer.poll());

        assertEquals(110, consumer.cursor());
        assertEquals(0, consumer.deliveredAheadOfCursor());
    }

    @Test
    void rowsAheadOfAStuckTransactionAreRememberedUntilItEnds() {
        when(repository.snapshot()).thenReturn(new RealtimeOutboxRepository.Snapshot(103, 110));
        assertEquals(1, consumer.poll());
        assertEquals(0, consumer.poll());
        assertEquals(1, consumer.deliveredAheadOfCursor());

        when(repository.snapshot()).thenReturn(new RealtimeOutboxRepository.Snapshot(110, 110));
        assertEquals(0, consumer.poll());

        assertEquals(0, consumer.deliveredAheadOfCursor());
        verify(dispatcher, times(1)).dispatch(any());
    }
}
