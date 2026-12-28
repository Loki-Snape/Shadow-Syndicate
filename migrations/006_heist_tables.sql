-- Heist runs, squad assignments, and move history tables

BEGIN;

-- HEIST RUNS TABLE
CREATE TABLE IF NOT EXISTS heist_runs (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    map_id VARCHAR(40) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'EXTRACTED', 'LOCKDOWN')),
    alarm INT NOT NULL DEFAULT 0 CHECK (alarm >= 0 AND alarm <= 100),
    current_room_id VARCHAR(40) NOT NULL,
    cleared_room_ids TEXT[] NOT NULL DEFAULT '{}',
    revealed_room_ids TEXT[] NOT NULL DEFAULT '{}',
    loot BIGINT NOT NULL DEFAULT 0 CHECK (loot >= 0),
    started_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ended_at TIMESTAMPTZ
);

-- HEIST AGENTS TABLE
CREATE TABLE IF NOT EXISTS heist_agents (
    run_id INT NOT NULL REFERENCES heist_runs(id) ON DELETE CASCADE,
    agent_id INT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    injured BOOLEAN NOT NULL DEFAULT FALSE,
    captured BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (run_id, agent_id)
);

-- HEIST MOVES TABLE
CREATE TABLE IF NOT EXISTS heist_moves (
    id SERIAL PRIMARY KEY,
    run_id INT NOT NULL REFERENCES heist_runs(id) ON DELETE CASCADE,
    agent_id INT REFERENCES agents(id) ON DELETE SET NULL,
    room_id VARCHAR(40) NOT NULL,
    odds INT NOT NULL,
    success BOOLEAN NOT NULL,
    alarm_after INT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- INDEXES FOR PERFORMANCE AND CONSTRAINTS
CREATE UNIQUE INDEX IF NOT EXISTS idx_heist_runs_one_active_per_user
    ON heist_runs(user_id)
    WHERE status = 'ACTIVE';
CREATE INDEX IF NOT EXISTS idx_heist_runs_user_id ON heist_runs(user_id);
CREATE INDEX IF NOT EXISTS idx_heist_agents_agent_id ON heist_agents(agent_id);
CREATE INDEX IF NOT EXISTS idx_heist_moves_run_id ON heist_moves(run_id);

COMMIT;
