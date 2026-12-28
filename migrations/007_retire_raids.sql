-- Retire legacy timed raids: fail in-progress raids and release agents

BEGIN;

UPDATE raid_logs
SET status = 'FAILED',
    completed_at = NOW()
WHERE status = 'IN_PROGRESS';

UPDATE agents
SET status = 'IDLE'
WHERE status = 'ON_RAID';

COMMIT;
