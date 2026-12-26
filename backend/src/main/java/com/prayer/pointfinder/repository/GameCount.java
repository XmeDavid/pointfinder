package com.prayer.pointfinder.repository;

import java.util.UUID;

/** One row of a count grouped by game. */
public interface GameCount {
    UUID getGameId();

    long getTotal();
}
