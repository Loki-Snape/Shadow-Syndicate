const db = require('../config/db');
const { resolveStats, calculateOdds } = require('../game/rules');
const { getMap, neighbors, publicMap } = require('../game/maps');
const { resolveHeistMove, resolveHeistEnd } = require('../game/heist');
const { heistRewards } = require('../game/economy');
const { createCodeBreaker, applyGuess } = require('../game/minigames/codebreaker');
const { createPatrolGrid, applyAction } = require('../game/minigames/patrolgrid');
const {
  gameTypeForRoom,
  rngForResult,
  toPublicChallenge,
} = require('../game/challenges');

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
      game: cleared ? null : gameTypeForRoom(room),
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
        challenge: null,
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

    const challengeResult = await db.query(
      `SELECT id, run_id, agent_id, room_id, type, state, status, created_at, ended_at
       FROM heist_challenges
       WHERE run_id = $1 AND status = 'OPEN'`,
      [run.id]
    );

    const squad = squadResult.rows.map(withResolvedStats);
    const challenge =
      challengeResult.rows.length > 0
        ? toPublicChallenge(challengeResult.rows[0])
        : null;

    return res.json({
      run,
      map: publicMap(map, run.revealed_room_ids),
      squad,
      idleAgents: idleAgentsResult.rows.map(withResolvedStats),
      options: challenge ? [] : computeOptions(map, run, squad),
      challenge,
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
    await client.query("BEGIN; SET LOCAL lock_timeout = '5s'");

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

async function persistMoveOutcome({
  client,
  userId,
  run,
  map,
  squadRows,
  agentId,
  roomId,
  outcome,
}) {
  let endResult = null;
  if (outcome.lockdown) {
    endResult = resolveHeistEnd({
      outcome: 'LOCKDOWN',
      run: { ...run, loot: outcome.loot },
      squad: squadRows,
      actingAgentId: agentId,
    });

    if (endResult.error) {
      return { error: endResult.error };
    }
  }

  let updatedRun;
  if (endResult) {
    const updateRunResult = await client.query(
      `UPDATE heist_runs
       SET alarm = $1,
           current_room_id = $2,
           cleared_room_ids = $3::text[],
           revealed_room_ids = $4::text[],
           loot = $5,
           status = $6,
           ended_at = NOW()
       WHERE id = $7
       RETURNING id, user_id, map_id, status, alarm, current_room_id,
                 cleared_room_ids, revealed_room_ids, loot, started_at, ended_at`,
      [
        outcome.alarm,
        outcome.current_room_id,
        outcome.cleared_room_ids,
        outcome.revealed_room_ids,
        endResult.loot,
        endResult.status,
        run.id,
      ]
    );

    updatedRun = formatRun(updateRunResult.rows[0]);

    if (outcome.injured) {
      await client.query(
        `UPDATE heist_agents
         SET injured = TRUE
         WHERE run_id = $1 AND agent_id = $2`,
        [run.id, agentId]
      );
    }

    await client.query(
      `UPDATE heist_agents
       SET captured = TRUE
       WHERE run_id = $1 AND agent_id = $2`,
      [run.id, endResult.capturedAgentId]
    );

    await client.query(
      `UPDATE agents
       SET status = 'CAPTURED'
       WHERE id = $1 AND user_id = $2`,
      [endResult.capturedAgentId, userId]
    );

    if (endResult.releasedAgentIds.length > 0) {
      await client.query(
        `UPDATE agents
         SET status = 'IDLE'
         WHERE user_id = $1
           AND id = ANY($2::int[])
           AND status = 'ON_HEIST'`,
        [userId, endResult.releasedAgentIds]
      );
    }

    await client.query(
      `INSERT INTO heist_moves (run_id, agent_id, room_id, odds, success, alarm_after)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [run.id, agentId, roomId, outcome.odds, outcome.success, outcome.alarm]
    );
  } else {
    const updateRunResult = await client.query(
      `WITH updated_run AS (
         UPDATE heist_runs
         SET alarm = $1::int,
             current_room_id = $2::text,
             cleared_room_ids = $3::text[],
             revealed_room_ids = $4::text[],
             loot = $5::bigint
         WHERE id = $6::int
         RETURNING id, user_id, map_id, status, alarm, current_room_id,
                   cleared_room_ids, revealed_room_ids, loot, started_at, ended_at
       ),
       updated_agent AS (
         UPDATE heist_agents
         SET injured = TRUE
         WHERE run_id = $6::int
           AND agent_id = $7::int
           AND $8::boolean IS TRUE
       ),
       inserted_move AS (
         INSERT INTO heist_moves (run_id, agent_id, room_id, odds, success, alarm_after)
         VALUES ($6::int, $7::int, $9::text, $10::int, $11::boolean, $1::int)
       )
       SELECT id, user_id, map_id, status, alarm, current_room_id,
              cleared_room_ids, revealed_room_ids, loot, started_at, ended_at
       FROM updated_run`,
      [
        outcome.alarm,
        outcome.current_room_id,
        outcome.cleared_room_ids,
        outcome.revealed_room_ids,
        outcome.loot,
        run.id,
        agentId,
        Boolean(outcome.injured),
        roomId,
        outcome.odds,
        outcome.success,
      ]
    );

    updatedRun = formatRun(updateRunResult.rows[0]);
  }

  const squad = squadRows.map((row) => {
    const updated = { ...row };
    if (outcome.injured && row.id === agentId) {
      updated.injured = true;
    }
    if (endResult) {
      if (endResult.capturedAgentId === row.id) {
        updated.captured = true;
        updated.status = 'CAPTURED';
      } else if (endResult.releasedAgentIds.includes(row.id) && row.status === 'ON_HEIST') {
        updated.status = 'IDLE';
      }
    }
    return withResolvedStats(updated);
  });

  const responseBody = {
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
    options: endResult ? [] : computeOptions(map, updatedRun, squad),
  };

  if (endResult) {
    const capturedAgent = squad.find((a) => a.id === endResult.capturedAgentId);
    responseBody.result = {
      status: endResult.status,
      loot: endResult.loot,
      lootLost: endResult.lootLost,
      reputationGained: 0,
      capturedAgentId: endResult.capturedAgentId,
      capturedAgentName: capturedAgent ? capturedAgent.name : null,
      releasedAgentIds: endResult.releasedAgentIds,
    };
  }

  return { responseBody };
}

async function finishChallengeAndMove({
  client,
  userId,
  run,
  challengeRow,
  nextState,
  finalStatus,
}) {
  const map = getMap(run.map_id);
  if (!map) {
    return { statusCode: 404, error: 'Heist map not found.' };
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

  const agent = squadResult.rows.find((row) => row.id === challengeRow.agent_id);
  if (!agent) {
    return { statusCode: 400, error: 'Challenge agent is not part of this heist.' };
  }

  const updateChallengeResult = await client.query(
    `UPDATE heist_challenges
     SET state = $1::jsonb,
         status = $2,
         ended_at = NOW()
     WHERE id = $3
     RETURNING id, run_id, agent_id, room_id, type, state, status, created_at, ended_at`,
    [JSON.stringify(nextState), finalStatus, challengeRow.id]
  );

  const outcome = resolveHeistMove({
    map,
    run,
    agent,
    roomId: challengeRow.room_id,
    rng: rngForResult(finalStatus === 'WON'),
  });

  if (outcome.error) {
    return { statusCode: 400, error: outcome.error };
  }

  const persisted = await persistMoveOutcome({
    client,
    userId,
    run,
    map,
    squadRows: squadResult.rows,
    agentId: challengeRow.agent_id,
    roomId: challengeRow.room_id,
    outcome,
  });

  if (persisted.error) {
    return { statusCode: 400, error: persisted.error };
  }

  return {
    responseBody: {
      ...persisted.responseBody,
      challenge: toPublicChallenge(updateChallengeResult.rows[0]),
    },
  };
}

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
    await client.query("BEGIN; SET LOCAL lock_timeout = '5s'");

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

    if (run.alarm >= 100) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Heist is in lockdown.' });
    }

    const visibleMap = publicMap(map, run.revealed_room_ids);
    const visibleNeighbors = neighbors(visibleMap, run.current_room_id);
    if (!visibleNeighbors.includes(roomId)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'That room is not reachable from your current position.' });
    }

    const openChallengeResult = await client.query(
      `SELECT id
       FROM heist_challenges
       WHERE run_id = $1 AND status = 'OPEN'`,
      [run.id]
    );

    if (openChallengeResult.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Finish the current challenge first.' });
    }

    const isCleared = run.cleared_room_ids.includes(roomId);
    const targetRoom = map.rooms.find((room) => room.id === roomId);
    const challengeType = !isCleared ? gameTypeForRoom(targetRoom) : null;

    if (challengeType === 'CODE' || challengeType === 'GRID') {
      const { secret, state } =
        challengeType === 'CODE'
          ? createCodeBreaker({
              roomId: targetRoom.id,
              stat: resolveStats(agent).hack,
              difficulty: targetRoom.difficulty,
              alarm: run.alarm,
            })
          : createPatrolGrid({
              roomId: targetRoom.id,
              stat: resolveStats(agent).stealth,
              difficulty: targetRoom.difficulty,
              alarm: run.alarm,
            });

      const insertResult = await client.query(
        `INSERT INTO heist_challenges (run_id, agent_id, room_id, type, secret, state, status)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, 'OPEN')
         RETURNING id, run_id, agent_id, room_id, type, state, status, created_at, ended_at`,
        [
          run.id,
          agentId,
          targetRoom.id,
          challengeType,
          JSON.stringify(secret),
          JSON.stringify(state),
        ]
      );

      await client.query('COMMIT');

      return res.status(201).json({
        run,
        squad: squadResult.rows.map(withResolvedStats),
        map: publicMap(map, run.revealed_room_ids),
        options: [],
        challenge: toPublicChallenge(insertResult.rows[0]),
      });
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

    const persisted = await persistMoveOutcome({
      client,
      userId,
      run,
      map,
      squadRows: squadResult.rows,
      agentId,
      roomId,
      outcome,
    });

    if (persisted.error) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: persisted.error });
    }

    await client.query('COMMIT');

    return res.json(persisted.responseBody);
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

    if (err && err.code === '23505') {
      return res.status(409).json({ error: 'Finish the current challenge first.' });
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

exports.postExtract = async (req, res) => {
  const userId = req.session.userId;
  const startTime = Date.now();
  let client;
  let discardClient = false;

  try {
    client = await db.pool.connect();
    await client.query("BEGIN; SET LOCAL lock_timeout = '5s'");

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
    const openChallengeResult = await client.query(
      `SELECT id
       FROM heist_challenges
       WHERE run_id = $1 AND status = 'OPEN'`,
      [run.id]
    );

    if (openChallengeResult.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Finish the current challenge first.' });
    }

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

    const endResult = resolveHeistEnd({
      outcome: 'EXTRACTED',
      run,
      squad: squadResult.rows,
    });

    if (endResult.error) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: endResult.error });
    }

    const updateRunResult = await client.query(
      `UPDATE heist_runs
       SET status = $1,
           loot = $2,
           ended_at = NOW()
       WHERE id = $3
       RETURNING id, user_id, map_id, status, alarm, current_room_id,
                 cleared_room_ids, revealed_room_ids, loot, started_at, ended_at`,
      [endResult.status, endResult.loot, run.id]
    );

    const updatedRun = formatRun(updateRunResult.rows[0]);

    if (endResult.releasedAgentIds.length > 0) {
      await client.query(
        `UPDATE agents
         SET status = 'IDLE'
         WHERE user_id = $1
           AND id = ANY($2::int[])
           AND status = 'ON_HEIST'`,
        [userId, endResult.releasedAgentIds]
      );
    }

    const rewards = heistRewards(endResult.loot);
    if (rewards.credits > 0) {
      await client.query(
        `UPDATE users
         SET credits = credits + $1,
             reputation = reputation + $2
         WHERE id = $3`,
        [rewards.credits, rewards.reputation, userId]
      );

      await client.query(
        `INSERT INTO transactions (user_id, amount, type, description)
         VALUES ($1, $2, 'HEIST_REWARD', $3)`,
        [userId, rewards.credits, `Heist extraction reward: ${map.name}`]
      );
    }

    await client.query('COMMIT');

    const squad = squadResult.rows.map((row) =>
      withResolvedStats(
        endResult.releasedAgentIds.includes(row.id) && row.status === 'ON_HEIST'
          ? { ...row, status: 'IDLE' }
          : row
      )
    );

    return res.json({
      run: updatedRun,
      squad,
      map: publicMap(map, updatedRun.revealed_room_ids),
      options: [],
      result: {
        status: endResult.status,
        loot: endResult.loot,
        lootLost: endResult.lootLost,
        reputationGained: rewards.reputation,
        capturedAgentId: null,
        capturedAgentName: null,
        releasedAgentIds: endResult.releasedAgentIds,
      },
    });
  } catch (err) {
    discardClient = true;
    if (client) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackErr) {
        console.error('Rollback error during heist extract:', rollbackErr);
      }
    }

    if (err && err.code === '55P03') {
      return res.status(409).json({ error: 'Heist is busy, try again.' });
    }

    console.error('Error extracting from heist:', err);
    return res.status(500).json({ error: 'Failed to extract from heist.' });
  } finally {
    if (client) {
      client.release(discardClient);
      client = null;
    }
    console.log(`[Heist] extract finished in ${Date.now() - startTime}ms`);
  }
};

exports.postChallengeGuess = async (req, res) => {
  const userId = req.session.userId;
  const challengeId = parsePositiveInt(req.body && req.body.challengeId);
  const guess = req.body && req.body.guess;

  if (challengeId === null) {
    return res.status(400).json({ error: 'A valid challenge ID is required.' });
  }

  const startTime = Date.now();
  let client;
  let discardClient = false;

  try {
    // Fast path: check and apply the guess without an explicit transaction
    const fastRead = await db.query(
      `SELECT c.id, c.run_id, c.agent_id, c.room_id, c.type, c.secret, c.state, c.status, c.created_at, c.ended_at
       FROM heist_challenges c
       JOIN heist_runs r ON c.run_id = r.id
       WHERE c.id = $1 AND r.user_id = $2 AND r.status = 'ACTIVE' AND c.status = 'OPEN'`,
      [challengeId, userId]
    );

    if (fastRead.rows.length === 0) {
      return res.status(404).json({ error: 'Open challenge not found.' });
    }

    const fastRow = fastRead.rows[0];
    if (fastRow.type !== 'CODE') {
      return res.status(400).json({ error: 'This challenge does not accept code guesses.' });
    }

    const fastGuess = applyGuess({
      secret: fastRow.secret,
      state: fastRow.state,
      guess,
    });

    if (fastGuess.error) {
      return res.status(400).json({ error: fastGuess.error });
    }

    if (fastGuess.state.status === 'OPEN') {
      const expectedGuesses = Array.isArray(fastRow.state.guesses) ? fastRow.state.guesses.length : 0;
      const updateResult = await db.query(
        `UPDATE heist_challenges
         SET state = $1::jsonb
         WHERE id = $2
           AND status = 'OPEN'
           AND jsonb_array_length(state->'guesses') = $3::int
         RETURNING id, run_id, agent_id, room_id, type, state, status, created_at, ended_at`,
        [JSON.stringify(fastGuess.state), fastRow.id, expectedGuesses]
      );

      if (updateResult.rows.length === 0) {
        return res.status(409).json({ error: 'Heist is busy, try again.' });
      }

      return res.json({
        challenge: toPublicChallenge(updateResult.rows[0]),
      });
    }

    // Move would finish the challenge (WON or LOST): lock and re-apply in a transaction
    client = await db.pool.connect();
    await client.query("BEGIN; SET LOCAL lock_timeout = '5s'");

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

    const challengeResult = await client.query(
      `SELECT id, run_id, agent_id, room_id, type, secret, state, status, created_at, ended_at
       FROM heist_challenges
       WHERE id = $1 AND run_id = $2 AND status = 'OPEN'
       FOR UPDATE`,
      [challengeId, run.id]
    );

    if (challengeResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Open challenge not found.' });
    }

    const challengeRow = challengeResult.rows[0];
    if (challengeRow.type !== 'CODE') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'This challenge does not accept code guesses.' });
    }

    const guessResult = applyGuess({
      secret: challengeRow.secret,
      state: challengeRow.state,
      guess,
    });

    if (guessResult.error) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: guessResult.error });
    }

    if (guessResult.state.status === 'OPEN') {
      const updateResult = await client.query(
        `UPDATE heist_challenges
         SET state = $1::jsonb
         WHERE id = $2
         RETURNING id, run_id, agent_id, room_id, type, state, status, created_at, ended_at`,
        [JSON.stringify(guessResult.state), challengeRow.id]
      );

      await client.query('COMMIT');

      return res.json({
        challenge: toPublicChallenge(updateResult.rows[0]),
      });
    }

    const finished = await finishChallengeAndMove({
      client,
      userId,
      run,
      challengeRow,
      nextState: guessResult.state,
      finalStatus: guessResult.state.status,
    });

    if (finished.error) {
      await client.query('ROLLBACK');
      return res.status(finished.statusCode).json({ error: finished.error });
    }

    await client.query('COMMIT');

    return res.json(finished.responseBody);
  } catch (err) {
    discardClient = true;
    if (client) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackErr) {
        console.error('Rollback error during challenge guess:', rollbackErr);
      }
    }

    if (err && err.code === '55P03') {
      return res.status(409).json({ error: 'Heist is busy, try again.' });
    }

    console.error('Error processing challenge guess:', err);
    return res.status(500).json({ error: 'Failed to process challenge guess.' });
  } finally {
    if (client) {
      client.release(discardClient);
      client = null;
    }
    console.log(`[Heist] challenge guess finished in ${Date.now() - startTime}ms`);
  }
};

exports.postChallengeAction = async (req, res) => {
  const userId = req.session.userId;
  const challengeId = parsePositiveInt(req.body && req.body.challengeId);
  const action = req.body && req.body.action;

  if (challengeId === null) {
    return res.status(400).json({ error: 'A valid challenge ID is required.' });
  }

  const startTime = Date.now();
  let client;
  let discardClient = false;

  try {
    // Fast path: check and apply the action without an explicit transaction
    const fastRead = await db.query(
      `SELECT c.id, c.run_id, c.agent_id, c.room_id, c.type, c.secret, c.state, c.status, c.created_at, c.ended_at
       FROM heist_challenges c
       JOIN heist_runs r ON c.run_id = r.id
       WHERE c.id = $1 AND r.user_id = $2 AND r.status = 'ACTIVE' AND c.status = 'OPEN'`,
      [challengeId, userId]
    );

    if (fastRead.rows.length === 0) {
      return res.status(404).json({ error: 'Open challenge not found.' });
    }

    const fastRow = fastRead.rows[0];
    if (fastRow.type !== 'GRID') {
      return res.status(400).json({ error: 'This challenge does not accept patrol grid actions.' });
    }

    const fastAction = applyAction({
      secret: fastRow.secret,
      state: fastRow.state,
      action,
    });

    if (fastAction.error) {
      return res.status(400).json({ error: fastAction.error });
    }

    if (fastAction.state.status === 'OPEN') {
      const expectedTurn = Number(fastRow.state.turn);
      const updateResult = await db.query(
        `UPDATE heist_challenges
         SET state = $1::jsonb
         WHERE id = $2
           AND status = 'OPEN'
           AND (state->>'turn')::int = $3::int
         RETURNING id, run_id, agent_id, room_id, type, state, status, created_at, ended_at`,
        [JSON.stringify(fastAction.state), fastRow.id, expectedTurn]
      );

      if (updateResult.rows.length === 0) {
        return res.status(409).json({ error: 'Heist is busy, try again.' });
      }

      return res.json({
        challenge: toPublicChallenge(updateResult.rows[0]),
      });
    }

    // Move would finish the challenge (WON or LOST): lock and re-apply in a transaction
    client = await db.pool.connect();
    await client.query("BEGIN; SET LOCAL lock_timeout = '5s'");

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

    const challengeResult = await client.query(
      `SELECT id, run_id, agent_id, room_id, type, secret, state, status, created_at, ended_at
       FROM heist_challenges
       WHERE id = $1 AND run_id = $2 AND status = 'OPEN'
       FOR UPDATE`,
      [challengeId, run.id]
    );

    if (challengeResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Open challenge not found.' });
    }

    const challengeRow = challengeResult.rows[0];
    if (challengeRow.type !== 'GRID') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'This challenge does not accept patrol grid actions.' });
    }

    const actionResult = applyAction({
      secret: challengeRow.secret,
      state: challengeRow.state,
      action,
    });

    if (actionResult.error) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: actionResult.error });
    }

    if (actionResult.state.status === 'OPEN') {
      const updateResult = await client.query(
        `UPDATE heist_challenges
         SET state = $1::jsonb
         WHERE id = $2
         RETURNING id, run_id, agent_id, room_id, type, state, status, created_at, ended_at`,
        [JSON.stringify(actionResult.state), challengeRow.id]
      );

      await client.query('COMMIT');

      return res.json({
        challenge: toPublicChallenge(updateResult.rows[0]),
      });
    }

    const finished = await finishChallengeAndMove({
      client,
      userId,
      run,
      challengeRow,
      nextState: actionResult.state,
      finalStatus: actionResult.state.status,
    });

    if (finished.error) {
      await client.query('ROLLBACK');
      return res.status(finished.statusCode).json({ error: finished.error });
    }

    await client.query('COMMIT');

    return res.json(finished.responseBody);
  } catch (err) {
    discardClient = true;
    if (client) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackErr) {
        console.error('Rollback error during challenge action:', rollbackErr);
      }
    }

    if (err && err.code === '55P03') {
      return res.status(409).json({ error: 'Heist is busy, try again.' });
    }

    console.error('Error processing challenge action:', err);
    return res.status(500).json({ error: 'Failed to process challenge action.' });
  } finally {
    if (client) {
      client.release(discardClient);
      client = null;
    }
    console.log(`[Heist] challenge action finished in ${Date.now() - startTime}ms`);
  }
};

exports.postChallengeAbandon = async (req, res) => {
  const userId = req.session.userId;
  const challengeId = parsePositiveInt(req.body && req.body.challengeId);

  if (challengeId === null) {
    return res.status(400).json({ error: 'A valid challenge ID is required.' });
  }

  const startTime = Date.now();
  let client;
  let discardClient = false;

  try {
    client = await db.pool.connect();
    await client.query("BEGIN; SET LOCAL lock_timeout = '5s'");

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

    const challengeResult = await client.query(
      `SELECT id, run_id, agent_id, room_id, type, state, status, created_at, ended_at
       FROM heist_challenges
       WHERE id = $1 AND run_id = $2 AND status = 'OPEN'
       FOR UPDATE`,
      [challengeId, run.id]
    );

    if (challengeResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Open challenge not found.' });
    }

    const challengeRow = challengeResult.rows[0];
    const abandonedState = {
      ...challengeRow.state,
      status: 'LOST',
    };

    const finished = await finishChallengeAndMove({
      client,
      userId,
      run,
      challengeRow,
      nextState: abandonedState,
      finalStatus: 'LOST',
    });

    if (finished.error) {
      await client.query('ROLLBACK');
      return res.status(finished.statusCode).json({ error: finished.error });
    }

    await client.query('COMMIT');

    return res.json(finished.responseBody);
  } catch (err) {
    discardClient = true;
    if (client) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackErr) {
        console.error('Rollback error during challenge abandon:', rollbackErr);
      }
    }

    if (err && err.code === '55P03') {
      return res.status(409).json({ error: 'Heist is busy, try again.' });
    }

    console.error('Error abandoning challenge:', err);
    return res.status(500).json({ error: 'Failed to abandon challenge.' });
  } finally {
    if (client) {
      client.release(discardClient);
      client = null;
    }
    console.log(`[Heist] challenge abandon finished in ${Date.now() - startTime}ms`);
  }
};
