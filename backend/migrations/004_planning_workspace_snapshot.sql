-- Optional browser workspace snapshots. Canonical network drafts remain unchanged.
ALTER TABLE planning_drafts
    ADD COLUMN IF NOT EXISTS client_snapshot JSONB NULL;
