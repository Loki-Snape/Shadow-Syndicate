const omnidata = require('./omnidata');

const MAPS = {
  omnidata,
};

function getMap(id) {
  if (typeof id !== 'string' || !Object.prototype.hasOwnProperty.call(MAPS, id)) {
    return null;
  }
  return MAPS[id];
}

function neighbors(map, roomId) {
  const result = [];
  for (const [a, b] of map.edges) {
    if (a === roomId) {
      result.push(b);
    } else if (b === roomId) {
      result.push(a);
    }
  }
  return result;
}

function publicMap(map, revealedIds = []) {
  const revealed = new Set(revealedIds);
  const rooms = map.rooms
    .filter((room) => !room.hidden || revealed.has(room.id))
    .map((room) => {
      const { hidden, ...rest } = room;
      return rest;
    });

  const visibleIds = new Set(rooms.map((room) => room.id));
  const edges = map.edges
    .filter(([a, b]) => visibleIds.has(a) && visibleIds.has(b))
    .map(([a, b]) => [a, b]);

  return {
    id: map.id,
    name: map.name,
    viewBox: { ...map.viewBox },
    startRoomId: map.startRoomId,
    rooms,
    edges,
  };
}

module.exports = {
  getMap,
  neighbors,
  publicMap,
};
