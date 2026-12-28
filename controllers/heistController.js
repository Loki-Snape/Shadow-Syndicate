const db = require('../config/db');
const { resolveStats, calculateOdds } = require('../game/rules');
const { getMap, neighbors, publicMap } = require('../game/maps');
const { resolveHeistMove } = require('../game/heist');

function parsePositiveInt(value) {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  if (typeof value === 'string' && /^[1-9]\d*$/.test(value)) {
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}

function formatRun(run) {
  return {
    ...run,
    loot: Number(run.loot),
  };
}

function withResolvedStats(agent) {
  return {
    ...agent,
    stats: resolveStats(agent),
  };
}

exports.getHeistPage = (req, res) => {
  return res.render('heist');
};

function computeOptions(map, run, squad) {
  const visibleMap = publicMap(map, run.revealed_room_ids);
  const clearedSet = new Set(run.cleared_room_ids);
  const activeAgents = squad.filter((agent) => !agent.captured);
  const adjacentIds = neighbors(visibleMap, run.current_room_id);

  return adjacentIds.map((roomId) => {
    const cleared = clearedSet.has(roomId);
    const room = visibleMap.rooms.find((r) => r.id === roomId);
    const odds = {};

    for (const agent of activeAgents) {
      if (cleared) {
        odds[agent.id] = 100;
      } else {
        const stat = resolveStats(agent)[room.type];
        odds[agent.id] = calculateOdds(stat, room.difficulty, run.alarm);
      }
    }

    return {
      roomId,
      cleared,
      odds,
    };
  });
}

exports.getState = async (req, res) => {
  const startTime = Date.now();
  try {
    const userId = req.session.userId;

    const runResult = await db.query(
      `SELECT id, user_id, map_id, status, alarm, current_room_id,
              cleared_room_ids, revealed_room_ids, loot, started_at, ended_at
       FROM heist_runs
       WHERE user_id = $1 AND status = 'ACTIVE'`,
      [userId]
    );

    const idleAgentsResult = await db.query(
      `SELECT id, name, class, hack_stat, stealth_stat, combat_stat,
              level, health, max_health, status
       FROM agents
       WHERE user_id = $1 AND status = 'IDLE'
       ORDER BY created_at DESC`,
      [userId]
    );

    if (runResult.rows.length === 0) {
      const defaultMap = getMap('omnidata');
      return res.json({
        run: null,
        map: publicMap(defaultMap),
        squad: [],
        idleAgents: idleAgentsResult.rows.map(withResolvedStats),
        options: [],
      });
    }

    const run = formatRun(runResult.rows[0]);
    const map = getMap(run.map_id);
    if (!map) {
      return res.status(404).json({ error: 'Heist map not found.' });
    }

    const squadResult = await db.query(
      `SELECT a.id, a.name, a.class, a.hack_stat, a.stealth_stat, a.combat_stat,
              a.level, a.health, a.max_health, a.status,
              ha.injured, ha.captured
       FROM heist_agents ha
       JOIN agents a ON ha.agent_id = a.id
       WHERE ha.run_id = $1
       ORDER BY a.id ASC`,
      [run.id]
    );

    const squad = squadResult.rows.map(withResolvedStats);

    return res.json({
      run,
      map: publicMap(map, run.revealed_room_ids),
      squad,
      idleAgents: idleAgentsResult.rows.map(withResolvedStats),
      options: computeOptions(map, run, squad),
    });
  } catch (err) {
    console.error('Error loading heist state:', err);
    return res.status(500).json({ error: 'Failed to load heist state.' });
  } finally {
    console.log(`[Heist] state finished in ${Date.now() - startTime}ms`);
  }
};

exports.postStart = async (req, res) => {
  const userId = req.session.userId;
  const rawAgentIds = req.body && req.body.agentIds;

  if (!Array.isArray(rawAgentIds) || rawAgentIds.length < 1 || rawAgentIds.length > 3) {
    return res.status(400).json({ error: 'Select between 1 and 3 agents.' });
  }

  const agentIds = [];
  for (const rawId of rawAgentIds) {
    const parsed = parsePositiveInt(rawId);
    if (parsed === null) {
      return res.status(400).json({ error: 'All agent IDs must be positive integers.' });
    }
    agentIds.push(parsed);
  }

  if (new Set(agentIds).size !== agentIds.length) {
    return res.status(400).json({ error: 'Agent IDs must be unique.' });
  }

  const map = getMap('omnidata');
  if (!map) {
    return res.status(404).json({ error: 'Heist map not found.' });
  }

  const startTime = Date.now();
  let client;
  let discardClient = false;
  try {
    client = await db.pool.connect();
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '5s'");

    const agentUpdate = await client.query(
      `UPDATE agents
       SET status = 'ON_HEIST'
       WHERE user_id = $1 AND id = ANY($2::int[]) AND status = 'IDLE'
       RETURNING id, name, class, hack_stat, stealth_stat, combat_stat,
                 level, health, max_health, status`,
      [userId, agentIds]
    );

    if (agentUpdate.rows.length !== agentIds.length) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'One or more selected agents are unavailable.' });
    }

    const runInsert = await client.query(
      `INSERT INTO heist_runs (
         user_id, map_id, status, alarm, current_room_id,
         cleared_room_ids, revealed_room_ids, loot
       )
       VALUES ($1, $2, 'ACTIVE', 0, $3, $4::text[], '{}', 0)
       RETURNING id, user_id, map_id, status, alarm, current_room_id,
                 cleared_room_ids, revealed_room_ids, loot, started_at, ended_at`,
      [userId, map.id, map.startRoomId, [map.startRoomId]]
    );

    const run = formatRun(runInsert.rows[0]);

    await client.query(
      `INSERT INTO heist_agents (run_id, agent_id)
       SELECT $1, unnest($2::int[])`,
      [run.id, agentIds]
    );

    await client.query('COMMIT');

    const squad = agentUpdate.rows.map((agent) =>
      withResolvedStats({
        ...agent,
        injured: false,
        captured: false,
      })
    );

    return res.status(201).json({
      run,
      map: publicMap(map, run.revealed_room_ids),
      squad,
      options: computeOptions(map, run, squad),
    });
  } catch (err) {
    discardClient = true;
    if (client) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackErr) {
        console.error('Rollback error starting heist:', rollbackErr);
      }
    }

    if (err && err.code === '55P03') {
      return res.status(409).json({ error: 'Heist is busy, try again.' });
    }

    if (err && err.code === '23505') {
      return res.status(409).json({ error: 'You already have an active heist.' });
    }

    console.error('Error starting heist:', err);
    return res.status(500).json({ error: 'Failed to start heist.' });
  } finally {
    if (client) {
      client.release(discardClient);
      client = null;
    }
    console.log(`[Heist] start finished in ${Date.now() - startTime}ms`);
  }
};

exports.postMove = async (req, res) => {
  const userId = req.session.userId;
  const agentId = parsePositiveInt(req.body && req.body.agentId);
  const roomId = req.body && req.body.roomId;

  if (agentId === null) {
    return res.status(400).json({ error: 'A valid agent ID is required.' });
  }

  if (typeof roomId !== 'string' || roomId.trim().length === 0) {
    return res.status(400).json({ error: 'A valid room ID is required.' });
  }

  const startTime = Date.now();
  let client;
  let discardClient = false;
  try {
    client = await db.pool.connect();
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '5s'");

    const runResult = await client.query(
      `SELECT id, user_id, map_id, status, alarm, current_room_id,
              cleared_room_ids, revealed_room_ids, loot, started_at, ended_at
       FROM heist_runs
       WHERE user_id = $1 AND status = 'ACTIVE'
       FOR UPDATE`,
      [userId]
    );

    if (runResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'No active heist found.' });
    }

    const run = formatRun(runResult.rows[0]);
    const map = getMap(run.map_id);
    if (!map) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Heist map not found.' });
    }

    const squadResult = await client.query(
      `SELECT a.id, a.name, a.class, a.hack_stat, a.stealth_stat, a.combat_stat,
              a.level, a.health, a.max_health, a.status,
              ha.injured, ha.captured
       FROM heist_agents ha
       JOIN agents a ON ha.agent_id = a.id
       WHERE ha.run_id = $1
       ORDER BY a.id ASC`,
      [run.id]
    );

    const agent = squadResult.rows.find((row) => row.id === agentId);
    if (!agent) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Selected agent is not part of this heist.' });
    }

    if (agent.captured) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Selected agent has been captured.' });
    }

    const outcome = resolveHeistMove({
      map,
      run,
      agent,
      roomId,
      rng: Math.random,
    });

    if (outcome.error) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: outcome.error });
    }

    const updateRunResult = await client.query(
      `UPDATE heist_runs
       SET alarm = $1,
           current_room_id = $2,
           cleared_room_ids = $3::text[],
           revealed_room_ids = $4::text[],
           loot = $5
       WHERE id = $6
       RETURNING id, user_id, map_id, status, alarm, current_room_id,
                 cleared_room_ids, revealed_room_ids, loot, started_at, ended_at`,
      [
        outcome.alarm,
        outcome.current_room_id,
        outcome.cleared_room_ids,
        outcome.revealed_room_ids,
        outcome.loot,
        run.id,
      ]
    );

    const updatedRun = formatRun(updateRunResult.rows[0]);

    await client.query(
      `INSERT INTO heist_moves (run_id, agent_id, room_id, odds, success, alarm_after)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [run.id, agentId, roomId, outcome.odds, outcome.success, outcome.alarm]
    );

    await client.query('COMMIT');

    const squad = squadResult.rows.map(withResolvedStats);

    return res.json({
      run: updatedRun,
      squad,
      move: {
        roomId,
        agentId,
        odds: outcome.odds,
        success: outcome.success,
        alarm: outcome.alarm,
        stage: outcome.stage,
        injured: outcome.injured,
        lockdown: outcome.lockdown,
      },
      map: publicMap(map, updatedRun.revealed_room_ids),
      options: computeOptions(map, updatedRun, squad),
    });
  } catch (err) {
    discardClient = true;
    if (client) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackErr) {
        console.error('Rollback error during heist move:', rollbackErr);
      }
    }

    if (err && err.code === '55P03') {
      return res.status(409).json({ error: 'Heist is busy, try again.' });
    }

    console.error('Error processing heist move:', err);
    return res.status(500).json({ error: 'Failed to process heist move.' });
  } finally {
    if (client) {
      client.release(discardClient);
      client = null;
    }
    console.log(`[Heist] move finished in ${Date.now() - startTime}ms`);
  }
};
