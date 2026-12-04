package com.prayer.pointfinder.xp;

import com.prayer.pointfinder.entity.XpAward;
import com.prayer.pointfinder.entity.XpAwardKind;
import com.prayer.pointfinder.entity.XpCycle;
import com.prayer.pointfinder.repository.XpAwardRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class QuizProfileReversalTest {
    @Mock XpAwardRepository awards;
    @InjectMocks XpService service;

    @Test void accountCountsOnlyCurrentlyCreditedBasesAcrossReversalAndRestore() {
        UUID user = UUID.randomUUID();
        var cycle = XpCycle.builder().id(UUID.randomUUID()).build();
        var base = XpAward.builder().id(UUID.randomUUID()).cycle(cycle).kind(XpAwardKind.base_completed).amount(5).build();
        var checkIn = XpAward.builder().id(UUID.randomUUID()).cycle(cycle).kind(XpAwardKind.check_in).amount(1).build();
        var refund = XpAward.builder().cycle(cycle).kind(XpAwardKind.reversal).adjustsAwardId(base.getId()).amount(-5).build();
        var restore = XpAward.builder().cycle(cycle).kind(XpAwardKind.reversal).adjustsAwardId(base.getId()).amount(5).build();
        when(awards.earnedForUser(user)).thenReturn(List.of(refund, checkIn, base), List.of(restore, refund, checkIn, base));
        var reversed = service.profile(user);
        assertEquals(1, reversed.xp());
        assertEquals(0, reversed.basesCompleted());
        var restored = service.profile(user);
        assertEquals(6, restored.xp());
        assertEquals(1, restored.basesCompleted());
    }
}
