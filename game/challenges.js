const {
  ROOM_SETTINGS: CODE_ROOMS,
  publicView: codePublicView,
} = require('./minigames/codebreaker');
const {
  ROOM_SETTINGS: GRID_ROOMS,
  publicView: gridPublicView,
} = require('./minigames/patrolgrid');

function gameTypeForRoom(room) {
  if (!room || typeof room.id !== 'string') {
    return null;
  }
  if (room.type === 'hack' && Object.prototype.hasOwnProperty.call(CODE_ROOMS, room.id)) {
    return 'CODE';
  }
  if (room.type === 'stealth' && Object.prototype.hasOwnProperty.call(GRID_ROOMS, room.id)) {
    return 'GRID';
  }
  return null;
}

function rngForResult(won) {
  return () => (won ? 0 : 1);
}

function toPublicChallenge(row) {
  let view;
  if (row.type === 'CODE') {
    view = codePublicView(row.state);
  } else if (row.type === 'GRID') {
    view = gridPublicView(row.state);
  } else {
    throw new Error(`Unknown challenge type: ${row.type}`);
  }

  return {
    id: row.id,
    type: row.type,
    agentId: row.agent_id,
    ...view,
    roomId: row.room_id,
  };
}

module.exports = {
  gameTypeForRoom,
  rngForResult,
  toPublicChallenge,
};
