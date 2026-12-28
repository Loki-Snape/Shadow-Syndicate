const test = require('node:test');
const assert = require('node:assert/strict');
const { getMap, neighbors, publicMap } = require('../game/maps');

function reachableFrom(map, startId, allowedIds) {
  const visited = new Set([startId]);
  const queue = [startId];

  while (queue.length > 0) {
    const current = queue.shift();
    for (const next of neighbors(map, current)) {
      if (allowedIds && !allowedIds.has(next)) continue;
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }

  return visited;
}

test('room ids are unique, edges reference existing rooms, and no duplicate edges exist', () => {
  const map = getMap('omnidata');
  assert.ok(map);

  const ids = map.rooms.map((r) => r.id);
  const idSet = new Set(ids);
  assert.equal(idSet.size, ids.length);

  const seenEdges = new Set();
  for (const [a, b] of map.edges) {
    assert.ok(idSet.has(a), `Missing room for edge start: ${a}`);
    assert.ok(idSet.has(b), `Missing room for edge end: ${b}`);
    assert.notEqual(a, b, `Self-loop on room: ${a}`);

    const key = [a, b].sort().join('--');
    assert.equal(seenEdges.has(key), false, `Duplicate edge: ${key}`);
    seenEdges.add(key);
  }
});

test('every non-entry room type is hack, stealth, or combat', () => {
  const map = getMap('omnidata');
  const validTypes = new Set(['hack', 'stealth', 'combat']);

  for (const room of map.rooms) {
    if (room.id === map.startRoomId) {
      assert.equal(room.type, 'entry');
    } else {
      assert.ok(validTypes.has(room.type), `Invalid type ${room.type} on room ${room.id}`);
    }
  }
});

test('every room is reachable from startRoomId', () => {
  const map = getMap('omnidata');
  const visited = reachableFrom(map, map.startRoomId);
  assert.equal(visited.size, map.rooms.length);
  for (const room of map.rooms) {
    assert.ok(visited.has(room.id), `Room not reachable: ${room.id}`);
  }
});

test('vault is reachable without passing through any hidden room', () => {
  const map = getMap('omnidata');
  const visibleIds = new Set(map.rooms.filter((r) => !r.hidden).map((r) => r.id));
  const visited = reachableFrom(map, map.startRoomId, visibleIds);
  assert.ok(visited.has('vault'));
});

test('getMap returns null for unknown ids and prototype keys', () => {
  assert.equal(getMap('nope'), null);
  assert.equal(getMap('__proto__'), null);
});

test('neighbors works in both edge directions', () => {
  const map = getMap('omnidata');
  assert.deepEqual(neighbors(map, 'lobby').sort(), ['cameras', 'guardpost']);
  assert.deepEqual(neighbors(map, 'vault').sort(), ['security', 'servers']);
  assert.deepEqual(neighbors(map, 'blackbox'), ['servers']);
});

test('publicMap hides unrevealed hidden rooms, removes touching edges, and deletes hidden property', () => {
  const map = getMap('omnidata');
  const pub = publicMap(map);
  const serialized = JSON.stringify(pub);

  assert.equal(serialized.includes('blackbox'), false);
  assert.equal(serialized.includes('Black Box'), false);
  for (const room of pub.rooms) {
    assert.equal('hidden' in room, false);
  }
  assert.equal(
    pub.edges.some(([a, b]) => a === 'blackbox' || b === 'blackbox'),
    false
  );
});

test('publicMap includes revealed hidden rooms and their edges', () => {
  const map = getMap('omnidata');
  const pub = publicMap(map, ['blackbox']);
  const room = pub.rooms.find((r) => r.id === 'blackbox');

  assert.ok(room);
  assert.equal(room.name, 'Black Box');
  assert.equal('hidden' in room, false);
  assert.equal(
    pub.edges.some(([a, b]) => a === 'servers' && b === 'blackbox'),
    true
  );
});

test('publicMap returns a deep copy and does not mutate the original map', () => {
  const map = getMap('omnidata');
  const snapshot = JSON.stringify(map);

  const pub = publicMap(map, ['blackbox']);
  pub.viewBox.width = 1;
  pub.rooms[0].name = 'Mutated';
  pub.edges[0][0] = 'mutated';
  pub.rooms.push({ id: 'extra' });
  pub.edges.push(['extra', 'lobby']);

  assert.equal(JSON.stringify(map), snapshot);
});
