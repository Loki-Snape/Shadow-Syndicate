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

module.exports = {
  resolveHeistMove,
};
