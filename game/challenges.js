const { ROOM_SETTINGS, publicView } = require('./minigames/codebreaker');

function gameTypeForRoom(room) {
  if (
    room &&
    room.type === 'hack' &&
    typeof room.id === 'string' &&
    Object.prototype.hasOwnProperty.call(ROOM_SETTINGS, room.id)
  ) {
    return 'CODE';
  }
  return null;
}

function rngForResult(won) {
  return () => (won ? 0 : 1);
}

function toPublicChallenge(row) {
  return {
    id: row.id,
    type: row.type,
    agentId: row.agent_id,
    ...publicView(row.state),
    roomId: row.room_id,
  };
}

module.exports = {
  gameTypeForRoom,
  rngForResult,
  toPublicChallenge,
};
