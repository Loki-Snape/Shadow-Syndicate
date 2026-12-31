const test = require('node:test');
const assert = require('node:assert/strict');
const { CITY, LOCATIONS } = require('../game/world/claudetown');
const { COLONY_NAMES, STREET_NAMES } = require('../game/world/colonies');
const { FIXED_HOUSES, buildResidentialLocations } = require('../game/world/residential');
const {
  MAP_WIDTH,
  MAP_HEIGHT,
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
  const plotR = 26;
  const allPlots = [...layout.houses, ...layout.emptyPlots];

  // Every plot (occupied and empty) stays inside bounds and clear of river, roads, lanes, turning circles, downtown, and other plots
  for (let i = 0; i < allPlots.length; i += 1) {
    const p = allPlots[i];
    assert.ok(p.x - plotR >= 20, `${p.plotKey} out of bounds left`);
    assert.ok(p.x + plotR <= layout.viewBox.width - 20, `${p.plotKey} out of bounds right`);
    assert.ok(p.y - plotR >= 20, `${p.plotKey} out of bounds top`);
    assert.ok(p.y + plotR <= layout.viewBox.height - 20, `${p.plotKey} out of bounds bottom`);

    assert.equal(
      p.y + plotR > layout.riverBounds.minY && p.y - plotR < layout.riverBounds.maxY,
      false,
      `${p.plotKey} overlaps river`
    );
    assert.equal(
      Math.abs(p.x - CENTER_X) < plotR + roadHalf,
      false,
      `${p.plotKey} overlaps north-south highway`
    );
    assert.equal(
      Math.abs(p.y - CENTER_Y) < plotR + roadHalf,
      false,
      `${p.plotKey} overlaps east-west highway`
    );
    assert.equal(
      distanceToRingRoad(p) < plotR + roadHalf,
      false,
      `${p.plotKey} overlaps ring road`
    );

    for (const col of layout.colonies) {
      for (const lane of col.lanes) {
        assert.equal(
          minDistanceToPolyline(p, lane.points) < plotR + streetHalf,
          false,
          `${p.plotKey} overlaps lane ${lane.index} of ${col.id}`
        );
        for (const tc of lane.turningCircles) {
          assert.equal(
            Math.hypot(p.x - tc.x, p.y - tc.y) < plotR + tc.r,
            false,
            `${p.plotKey} overlaps turning circle of ${col.id}`
          );
        }
      }
    }

    for (const d of layout.downtown) {
      assert.ok(
        Math.hypot(p.x - d.x, p.y - d.y) >= plotR + 40,
        `${p.plotKey} overlaps downtown location ${d.id}`
      );
    }

    for (let j = i + 1; j < allPlots.length; j += 1) {
      const other = allPlots[j];
      const dist = Math.hypot(p.x - other.x, p.y - other.y);
      assert.ok(dist >= 58, `${p.plotKey} overlaps ${other.plotKey} (dist=${dist.toFixed(1)})`);
    }
  }

  // Colony labels stay inside bounds and clear of downtown/outposts/other colony labels
  for (let i = 0; i < layout.colonies.length; i += 1) {
    const col = layout.colonies[i];
    assert.ok(col.labelX - 80 >= 0, `${col.id} label left out of bounds`);
    assert.ok(col.labelX + 80 <= layout.viewBox.width, `${col.id} label right out of bounds`);
    assert.ok(col.labelY - 14 >= 0, `${col.id} label top out of bounds`);
    assert.ok(col.labelY + 14 <= layout.viewBox.height, `${col.id} label bottom out of bounds`);

    for (const d of layout.downtown) {
      assert.ok(
        Math.hypot(col.labelX - d.x, col.labelY - d.y) >= 72,
        `${col.id} label overlaps ${d.id}`
      );
    }
  }
}

test('name pools meet minimum sizes with no duplicates', () => {
  assert.ok(COLONY_NAMES.length >= 20);
  assert.equal(new Set(COLONY_NAMES).size, COLONY_NAMES.length);
  assert.ok(STREET_NAMES.length >= 40);
  assert.equal(new Set(STREET_NAMES).size, STREET_NAMES.length);
});

test('world is compact (~25% smaller than 4200x3200) with 10 colonies and outer outposts', () => {
  const layout = makeLayoutForPlayers(1, 1);
  assert.equal(MAP_WIDTH, 3200);
  assert.equal(MAP_HEIGHT, 2400);
  assert.equal(layout.colonies.length, 10);

  const byId = new Map(layout.downtown.map((d) => [d.id, d]));
  assert.equal(byId.get('outpost-north').y, 90);
  assert.equal(byId.get('outpost-south').y, layout.viewBox.height - 90);
  assert.equal(byId.get('outpost-west').x, 90);
  assert.equal(byId.get('outpost-east').x, layout.viewBox.width - 90);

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

test('every colony has 1 or 2 cross lanes and every lane connects to the road network', () => {
  const layout = makeLayoutForPlayers(1, 1);
  for (const col of layout.colonies) {
    const mainLane = col.lanes[0];
    assert.equal(mainLane.kind, 'main');
    assert.equal(mainLane.connectsTo, 'ring');
    const distStartToRing = distanceToRingRoad(mainLane.points[0]);
    assert.ok(
      distStartToRing < 2,
      `${col.id} main street disconnected from ring road (d=${distStartToRing.toFixed(2)})`
    );
    assert.ok(mainLane.turningCircles.length === 1);

    const crossLanes = col.lanes.slice(1);
    assert.ok(
      crossLanes.length >= 1 && crossLanes.length <= 2,
      `${col.id} expected 1 or 2 cross lanes, got ${crossLanes.length}`
    );
    for (const lane of crossLanes) {
      assert.equal(lane.kind, 'cross');
      assert.equal(lane.connectsTo, 0);
      const distToMain = minDistanceToPolyline(lane.junction, mainLane.points);
      assert.ok(
        distToMain < 2,
        `${col.id} cross lane ${lane.index} disconnected from main street (d=${distToMain.toFixed(2)})`
      );
      assert.equal(lane.turningCircles.length, 2);
    }
  }
});

test('empty plots plus occupied houses always equal total colony plots', () => {
  for (const count of [1, 15, 75]) {
    const layout = makeLayoutForPlayers(count, 1);
    const totalCapacity = layout.colonies.reduce((sum, c) => sum + c.capacity, 0);
    assert.equal(layout.houses.length + layout.emptyPlots.length, totalCapacity);

    const occupiedKeys = new Set(layout.houses.map((h) => h.plotKey));
    const emptyKeys = new Set(layout.emptyPlots.map((p) => p.plotKey));
    assert.equal(occupiedKeys.size, layout.houses.length);
    assert.equal(emptyKeys.size, layout.emptyPlots.length);
    for (const key of occupiedKeys) {
      assert.equal(emptyKeys.has(key), false, `${key} appears in both occupied and empty`);
    }
  }
});

test('occupying a plot moves nothing and converts the exact empty plot into the house', () => {
  const before = makeLayoutForPlayers(15, 1);
  const after = makeLayoutForPlayers(16, 1);

  for (const oldHouse of before.houses) {
    const newHouse = after.houses.find((h) => h.id === oldHouse.id);
    assert.ok(newHouse, `missing ${oldHouse.id}`);
    assert.equal(newHouse.plotKey, oldHouse.plotKey);
    assert.equal(newHouse.x, oldHouse.x);
    assert.equal(newHouse.y, oldHouse.y);
    assert.equal(newHouse.rotation, oldHouse.rotation);
    assert.equal(newHouse.scale, oldHouse.scale);
    assert.equal(newHouse.shape, oldHouse.shape);
    assert.equal(newHouse.colony, oldHouse.colony);
  }

  const joined = after.houses.find((h) => h.id === 'player-16');
  const prevEmpty = before.emptyPlots.find((p) => p.plotKey === joined.plotKey);
  assert.ok(prevEmpty, 'newly joined player must occupy a previously empty plot');
  assert.equal(joined.x, prevEmpty.x);
  assert.equal(joined.y, prevEmpty.y);
  assert.equal(joined.rotation, prevEmpty.rotation);
  assert.equal(joined.scale, prevEmpty.scale);
  assert.equal(joined.shape, prevEmpty.shape);
  assert.equal(
    after.emptyPlots.some((p) => p.plotKey === joined.plotKey),
    false
  );
  assert.deepEqual(before.scenery, after.scenery);
});

test('same input produces identical output and two viewers see identical positions', () => {
  const a = makeLayoutForPlayers(25, 4);
  const b = makeLayoutForPlayers(25, 4);
  assert.deepEqual(a, b);

  const viewerA = makeLayoutForPlayers(30, 3);
  const viewerB = makeLayoutForPlayers(30, 19);
  assert.equal(viewerA.houses.length, viewerB.houses.length);
  for (let i = 0; i < viewerA.houses.length; i += 1) {
    assert.equal(viewerA.houses[i].plotKey, viewerB.houses[i].plotKey);
    assert.equal(viewerA.houses[i].x, viewerB.houses[i].x);
    assert.equal(viewerA.houses[i].y, viewerB.houses[i].y);
  }
});

test('first 15 houses spread across at least 4 sides and AI houses are mixed', () => {
  const layout = makeLayoutForPlayers(5, 1);
  assert.equal(layout.houses.length, 15);
  assert.ok(new Set(layout.houses.map((h) => h.side)).size >= 4);

  const aiHouses = layout.houses.filter((h) => h.kind === 'ai-house');
  assert.ok(new Set(aiHouses.map((h) => h.colonyIndex)).size >= 3);
});

test('street names appear only when a colony has more than 5 occupied houses and never repeat', () => {
  const layout75 = makeLayoutForPlayers(75, 1);
  const seenColonies = new Set();
  const seenStreets = new Set();

  for (const col of layout75.colonies) {
    assert.equal(seenColonies.has(col.name), false, `duplicate colony ${col.name}`);
    seenColonies.add(col.name);

    const members = layout75.houses.filter((h) => h.colonyIndex === col.index);
    if (col.houseCount <= 5) {
      assert.equal(col.namedStreets.length, 0);
      for (const lane of col.lanes) assert.equal(lane.name, null);
      for (const h of members) assert.equal(h.street, null);
    } else {
      assert.ok(col.namedStreets.length >= 1 && col.namedStreets.length <= 3);
      for (const sName of col.namedStreets) {
        assert.equal(seenStreets.has(sName), false, `duplicate street ${sName}`);
        seenStreets.add(sName);
      }
      for (const h of members) {
        assert.ok(col.namedStreets.includes(h.street));
      }
    }
  }

  // With 1 player (11 occupied houses across 10 colonies), empty plots do NOT trigger street names
  const layout1 = makeLayoutForPlayers(1, 1);
  for (const col of layout1.colonies) {
    assert.ok(col.houseCount <= 5);
    assert.equal(col.namedStreets.length, 0);
  }
});

test('no overlaps for 1, 75, and 110 player houses (75 + 35 future)', () => {
  assertNoOverlaps(makeLayoutForPlayers(1, 1));
  assertNoOverlaps(makeLayoutForPlayers(75, 1));
  assertNoOverlaps(
    computeCityLayout(LOCATIONS, makeRawHousesBeyondCap(110), CITY.name)
  );
});
