-- Add home_city column and index to users table

BEGIN;

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS home_city TEXT NOT NULL DEFAULT 'claude-town';

CREATE INDEX IF NOT EXISTS idx_users_home_city ON users(home_city);

COMMIT;
