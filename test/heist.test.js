const test = require('node:test');
const assert = require('node:assert/strict');
const { getMap } = require('../game/maps');
const { resolveHeistMove } = require('../game/heist');

const netrunner = {
  id: 1,
  class: 'Netrunner',
  hack_stat: 18,
  stealth_stat: 12,
  combat_stat: 6,
};

function makeRun(overrides = {}) {
  return {
    alarm: 0,
    current_room_id: 'lobby',
    cleared_room_ids: ['lobby'],
    revealed_room_ids: [],
    loot: 0,
    ...overrides,
  };
}

test('resolveHeistMove success moves to room, clears it, adds loot, and updates alarm', () => {
  const map = getMap('omnidata');
  const run = makeRun();

  // Netrunner stealth=12 vs cameras diff=8 at alarm=0 => odds = 50 + 3*(12-8) = 62
  const result = resolveHeistMove({
    map,
    run,
    agent: netrunner,
    roomId: 'cameras',
    rng: () => 0.1,
  });

  assert.deepEqual(result, {
    alarm: 5,
    stage: 'calm',
    current_room_id: 'cameras',
    cleared_room_ids: ['lobby', 'cameras'],
    revealed_room_ids: [],
    loot: 100,
    odds: 62,
    success: true,
    injured: false,
    lockdown: false,
  });
});

test('resolveHeistMove failure stays in current room and only updates alarm', () => {
  const map = getMap('omnidata');
  const run = makeRun({ alarm: 55 });

  // Netrunner stealth=12 vs cameras diff=8 at alarm=55 (+2 bonus) => odds = 50 + 3*(12-10) = 56
  const result = resolveHeistMove({
    map,
    run,
    agent: netrunner,
    roomId: 'cameras',
    rng: () => 0.99,
  });

  assert.deepEqual(result, {
    alarm: 80,
    stage: 'high',
    current_room_id: 'lobby',
    cleared_room_ids: ['lobby'],
    revealed_room_ids: [],
    loot: 0,
    odds: 56,
    success: false,
    injured: true,
    lockdown: false,
  });
});

test('resolveHeistMove revisiting cleared room skips roll, moves with odds 100, adds +5 alarm, no loot', () => {
  const map = getMap('omnidata');
  const run = makeRun({
    alarm: 98,
    current_room_id: 'cameras',
    cleared_room_ids: ['lobby', 'cameras'],
    loot: 100,
  });

  const result = resolveHeistMove({
    map,
    run,
    agent: netrunner,
    roomId: 'lobby',
    rng: () => {
      throw new Error('rng must not be called for cleared rooms');
    },
  });

  assert.deepEqual(result, {
    alarm: 100,
    stage: 'lockdown',
    current_room_id: 'lobby',
    cleared_room_ids: ['lobby', 'cameras'],
    revealed_room_ids: [],
    loot: 100,
    odds: 100,
    success: true,
    injured: false,
    lockdown: true,
  });
});

test('resolveHeistMove rejects non-neighbour rooms', () => {
  const map = getMap('omnidata');
  const run = makeRun();

  const result = resolveHeistMove({
    map,
    run,
    agent: netrunner,
    roomId: 'vault',
    rng: () => 0.1,
  });

  assert.ok(result.error);
});

test('resolveHeistMove rejects unrevealed hidden room', () => {
  const map = getMap('omnidata');
  const run = makeRun({
    current_room_id: 'servers',
    cleared_room_ids: ['lobby', 'cameras', 'relay', 'servers'],
    revealed_room_ids: [],
    loot: 500,
  });

  const result = resolveHeistMove({
    map,
    run,
    agent: netrunner,
    roomId: 'blackbox',
    rng: () => 0.1,
  });

  assert.ok(result.error);
});

test('resolveHeistMove reveals hidden neighbour blackbox after clearing servers', () => {
  const map = getMap('omnidata');
  const run = makeRun({
    current_room_id: 'relay',
    cleared_room_ids: ['lobby', 'cameras', 'relay'],
    revealed_room_ids: [],
    loot: 250,
  });

  const result = resolveHeistMove({
    map,
    run,
    agent: netrunner,
    roomId: 'servers',
    rng: () => 0.05,
  });

  assert.equal(result.success, true);
  assert.equal(result.current_room_id, 'servers');
  assert.deepEqual(result.revealed_room_ids, ['blackbox']);
  assert.equal(result.loot, 500);
});

test('resolveHeistMove rejects moves when alarm is 100', () => {
  const map = getMap('omnidata');
  const run = makeRun({ alarm: 100 });

  const result = resolveHeistMove({
    map,
    run,
    agent: netrunner,
    roomId: 'cameras',
    rng: () => 0.1,
  });

  assert.ok(result.error);
});

test('resolveHeistMove does not mutate map, run, or agent inputs', () => {
  const map = getMap('omnidata');
  const run = makeRun({
    current_room_id: 'relay',
    cleared_room_ids: ['lobby', 'cameras', 'relay'],
    revealed_room_ids: [],
    loot: 250,
  });

  const mapSnap = JSON.stringify(map);
  const runSnap = JSON.stringify(run);
  const agentSnap = JSON.stringify(netrunner);

  const result = resolveHeistMove({
    map,
    run,
    agent: netrunner,
    roomId: 'servers',
    rng: () => 0.05,
  });

  result.cleared_room_ids.push('mutated');
  result.revealed_room_ids.push('mutated');

  assert.equal(JSON.stringify(map), mapSnap);
  assert.equal(JSON.stringify(run), runSnap);
  assert.equal(JSON.stringify(netrunner), agentSnap);
});
