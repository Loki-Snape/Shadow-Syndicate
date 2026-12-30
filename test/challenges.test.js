const test = require('node:test');
const assert = require('node:assert/strict');
const { getMap } = require('../game/maps');
const { resolveHeistMove } = require('../game/heist');
const { createCodeBreaker } = require('../game/minigames/codebreaker');
const { createPatrolGrid } = require('../game/minigames/patrolgrid');
const {
  gameTypeForRoom,
  rngForResult,
  toPublicChallenge,
} = require('../game/challenges');

const netrunner = {
  id: 1,
  class: 'Netrunner',
  hack_stat: 18,
  stealth_stat: 12,
  combat_stat: 6,
};

test('gameTypeForRoom returns CODE only for hack rooms in ROOM_SETTINGS', () => {
  const map = getMap('omnidata');
  const byId = new Map(map.rooms.map((room) => [room.id, room]));

  assert.equal(gameTypeForRoom(byId.get('relay')), 'CODE');
  assert.equal(gameTypeForRoom(byId.get('servers')), 'CODE');
  assert.equal(gameTypeForRoom(byId.get('vault')), 'CODE');

  assert.equal(gameTypeForRoom(byId.get('lobby')), null);
  assert.equal(gameTypeForRoom(byId.get('cameras')), 'GRID');
  assert.equal(gameTypeForRoom(byId.get('guardpost')), null);
  assert.equal(gameTypeForRoom(byId.get('blackbox')), 'GRID');

  assert.equal(gameTypeForRoom({ id: 'custom_hack', type: 'hack' }), null);
  assert.equal(gameTypeForRoom({ id: '__proto__', type: 'hack' }), null);
  assert.equal(gameTypeForRoom({ id: 'constructor', type: 'hack' }), null);
  assert.equal(gameTypeForRoom(null), null);
  assert.equal(gameTypeForRoom(undefined), null);
});

test('rngForResult makes resolveHeistMove succeed when true and fail when false', () => {
  assert.equal(rngForResult(true)(), 0);
  assert.equal(rngForResult(false)(), 1);

  const map = getMap('omnidata');
  const run = {
    alarm: 0,
    current_room_id: 'cameras',
    cleared_room_ids: ['lobby', 'cameras'],
    revealed_room_ids: [],
    loot: 100,
  };

  const won = resolveHeistMove({
    map,
    run,
    agent: netrunner,
    roomId: 'relay',
    rng: rngForResult(true),
  });
  assert.equal(won.success, true);
  assert.equal(won.current_room_id, 'relay');
  assert.equal(won.alarm, 5);
  assert.equal(won.loot, 250);
  assert.deepEqual(won.cleared_room_ids, ['lobby', 'cameras', 'relay']);

  const lost = resolveHeistMove({
    map,
    run,
    agent: netrunner,
    roomId: 'relay',
    rng: rngForResult(false),
  });
  assert.equal(lost.success, false);
  assert.equal(lost.current_room_id, 'cameras');
  assert.equal(lost.alarm, 25);
  assert.equal(lost.loot, 100);
  assert.deepEqual(lost.cleared_room_ids, ['lobby', 'cameras']);
});

test('toPublicChallenge returns public fields and never leaks secret', () => {
  const { secret, state } = createCodeBreaker({
    roomId: 'relay',
    stat: 18,
    difficulty: 11,
    alarm: 0,
    randomInt: (min) => min,
  });

  const row = {
    id: 42,
    run_id: 7,
    agent_id: 3,
    room_id: 'relay',
    type: 'CODE',
    secret,
    state: { ...state, secret, leaked: 'nope' },
    status: 'OPEN',
  };

  const pub = toPublicChallenge(row);

  assert.equal(pub.id, 42);
  assert.equal(pub.type, 'CODE');
  assert.equal(pub.roomId, 'relay');
  assert.equal(pub.agentId, 3);
  assert.equal(pub.length, 4);
  assert.equal(pub.maxAttempts, 9);
  assert.equal(pub.attemptsLeft, 9);
  assert.equal(pub.status, 'OPEN');
  assert.equal('secret' in pub, false);
  assert.equal('leaked' in pub, false);
  assert.equal('run_id' in pub, false);
  assert.deepEqual(Object.keys(pub).sort(), [
    'agentId',
    'attemptsLeft',
    'guesses',
    'id',
    'length',
    'maxAttempts',
    'revealed',
    'roomId',
    'status',
    'symbols',
    'type',
  ]);

  pub.symbols.push('Z');
  assert.equal(row.state.symbols.includes('Z'), false);
});

test('gameTypeForRoom returns GRID for atrium, cameras, and blackbox', () => {
  const map = getMap('omnidata');
  const byId = new Map(map.rooms.map((room) => [room.id, room]));

  assert.equal(gameTypeForRoom(byId.get('atrium')), 'GRID');
  assert.equal(gameTypeForRoom(byId.get('cameras')), 'GRID');
  assert.equal(gameTypeForRoom(byId.get('blackbox')), 'GRID');

  assert.equal(gameTypeForRoom({ id: 'custom_stealth', type: 'stealth' }), null);
  assert.equal(gameTypeForRoom({ id: '__proto__', type: 'stealth' }), null);
  assert.equal(gameTypeForRoom({ id: 'constructor', type: 'stealth' }), null);
  assert.equal(gameTypeForRoom({ id: 'atrium', type: 'combat' }), null);
});

test('toPublicChallenge for GRID hides secret, routes, phases, and guards outside viewRadius', () => {
  const { secret, state } = createPatrolGrid({
    roomId: 'blackbox',
    stat: 12,
    difficulty: 15,
    alarm: 0,
    randomInt: (min) => min,
  });

  const row = {
    id: 99,
    run_id: 7,
    agent_id: 3,
    room_id: 'blackbox',
    type: 'GRID',
    secret,
    state: { ...state, secret, phases: [0, 0, 0], frames: [] },
    status: 'OPEN',
  };

  const pub = toPublicChallenge(row);
  assert.equal(pub.id, 99);
  assert.equal(pub.type, 'GRID');
  assert.equal(pub.roomId, 'blackbox');
  assert.equal(pub.agentId, 3);
  assert.equal(pub.viewRadius, 2);
  assert.equal(pub.watchers.length, 0);
  assert.equal('secret' in pub, false);
  assert.equal('phases' in pub, false);
  assert.equal('frames' in pub, false);
  assert.equal('run_id' in pub, false);
});

test('toPublicChallenge throws on unknown challenge type', () => {
  assert.throws(
    () =>
      toPublicChallenge({
        id: 1,
        run_id: 1,
        agent_id: 1,
        room_id: 'guardpost',
        type: 'DUEL',
        state: {},
      }),
    /Unknown challenge type/
  );
});
