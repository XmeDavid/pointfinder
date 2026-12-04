package com.prayer.pointfinder.websocket;

import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;

public final class ReadyGrantChecks {
    private final Map<RealtimeGrant.Scope, Boolean> readyDecisions = new ConcurrentHashMap<>();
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

    boolean forReadyCohort(RealtimeGrant grant, RealtimeAccess access, UUID game) {
        return readyDecisions.computeIfAbsent(grant.scope(), scope -> access.currentScope(scope, game));
    }
}
