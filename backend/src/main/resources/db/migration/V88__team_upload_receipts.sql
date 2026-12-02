CREATE TABLE team_upload_receipts (
    game_id UUID NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    team_id UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    file_url TEXT NOT NULL,
    PRIMARY KEY (game_id, file_url)
);

INSERT INTO team_upload_receipts (game_id, team_id, file_url)
SELECT s.game_id, min(p.team_id::text)::uuid, s.file_url
FROM upload_sessions s
JOIN players p ON p.id = s.player_id
JOIN teams t ON t.id = p.team_id AND t.game_id = s.game_id
WHERE s.status = 'completed' AND s.file_url IS NOT NULL
GROUP BY s.game_id, s.file_url
HAVING count(DISTINCT p.team_id) = 1;
