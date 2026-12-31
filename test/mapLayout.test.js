const test = require('node:test');
const assert = require('node:assert/strict');
const { CITY, LOCATIONS } = require('../game/world/claudetown');
const { COLONY_NAMES, STREET_NAMES } = require('../game/world/colonies');
const { FIXED_HOUSES, buildResidentialLocations } = require('../game/world/residential');
const {
  CENTER_X,
  CENTER_Y,
  ROAD_STROKE,
  SIDE_STREET_STROKE,
  distanceToRingRoad,
  minDistanceToPolyline,
  computeCityLayout,
} = require('../game/world/mapLayout');

function makePlayers(count) {
  const rows = [];
  for (let i = 1; i <= count; i += 1) {
    rows.push({ id: i, username: `operator_${i}` });
  }
  return rows;
}

function makeLayoutForPlayers(playerCount, currentUserId = 1) {
  const players = makePlayers(playerCount);
  const residential = buildResidentialLocations(players, currentUserId);
  return computeCityLayout(LOCATIONS, residential, CITY.name);
}

function makeRawHousesBeyondCap(playerCount) {
  const extras = [];
  for (let i = 1; i <= playerCount; i += 1) {
    extras.push({
      id: `player-${i}`,
      name: `operator_${i}`,
      kind: 'player-house',
      game: 'Break-In',
      engine: 'DUEL',
      difficulty: 'Varies',
      status: 'soon',
      href: null,
      blurb: 'Synthetic house for capacity test.',
    });
  }
  return [...FIXED_HOUSES, ...extras];
}

function assertNoOverlaps(layout) {
  const roadHalf = ROAD_STROKE / 2;
  const streetHalf = SIDE_STREET_STROKE / 2;
  const houseR = 28;

  // All houses inside viewBox and clear of river, highways, ring road, streets, turning circles, downtown, and other houses
  for (let i = 0; i < layout.houses.length; i += 1) {
    const h = layout.houses[i];
    assert.ok(h.x - houseR >= 20, `${h.id} out of bounds left`);
    assert.ok(h.x + houseR <= layout.viewBox.width - 20, `${h.id} out of bounds right`);
    assert.ok(h.y - houseR >= 20, `${h.id} out of bounds top`);
    assert.ok(h.y + houseR <= layout.viewBox.height - 20, `${h.id} out of bounds bottom`);

    assert.equal(
      h.y + houseR > layout.riverBounds.minY && h.y - houseR < layout.riverBounds.maxY,
      false,
      `${h.id} overlaps river`
    );
    assert.equal(
      Math.abs(h.x - CENTER_X) < houseR + roadHalf,
      false,
      `${h.id} overlaps north-south highway`
    );
    assert.equal(
      Math.abs(h.y - CENTER_Y) < houseR + roadHalf,
      false,
      `${h.id} overlaps east-west highway`
    );
    assert.equal(
      distanceToRingRoad(h) < houseR + roadHalf,
      false,
      `${h.id} overlaps ring road`
    );

    for (const col of layout.colonies) {
      assert.equal(
        minDistanceToPolyline(h, col.streetPoints) < houseR + streetHalf,
        false,
        `${h.id} overlaps street of ${col.id}`
      );
      assert.equal(
        Math.hypot(h.x - col.turningCircle.x, h.y - col.turningCircle.y) <
          houseR + col.turningCircle.r,
        false,
        `${h.id} overlaps turning circle of ${col.id}`
      );
    }

    for (const d of layout.downtown) {
      assert.ok(
        Math.hypot(h.x - d.x, h.y - d.y) >= houseR + 42,
        `${h.id} overlaps downtown location ${d.id}`
      );
    }

    for (let j = i + 1; j < layout.houses.length; j += 1) {
      const other = layout.houses[j];
      const dist = Math.hypot(h.x - other.x, h.y - other.y);
      assert.ok(dist >= 60, `${h.id} overlaps ${other.id} (dist=${dist.toFixed(1)})`);
    }
  }

  // Colony labels stay inside viewBox and clear of downtown, outposts, houses, and each other
  for (let i = 0; i < layout.colonies.length; i += 1) {
    const col = layout.colonies[i];
    assert.ok(col.labelX - 96 >= 0, `${col.id} label left out of bounds`);
    assert.ok(col.labelX + 96 <= layout.viewBox.width, `${col.id} label right out of bounds`);
    assert.ok(col.labelY - 14 >= 0, `${col.id} label top out of bounds`);
    assert.ok(col.labelY + 14 <= layout.viewBox.height, `${col.id} label bottom out of bounds`);

    for (const d of layout.downtown) {
      assert.ok(
        Math.hypot(col.labelX - d.x, col.labelY - d.y) >= 84,
        `${col.id} label overlaps ${d.id}`
      );
    }
    for (const h of layout.houses) {
      assert.ok(
        Math.hypot(col.labelX - h.x, col.labelY - h.y) >= 56,
        `${col.id} label overlaps house ${h.id}`
      );
    }
    for (let j = i + 1; j < layout.colonies.length; j += 1) {
      const other = layout.colonies[j];
      const overlapX = Math.abs(col.labelX - other.labelX) < 192;
      const overlapY = Math.abs(col.labelY - other.labelY) < 28;
      assert.equal(overlapX && overlapY, false, `${col.id} label overlaps ${other.id} label`);
    }
  }
}

test('name pools meet minimum sizes with no duplicates', () => {
  assert.ok(COLONY_NAMES.length >= 20);
  assert.equal(new Set(COLONY_NAMES).size, COLONY_NAMES.length);
  assert.ok(STREET_NAMES.length >= 40);
  assert.equal(new Set(STREET_NAMES).size, STREET_NAMES.length);
});

test('has 8 to 10 colonies around downtown and outposts sit on outer edges', () => {
  const layout = makeLayoutForPlayers(1, 1);
  assert.ok(layout.colonies.length >= 8 && layout.colonies.length <= 10);

  const byId = new Map(layout.downtown.map((d) => [d.id, d]));
  assert.equal(byId.get('outpost-north').y, 100);
  assert.equal(byId.get('outpost-south').y, layout.viewBox.height - 100);
  assert.equal(byId.get('outpost-west').x, 100);
  assert.equal(byId.get('outpost-east').x, layout.viewBox.width - 100);

  // Downtown non-outpost buildings keep exact relative positions
  const nonOutposts = LOCATIONS.filter((l) => l.kind !== 'outpost');
  const refOrig = nonOutposts[0];
  const refNew = byId.get(refOrig.id);
  for (const orig of nonOutposts) {
    const moved = byId.get(orig.id);
    assert.equal(moved.x - refNew.x, orig.x - refOrig.x);
    assert.equal(moved.y - refNew.y, orig.y - refOrig.y);
  }
});

test('every colony street connects to the road network and ends in a turning circle', () => {
  const layout = makeLayoutForPlayers(1, 1);
  for (const col of layout.colonies) {
    assert.equal(col.connectsTo, 'ring');
    const distStartToRing = distanceToRingRoad(col.streetPoints[0]);
    assert.ok(
      distStartToRing < 2,
      `${col.id} street start disconnected from ring road (d=${distStartToRing.toFixed(2)})`
    );
    const endPt = col.streetPoints[col.streetPoints.length - 1];
    assert.ok(
      Math.hypot(endPt.x - col.turningCircle.x, endPt.y - col.turningCircle.y) < 1,
      `${col.id} street missing turning circle at end`
    );
    assert.ok(col.turningCircle.r >= 20);
  }
});

test('same input produces identical output (deterministic seeded PRNG)', () => {
  const a = makeLayoutForPlayers(25, 4);
  const b = makeLayoutForPlayers(25, 4);
  assert.deepEqual(a, b);
});

test('adding a player moves no existing house and does not move scenery', () => {
  const before = makeLayoutForPlayers(15, 1);
  const after = makeLayoutForPlayers(16, 1);

  for (const oldHouse of before.houses) {
    const newHouse = after.houses.find((h) => h.id === oldHouse.id);
    assert.ok(newHouse, `missing ${oldHouse.id}`);
    assert.equal(newHouse.x, oldHouse.x, `${oldHouse.id} x moved`);
    assert.equal(newHouse.y, oldHouse.y, `${oldHouse.id} y moved`);
    assert.equal(newHouse.rotation, oldHouse.rotation, `${oldHouse.id} rotation moved`);
    assert.equal(newHouse.scale, oldHouse.scale, `${oldHouse.id} scale moved`);
    assert.equal(newHouse.shape, oldHouse.shape, `${oldHouse.id} shape moved`);
    assert.equal(newHouse.colony, oldHouse.colony, `${oldHouse.id} colony moved`);
  }

  assert.deepEqual(before.scenery, after.scenery);
});

test('two different viewers see identical plot positions for every house', () => {
  const viewerA = makeLayoutForPlayers(30, 3);
  const viewerB = makeLayoutForPlayers(30, 19);

  assert.equal(viewerA.houses.length, viewerB.houses.length);
  for (let i = 0; i < viewerA.houses.length; i += 1) {
    assert.equal(viewerA.houses[i].x, viewerB.houses[i].x);
    assert.equal(viewerA.houses[i].y, viewerB.houses[i].y);
    assert.equal(viewerA.houses[i].rotation, viewerB.houses[i].rotation);
    assert.equal(viewerA.houses[i].colony, viewerB.houses[i].colony);
    assert.equal(viewerA.houses[i].street, viewerB.houses[i].street);
  }
});

test('first 15 houses spread across at least 4 sides of the city', () => {
  const layout = makeLayoutForPlayers(5, 1);
  assert.equal(layout.houses.length, 15);
  const sides = new Set(layout.houses.map((h) => h.side));
  assert.ok(sides.size >= 4, `expected >= 4 sides, got ${[...sides].join(', ')}`);
});

test('AI houses are not all consecutive on the map', () => {
  const layout = makeLayoutForPlayers(10, 1);
  const aiHouses = layout.houses.filter((h) => h.kind === 'ai-house');
  assert.equal(aiHouses.length, 5);
  assert.ok(new Set(aiHouses.map((h) => h.colonyIndex)).size >= 3);
});

test('street names appear only when a colony has more than 5 houses and never repeat', () => {
  const layout75 = makeLayoutForPlayers(75, 1);
  const seenColonies = new Set();
  const seenStreets = new Set();

  for (const col of layout75.colonies) {
    assert.equal(seenColonies.has(col.name), false, `duplicate colony ${col.name}`);
    seenColonies.add(col.name);

    const members = layout75.houses.filter((h) => h.colonyIndex === col.index);
    if (col.houseCount <= 5) {
      assert.equal(col.streetName, null);
      for (const h of members) assert.equal(h.street, null);
    } else {
      assert.equal(typeof col.streetName, 'string');
      assert.equal(seenStreets.has(col.streetName), false, `duplicate street ${col.streetName}`);
      seenStreets.add(col.streetName);
      for (const h of members) assert.equal(h.street, col.streetName);
    }
  }

  // With 1 player (11 total houses across 10 colonies), every colony has <= 5 houses so zero street names show
  const layout1 = makeLayoutForPlayers(1, 1);
  for (const col of layout1.colonies) {
    assert.ok(col.houseCount <= 5);
    assert.equal(col.streetName, null);
  }
});

test('no overlaps for 1, 75, and 110 player houses (75 + 35 future)', () => {
  assertNoOverlaps(makeLayoutForPlayers(1, 1));
  assertNoOverlaps(makeLayoutForPlayers(75, 1));
  assertNoOverlaps(
    computeCityLayout(LOCATIONS, makeRawHousesBeyondCap(110), CITY.name)
  );
});
