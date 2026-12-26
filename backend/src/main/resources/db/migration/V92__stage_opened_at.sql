-- When a stage was opened during the event: by an operator, its trigger, its
-- schedule or a quiz. Stages open from the start keep NULL, so erasing progress
-- can close exactly the stages the event itself opened.
ALTER TABLE stages ADD COLUMN opened_at TIMESTAMP WITH TIME ZONE;

-- A game's first stage is created open. Any other open stage was opened by an event.
UPDATE stages s SET opened_at = s.updated_at
WHERE s.is_active
  AND EXISTS (SELECT 1 FROM stages earlier WHERE earlier.game_id = s.game_id AND earlier.created_at < s.created_at);
