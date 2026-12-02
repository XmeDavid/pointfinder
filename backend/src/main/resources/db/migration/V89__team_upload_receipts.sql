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

-- Historical media referenced by submissions. Files are stored under a
-- server-generated game prefix, so only references inside the submission's own
-- game are considered, and only when exactly one team in that game references
-- the file. Rows whose file_urls is not valid JSON are skipped rather than
-- failing the migration.
INSERT INTO team_upload_receipts (game_id, team_id, file_url)
SELECT t.game_id, min(s.team_id::text)::uuid, ref.url
FROM submissions s
JOIN teams t ON t.id = s.team_id
CROSS JOIN LATERAL (
    SELECT s.file_url AS url WHERE s.file_url IS NOT NULL
    UNION
    SELECT jsonb_array_elements_text(s.file_urls::jsonb)
    WHERE s.file_urls IS NOT NULL
      AND pg_input_is_valid(s.file_urls, 'jsonb')
      AND jsonb_typeof(s.file_urls::jsonb) = 'array'
) ref
WHERE position('/' || t.game_id::text || '/' IN ref.url) > 0
GROUP BY t.game_id, ref.url
HAVING count(DISTINCT s.team_id) = 1
ON CONFLICT (game_id, file_url) DO NOTHING;
