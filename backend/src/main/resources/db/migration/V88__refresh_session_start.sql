ALTER TABLE refresh_tokens ADD COLUMN session_started_at TIMESTAMPTZ;

UPDATE refresh_tokens SET session_started_at = created_at;

ALTER TABLE refresh_tokens
    ALTER COLUMN session_started_at SET DEFAULT CURRENT_TIMESTAMP,
    ALTER COLUMN session_started_at SET NOT NULL;
