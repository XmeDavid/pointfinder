package com.prayer.pointfinder.websocket;

import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.LockSupport;

public final class ReadyGrantChecks {
    public static final String HEADER = "pointfinderReadyChecks";
    private Map<RealtimeGrant.Scope, CompletableFuture<Boolean>> pending = new HashMap<>();

    synchronized CompletableFuture<Boolean> register(RealtimeGrant grant) {
        return pending.computeIfAbsent(grant.scope(), ignored -> new CompletableFuture<>());
    }

    void flush(RealtimeAccess access, UUID game) {
        Map<RealtimeGrant.Scope, CompletableFuture<Boolean>> ready;
        synchronized (this) {
            ready = pending;
            pending = new HashMap<>();
        }
        ready.forEach((grant, decision) -> resolve(access, game, grant, decision));
    }

    private void resolve(RealtimeAccess access, UUID game, RealtimeGrant.Scope scope, CompletableFuture<Boolean> decision) {
        try { decision.complete(access.currentScope(scope, game)); }
        catch (RuntimeException ex) { decision.completeExceptionally(ex); }
    }

    boolean atWriter(RealtimeGrant grant, RealtimeAccess access, UUID game) {
        boolean leader;
        CompletableFuture<Boolean> decision;
        var identity = grant.scope();
        synchronized (this) {
            leader = !pending.containsKey(identity);
            decision = pending.computeIfAbsent(identity, ignored -> new CompletableFuture<>());
        }
        if (leader) {
            LockSupport.parkNanos(TimeUnit.MILLISECONDS.toNanos(1));
            synchronized (this) { pending.remove(identity, decision); }
            resolve(access, game, identity, decision);
        }
        return decision.join();
    }
}
