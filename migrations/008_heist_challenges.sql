-- Heist mini-game challenges table

BEGIN;

-- HEIST CHALLENGES TABLE
CREATE TABLE IF NOT EXISTS heist_challenges (
    id SERIAL PRIMARY KEY,
    run_id INT NOT NULL REFERENCES heist_runs(id) ON DELETE CASCADE,
    agent_id INT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    room_id VARCHAR(40) NOT NULL,
    type VARCHAR(20) NOT NULL CHECK (type IN ('CODE', 'GRID', 'DUEL')),
    secret JSONB NOT NULL,
    state JSONB NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'WON', 'LOST')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ended_at TIMESTAMPTZ
);

-- INDEXES FOR PERFORMANCE AND CONSTRAINTS
CREATE UNIQUE INDEX IF NOT EXISTS idx_heist_challenges_one_open_per_run
    ON heist_challenges(run_id)
    WHERE status = 'OPEN';
CREATE INDEX IF NOT EXISTS idx_heist_challenges_run_id ON heist_challenges(run_id);

COMMIT;
