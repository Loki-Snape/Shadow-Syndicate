const cron = require('node-cron');
const db = require('../config/db');

function startRaidWorker() {
  console.log('[Raid Worker] Background worker initialized. Checking for expired operations every 10 seconds...');

  cron.schedule('*/10 * * * * *', async () => {
    let client;
    try {
      client = await db.pool.connect();
      await client.query('BEGIN');

      const expiredRaidsResult = await client.query(`
        SELECT 
          rl.id AS log_id,
          rl.user_id,
          rl.agent_id,
          r.title AS raid_title,
          r.credit_reward
        FROM raid_logs rl
        JOIN raids r ON rl.raid_id = r.id
        WHERE rl.status = 'IN_PROGRESS'
          AND (rl.started_at + (r.duration_seconds || ' seconds')::interval) <= NOW()
        FOR UPDATE OF rl SKIP LOCKED
      `);

      if (expiredRaidsResult.rows.length > 0) {
        console.log(`[Raid Worker] Processing ${expiredRaidsResult.rows.length} completed operation(s)...`);

        for (const raidLog of expiredRaidsResult.rows) {
          const isSuccess = Math.random() < 0.85; // 85% success rate

          if (isSuccess) {
            const reward = Number(raidLog.credit_reward) || 0;

            await client.query(
              "UPDATE raid_logs SET status = 'SUCCESS', completed_at = NOW() WHERE id = $1",
              [raidLog.log_id]
            );

            await client.query(
              "UPDATE users SET credits = credits + $1, reputation = reputation + 10 WHERE id = $2",
              [reward, raidLog.user_id]
            );

            await client.query(
              "INSERT INTO transactions (user_id, amount, type, description) VALUES ($1, $2, 'RAID_REWARD', $3)",
              [raidLog.user_id, reward, `Reward for operation: ${raidLog.raid_title}`]
            );
          } else {
            await client.query(
              "UPDATE raid_logs SET status = 'FAILED', completed_at = NOW() WHERE id = $1",
              [raidLog.log_id]
            );
          }

          // Return agent to IDLE status
          await client.query(
            "UPDATE agents SET status = 'IDLE' WHERE id = $1",
            [raidLog.agent_id]
          );
        }
      }

      await client.query('COMMIT');
    } catch (err) {
      if (client) {
        try {
          await client.query('ROLLBACK');
        } catch (rollbackErr) {
          console.error('[Raid Worker] Rollback error:', rollbackErr);
        }
      }
      console.error('[Raid Worker] Error resolving expired raids:', err);
    } finally {
      if (client) {
        client.release();
      }
    }
  });
}

module.exports = startRaidWorker;
