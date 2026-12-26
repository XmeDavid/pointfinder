-- Sign-in through the shared login service (OpenID Connect).
--
-- An account is the pair (auth_issuer, auth_subject). login_email is the address the login
-- service last reported. It is normally the same as email; it differs while another account
-- still holds that address, because accounts are never matched by address.

ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE users
    ADD COLUMN auth_issuer  VARCHAR(255),
    ADD COLUMN auth_subject VARCHAR(255),
    ADD COLUMN login_email  VARCHAR(255),
    ADD CONSTRAINT ck_users_auth_identity CHECK ((auth_issuer IS NULL) = (auth_subject IS NULL));

CREATE UNIQUE INDEX uq_users_auth_identity ON users (auth_issuer, auth_subject)
    WHERE auth_issuer IS NOT NULL AND auth_subject IS NOT NULL;

-- One sign-in at the login service. Every PointFinder session that came from it points here, so
-- one check answers for all of them and signing out ends them together.
CREATE TABLE oidc_sessions (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id       UUID         NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    subject       VARCHAR(255) NOT NULL,
    refresh_token TEXT         NOT NULL,
    id_token      TEXT         NOT NULL,
    -- When the login service last said this sign-in is still good, and when to ask again.
    confirmed_at  TIMESTAMPTZ  NOT NULL,
    check_at      TIMESTAMPTZ  NOT NULL,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX idx_oidc_sessions_user ON oidc_sessions (user_id);

ALTER TABLE refresh_tokens ADD COLUMN oidc_session_id UUID REFERENCES oidc_sessions(id) ON DELETE CASCADE;
CREATE INDEX idx_refresh_tokens_oidc_session ON refresh_tokens (oidc_session_id);

-- Sign-in attempts that already came back. A second callback with the same state is refused on
-- every instance, before the code is sent anywhere.
CREATE TABLE oidc_used_states (
    state_hash VARCHAR(64) PRIMARY KEY,
    expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_oidc_used_states_expires ON oidc_used_states (expires_at);

-- One-time codes that carry a finished sign-in to the player app's own session store or into the
-- native app. Only the hash is kept, and the code works only with the verifier of the page or app
-- that started the sign-in.
CREATE TABLE oidc_handoffs (
    code_hash       VARCHAR(64)  PRIMARY KEY,
    challenge       VARCHAR(64)  NOT NULL,
    user_id         UUID         NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    oidc_session_id UUID         NOT NULL REFERENCES oidc_sessions(id) ON DELETE CASCADE,
    next_path       TEXT         NOT NULL,
    expires_at      TIMESTAMPTZ  NOT NULL
);
CREATE INDEX idx_oidc_handoffs_expires ON oidc_handoffs (expires_at);
CREATE INDEX idx_oidc_handoffs_session ON oidc_handoffs (oidc_session_id);
