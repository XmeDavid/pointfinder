package com.prayer.pointfinder.repository;

import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

@Repository
@RequiredArgsConstructor
public class TeamUploadRepository {
    private final NamedParameterJdbcTemplate jdbc;

    public void record(UUID gameId, UUID teamId, String fileUrl) {
        jdbc.update("""
                INSERT INTO team_upload_receipts (game_id, team_id, file_url)
                VALUES (:gameId, :teamId, :fileUrl)
                """, Map.of("gameId", gameId, "teamId", teamId, "fileUrl", fileUrl));
    }

    public boolean ownsAll(UUID gameId, UUID teamId, Collection<String> fileUrls) {
        Set<String> urls = Set.copyOf(fileUrls);
        if (urls.isEmpty()) return true;
        return jdbc.queryForObject("""
                SELECT count(*) FROM team_upload_receipts
                WHERE game_id = :gameId AND team_id = :teamId AND file_url IN (:urls)
                """, Map.of("gameId", gameId, "teamId", teamId, "urls", urls), Long.class) == urls.size();
    }
}
