ALTER TABLE games ADD COLUMN quiz_run_id uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE submissions ADD COLUMN quiz_run_id uuid;
CREATE UNIQUE INDEX uq_quiz_award ON submissions(quiz_run_id,team_id,base_id) WHERE quiz_run_id IS NOT NULL;
ALTER TABLE stages ADD COLUMN quiz_opened_run uuid;
ALTER TABLE activity_events ADD COLUMN quiz_audit_detail text, ADD COLUMN quiz_audit_reason varchar(500);
ALTER TABLE xp_awards ADD COLUMN adjusts_award_id uuid REFERENCES xp_awards(id);
CREATE INDEX idx_xp_adjustment ON xp_awards(adjusts_award_id) WHERE adjusts_award_id IS NOT NULL;

CREATE TABLE base_quizzes (
    id uuid PRIMARY KEY, game_id uuid NOT NULL REFERENCES games ON DELETE CASCADE,
    base_id uuid NOT NULL REFERENCES bases ON DELETE CASCADE, challenge_id uuid NOT NULL REFERENCES challenges ON DELETE CASCADE,
    revision_id uuid NOT NULL, detached_at timestamptz
);
CREATE UNIQUE INDEX uq_active_quiz_base ON base_quizzes(base_id) WHERE detached_at IS NULL;
CREATE UNIQUE INDEX uq_active_quiz_host ON base_quizzes(challenge_id) WHERE detached_at IS NULL;
CREATE TABLE base_quiz_revisions (
    id uuid PRIMARY KEY, quiz_id uuid NOT NULL REFERENCES base_quizzes ON DELETE CASCADE,
    min_pass_marks int NOT NULL CHECK(min_pass_marks BETWEEN 1 AND 2000), questions jsonb NOT NULL,
    created_by uuid REFERENCES users ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(quiz_id,id)
);
ALTER TABLE base_quizzes ADD FOREIGN KEY(id,revision_id) REFERENCES base_quiz_revisions(quiz_id,id) DEFERRABLE INITIALLY DEFERRED;
CREATE TABLE base_quiz_runs (
    run_id uuid NOT NULL, team_id uuid NOT NULL REFERENCES teams ON DELETE CASCADE,
    quiz_id uuid NOT NULL REFERENCES base_quizzes ON DELETE CASCADE,
    slot_version bigint NOT NULL DEFAULT 1, used int NOT NULL DEFAULT 0, allowed int NOT NULL DEFAULT 1,
    rescued boolean NOT NULL DEFAULT false, PRIMARY KEY(run_id,team_id,quiz_id), CHECK(used BETWEEN 0 AND allowed)
);
CREATE TABLE base_quiz_attempts (
    id uuid PRIMARY KEY, run_id uuid NOT NULL, team_id uuid NOT NULL, quiz_id uuid NOT NULL, revision_id uuid NOT NULL,
    slot bigint NOT NULL, request_key uuid NOT NULL, answers jsonb NOT NULL, earned int NOT NULL, maximum int NOT NULL,
    passed boolean NOT NULL, effective_pass boolean NOT NULL, counted boolean NOT NULL, receipt_duplicate boolean NOT NULL,
    receipt_award uuid, player_id uuid REFERENCES players ON DELETE SET NULL, actor_name text, actor_device text,
    received_at timestamptz NOT NULL DEFAULT now(), UNIQUE(team_id,request_key),
    FOREIGN KEY(run_id,team_id,quiz_id) REFERENCES base_quiz_runs ON DELETE CASCADE,
    FOREIGN KEY(quiz_id,revision_id) REFERENCES base_quiz_revisions(quiz_id,id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX uq_counted_quiz_slot ON base_quiz_attempts(run_id,team_id,quiz_id,slot) WHERE counted;
CREATE TABLE base_quiz_actions (
    id uuid PRIMARY KEY, run_id uuid NOT NULL, team_id uuid NOT NULL, quiz_id uuid NOT NULL,
    request_key uuid NOT NULL, slot bigint NOT NULL, opens_slot boolean NOT NULL, kind text NOT NULL, attempt_id uuid,
    actor_id uuid REFERENCES users ON DELETE SET NULL, actor_name text NOT NULL, reason varchar(500) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(team_id,request_key),
    FOREIGN KEY(run_id,team_id,quiz_id) REFERENCES base_quiz_runs ON DELETE CASCADE
);
CREATE UNIQUE INDEX uq_quiz_issued_slot ON base_quiz_actions(run_id,team_id,quiz_id,slot) WHERE opens_slot;
