package com.prayer.pointfinder.dto.response;

import java.util.UUID;

public record PlayerAuthResponse(
        String token,
        PlayerInfo player,
        TeamInfo team,
        GameInfo game,
        @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) GuestResume guestResume
) {
    public PlayerAuthResponse(String token, PlayerInfo player, TeamInfo team, GameInfo game) {
        this(token, player, team, game, null);
    }

    public record GuestResume(String joinCode, String secret) {
        @Override public String toString() { return "GuestResume[redacted]"; }
    }
    /** The one shape every player session starts from: join today, recover since PF-01. */
    public static PlayerAuthResponse of(String token, com.prayer.pointfinder.entity.Player player,
                                        com.prayer.pointfinder.entity.Team team,
                                        com.prayer.pointfinder.entity.Game game) {
        return new PlayerAuthResponse(
                token,
                new PlayerInfo(player.getId(), player.getDisplayName(), player.getDeviceId()),
                new TeamInfo(team.getId(), team.getName(), team.getColor()),
                new GameInfo(game.getId(), game.getName(), game.getDescription(), game.getStatus().name(), game.getTileSource(), game.getContentLanguage())
        );
    }


    public record PlayerInfo(
            UUID id,
            String displayName,
            String deviceId
    ) {}

    public record TeamInfo(
            UUID id,
            String name,
            String color
    ) {}

    public record GameInfo(
            UUID id,
            String name,
            String description,
            String status,
            String tileSource,
            /** ISO 639-1 code of the game's content language, or null when unknown. */
            String contentLanguage
    ) {}
}
