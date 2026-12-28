const { resolveStats, alarmStage, resolveMove } = require('./rules');
const { neighbors, publicMap } = require('./maps');

function resolveHeistMove({ map, run, agent, roomId, rng }) {
  if (run.alarm >= 100) {
    return { error: 'Heist is in lockdown.' };
  }

  const visibleMap = publicMap(map, run.revealed_room_ids);
  const visibleNeighbors = neighbors(visibleMap, run.current_room_id);

  if (typeof roomId !== 'string' || !visibleNeighbors.includes(roomId)) {
    return { error: 'That room is not reachable from your current position.' };
  }

  const targetRoom = map.rooms.find((room) => room.id === roomId);
  const clearedIds = [...run.cleared_room_ids];
  const revealedIds = [...run.revealed_room_ids];
  const currentLoot = Number(run.loot);

  if (clearedIds.includes(roomId)) {
    const newAlarm = Math.min(100, run.alarm + 5);
    return {
      alarm: newAlarm,
      stage: alarmStage(newAlarm),
      current_room_id: roomId,
      cleared_room_ids: clearedIds,
      revealed_room_ids: revealedIds,
      loot: currentLoot,
      odds: 100,
      success: true,
      injured: false,
      lockdown: newAlarm >= 100,
    };
  }

  const stats = resolveStats(agent);
  const stat = stats[targetRoom.type];
  const move = resolveMove({
    stat,
    difficulty: targetRoom.difficulty,
    alarm: run.alarm,
    rng,
  });

  if (move.success) {
    clearedIds.push(roomId);
    for (const adjId of neighbors(map, roomId)) {
      const adjRoom = map.rooms.find((room) => room.id === adjId);
      if (adjRoom && adjRoom.hidden && !revealedIds.includes(adjId)) {
        revealedIds.push(adjId);
      }
    }

    return {
      alarm: move.alarm,
      stage: move.stage,
      current_room_id: roomId,
      cleared_room_ids: clearedIds,
      revealed_room_ids: revealedIds,
      loot: currentLoot + Number(targetRoom.loot),
      odds: move.odds,
      success: true,
      injured: move.injured,
      lockdown: move.lockdown,
    };
  }

  return {
    alarm: move.alarm,
    stage: move.stage,
    current_room_id: run.current_room_id,
    cleared_room_ids: clearedIds,
    revealed_room_ids: revealedIds,
    loot: currentLoot,
    odds: move.odds,
    success: false,
    injured: move.injured,
    lockdown: move.lockdown,
  };
}

function resolveHeistEnd({ outcome, run, squad, actingAgentId }) {
  if (!run || !Array.isArray(squad)) {
    return { error: 'Invalid heist state.' };
  }

  const currentLoot = Number(run.loot);
  if (!Number.isFinite(currentLoot) || currentLoot < 0) {
    return { error: 'Invalid heist loot.' };
  }

  if (outcome === 'EXTRACTED') {
    if (!Array.isArray(run.cleared_room_ids) || !run.cleared_room_ids.includes(run.current_room_id)) {
      return { error: 'You can only extract from a cleared room.' };
    }

    return {
      status: 'EXTRACTED',
      loot: currentLoot,
      lootLost: 0,
      capturedAgentId: null,
      releasedAgentIds: squad
        .filter((agent) => !agent.captured)
        .map((agent) => agent.id),
    };
  }

  if (outcome === 'LOCKDOWN') {
    const actingAgent = squad.find((agent) => agent.id === actingAgentId);
    if (!actingAgent) {
      return { error: 'Acting agent is not part of this heist.' };
    }

    return {
      status: 'LOCKDOWN',
      loot: 0,
      lootLost: currentLoot,
      capturedAgentId: actingAgent.id,
      releasedAgentIds: squad
        .filter((agent) => agent.id !== actingAgent.id && !agent.captured)
        .map((agent) => agent.id),
    };
  }

  return { error: 'Invalid heist outcome.' };
}

module.exports = {
  resolveHeistMove,
  resolveHeistEnd,
};
