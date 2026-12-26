package com.prayer.pointfinder.dto.response;

import java.util.List;

/** What a library card says about a game. Only the organizer's games list carries it. */
public record GameListSummary(
        int baseCount,
        int challengeCount,
        int teamCount,
        /** NFC bases still waiting for a tag. */
        int unlinkedTagCount,
        /** Answers waiting for an organizer. */
        int pendingReviewCount,
        /** Where the bases are, in route order, for the card's drawing. */
        List<Position> basePositions
) {
    public record Position(double lat, double lng) {}
}
