const db = require('../config/db');

const CORP_TARGETS = {
  'OmniData': {
    title: 'OmniData Vault Breach',
    difficulty: 'EASY',
    duration_seconds: 60,
    credit_reward: 350,
    exp_reward: 50,
    energy_cost: 5,
    description: 'Low security corporate data node storing unencrypted financial ledgers.'
  },
  'Aegis Corp': {
    title: 'Aegis Corp Infiltration',
    difficulty: 'MEDIUM',
    duration_seconds: 120,
    credit_reward: 800,
    exp_reward: 100,
    energy_cost: 10,
    description: 'Medium security research outpost containing classified cyberware schematics.'
  },
  'Quantum Dynamics': {
    title: 'Quantum Dynamics Core Extraction',
    difficulty: 'HARD',
    duration_seconds: 300,
    credit_reward: 2500,
    exp_reward: 300,
    energy_cost: 20,
    description: 'High security quantum mainframe guarded by automated ICE and defense drones.'
  }
};

exports.getRaids = async (req, res) => {
  try {
    const userId = req.session.userId;

    const userResult = await db.query(
      'SELECT id, username, credits, reputation FROM users WHERE id = $1',
      [userId]
    );
    const user = userResult.rows[0];

    const idleAgentsResult = await db.query(
      "SELECT id, name, class, hack_stat AS hacking_power FROM agents WHERE user_id = $1 AND status = 'IDLE' ORDER BY name ASC",
      [userId]
    );

    const activeRaidsResult = await db.query(
      `SELECT 
        rl.id AS log_id,
        rl.started_at,
        rl.status,
        r.title AS raid_title,
        r.difficulty,
        r.duration_seconds,
        r.credit_reward,
        a.name AS agent_name,
        a.class AS agent_class,
        (rl.started_at + (r.duration_seconds || ' seconds')::interval) AS ends_at
      FROM raid_logs rl
      JOIN raids r ON rl.raid_id = r.id
      JOIN agents a ON rl.agent_id = a.id
      WHERE rl.user_id = $1 AND rl.status = 'IN_PROGRESS'
      ORDER BY rl.started_at DESC`,
      [userId]
    );

    const completedRaidsResult = await db.query(
      `SELECT 
        rl.id AS log_id,
        rl.started_at,
        rl.completed_at,
        rl.status,
        r.title AS raid_title,
        r.difficulty,
        r.credit_reward,
        a.name AS agent_name
      FROM raid_logs rl
      JOIN raids r ON rl.raid_id = r.id
      JOIN agents a ON rl.agent_id = a.id
      WHERE rl.user_id = $1 AND rl.status IN ('SUCCESS', 'FAILED')
      ORDER BY rl.completed_at DESC NULLS LAST
      LIMIT 20`,
      [userId]
    );

    res.render('raids', {
      user,
      corpTargets: CORP_TARGETS,
      idleAgents: idleAgentsResult.rows,
      activeRaids: activeRaidsResult.rows,
      completedRaids: completedRaidsResult.rows,
      error: req.query.error || null,
      success: req.query.success || null,
    });
  } catch (err) {
    console.error('Error fetching raids page:', err);
    res.status(500).send('Server Error loading raids');
  }
};

exports.postLaunchRaid = async (req, res) => {
  const userId = req.session.userId;
  const { agentId, corpTarget } = req.body;

  if (!agentId || !corpTarget) {
    return res.redirect('/raids?error=Must+select+an+agent+and+target+corp');
  }

  const corp = CORP_TARGETS[corpTarget];
  if (!corp) {
    return res.redirect('/raids?error=Invalid+target+corporation');
  }

  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');

    // 1. Verify and update agent status atomically
    const agentUpdate = await client.query(
      "UPDATE agents SET status = 'ON_RAID' WHERE id = $1 AND user_id = $2 AND status = 'IDLE' RETURNING id, name",
      [agentId, userId]
    );

    if (agentUpdate.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.redirect('/raids?error=Selected+agent+is+unavailable+or+already+on+a+raid');
    }

    const agent = agentUpdate.rows[0];

    // 2. Insert into raids table
    const raidInsert = await client.query(
      `INSERT INTO raids (title, description, difficulty, energy_cost, credit_reward, exp_reward, duration_seconds)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [corp.title, corp.description, corp.difficulty, corp.energy_cost, corp.credit_reward, corp.exp_reward, corp.duration_seconds]
    );

    const raidId = raidInsert.rows[0].id;

    // 3. Insert into raid_logs table
    await client.query(
      `INSERT INTO raid_logs (user_id, agent_id, raid_id, status, started_at)
       VALUES ($1, $2, $3, 'IN_PROGRESS', NOW())`,
      [userId, agentId, raidId]
    );

    await client.query('COMMIT');
    res.redirect(`/raids?success=Raid+launched+with+agent+${encodeURIComponent(agent.name)}+against+${encodeURIComponent(corpTarget)}!`);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error launching raid:', err);
    res.redirect('/raids?error=Failed+to+launch+raid.+Transaction+rolled+back.');
  } finally {
    client.release();
  }
};
