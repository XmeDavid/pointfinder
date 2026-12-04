ALTER TABLE players ADD COLUMN resume_hash varchar(64),
    ADD COLUMN rejoin_code_hash varchar(64),
    ADD COLUMN rejoin_code_expires_at timestamptz;
CREATE UNIQUE INDEX players_resume_hash ON players (resume_hash) WHERE resume_hash IS NOT NULL;
CREATE UNIQUE INDEX players_rejoin_code_hash ON players (rejoin_code_hash) WHERE rejoin_code_hash IS NOT NULL;

ALTER TABLE games ADD COLUMN creator_explicitly_invited boolean NOT NULL DEFAULT false;
