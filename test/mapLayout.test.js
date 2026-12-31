const test = require('node:test');
const assert = require('node:assert/strict');
const { CITY, LOCATIONS } = require('../game/world/claudetown');
const {
  COLONY_NAMES,
  STREET_NAMES,
} = require('../game/world/colonies');
const {
  buildResidentialLocations,
} = require('../game/world/residential');
const {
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
  const { FIXED_HOUSES } = require('../game/world/residential');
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

function houseBox(loc) {
  return {
    id: loc.id,
    left: loc.x - 58,
    right: loc.x + 58,
    top: loc.y - 38,
    bottom: loc.y + 46,
  };
}

function downtownBox(loc) {
  return {
    id: loc.id,
    left: loc.x - 41,
    right: loc.x + 41,
    top: loc.id === 'outpost-south' ? loc.y - 72 : loc.y - 41,
    bottom: loc.id === 'outpost-south' ? loc.y + 41 : loc.y + 66,
  };
}

function colonyLabelBox(colony) {
  return {
    id: `colony-label:${colony.name}`,
    left: colony.labelX - 94,
    right: colony.labelX + 94,
    top: colony.labelY - 12,
    bottom: colony.labelY + 12,
  };
}

function streetLabelBox(street) {
  return {
    id: `street-label:${street.name}`,
    left: street.labelX - 66,
    right: street.labelX + 66,
    top: street.labelY - 10,
    bottom: street.labelY + 10,
  };
}

function boxesOverlap(a, b) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function assertNoOverlaps(layout) {
  const allBoxes = [
    ...layout.downtown.map(downtownBox),
    ...layout.houses.map(houseBox),
    ...layout.colonies.map(colonyLabelBox),
    ...layout.colonies.flatMap((c) =>
      c.streets.filter((s) => s.name).map(streetLabelBox)
    ),
  ];

  // Everything inside viewBox
  for (const box of allBoxes) {
    assert.ok(box.left >= 0, `${box.id} left=${box.left} < 0`);
    assert.ok(box.right <= layout.viewBox.width, `${box.id} right=${box.right} > width`);
    assert.ok(box.top >= 0, `${box.id} top=${box.top} < 0`);
    assert.ok(box.bottom <= layout.viewBox.height, `${box.id} bottom=${box.bottom} > height`);
  }

  // Pairwise overlap check
  for (let i = 0; i < allBoxes.length; i += 1) {
    for (let j = i + 1; j < allBoxes.length; j += 1) {
      assert.equal(
        boxesOverlap(allBoxes[i], allBoxes[j]),
        false,
        `${allBoxes[i].id} overlaps ${allBoxes[j].id}`
      );
    }
  }

  const { collectorY, centralRoadX, roadStroke, streetStroke } = layout.housingArea;
  const roadHalf = roadStroke / 2;
  const streetHalf = streetStroke / 2;

  // Houses clear river, central avenue, collector boulevard, and curved colony streets
  for (const house of layout.houses) {
    const box = houseBox(house);
    assert.equal(
      box.bottom > layout.riverBounds.minY && box.top < layout.riverBounds.maxY,
      false,
      `${house.id} overlaps river`
    );
    assert.equal(
      box.right > centralRoadX - roadHalf && box.left < centralRoadX + roadHalf,
      false,
      `${house.id} overlaps central north-south road`
    );
    assert.equal(
      box.bottom > collectorY - roadHalf && box.top < collectorY + roadHalf,
      false,
      `${house.id} overlaps collector boulevard`
    );

    const colony = layout.colonies[house.colonyIndex];
    for (const street of colony.streets) {
      const waveReach = Math.abs(street.wave) * 0.5;
      const top = street.y - streetHalf - waveReach;
      const bottom = street.y + streetHalf + waveReach;
      assert.equal(
        box.bottom > top && box.top < bottom,
        false,
        `${house.id} overlaps curved street ${street.index} in ${colony.name}`
      );
    }
  }

  // South Outpost sits at the bottom on the central road below all colonies
  const south = layout.downtown.find((loc) => loc.id === 'outpost-south');
  assert.equal(south.x, centralRoadX);
  assert.equal(south.y, layout.southOutpost.y);
  const sBox = downtownBox(south);
  for (const house of layout.houses) {
    assert.ok(sBox.top > houseBox(house).bottom, `South Outpost must sit below ${house.id}`);
  }
}

test('name pools meet minimum sizes with no duplicates', () => {
  assert.ok(COLONY_NAMES.length >= 20);
  assert.equal(new Set(COLONY_NAMES).size, COLONY_NAMES.length);
  assert.ok(STREET_NAMES.length >= 40);
  assert.equal(new Set(STREET_NAMES).size, STREET_NAMES.length);
});

test('same input produces identical output (deterministic seeded PRNG)', () => {
  const a = makeLayoutForPlayers(25, 4);
  const b = makeLayoutForPlayers(25, 4);
  assert.deepEqual(a, b);
});

test('adding a player does not move any existing house', () => {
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
});

test('two different viewers see identical plot positions for every house', () => {
  const viewerA = makeLayoutForPlayers(30, 3);
  const viewerB = makeLayoutForPlayers(30, 19);

  assert.equal(viewerA.houses.length, viewerB.houses.length);
  for (let i = 0; i < viewerA.houses.length; i += 1) {
    assert.equal(viewerA.houses[i].x, viewerB.houses[i].x);
    assert.equal(viewerA.houses[i].y, viewerB.houses[i].y);
    assert.equal(viewerA.houses[i].rotation, viewerB.houses[i].rotation);
    assert.equal(viewerA.houses[i].scale, viewerB.houses[i].scale);
    assert.equal(viewerA.houses[i].shape, viewerB.houses[i].shape);
    assert.equal(viewerA.houses[i].colony, viewerB.houses[i].colony);
    assert.equal(viewerA.houses[i].street, viewerB.houses[i].street);
  }
});

test('AI houses are not all consecutive on the map', () => {
  const layout = makeLayoutForPlayers(10, 1);
  const aiHouses = layout.houses.filter((h) => h.kind === 'ai-house');
  assert.equal(aiHouses.length, 5);

  // Check spatial mixing across colonies/positions (not clustered strictly back-to-back)
  const ordered = layout.houses
    .slice()
    .sort((a, b) => a.colonyIndex - b.colonyIndex || a.y - b.y || a.x - b.x);
  const positions = aiHouses.map((ai) => ordered.findIndex((h) => h.id === ai.id)).sort((a, b) => a - b);
  const isAllConsecutive = positions.every((pos, idx) => idx === 0 || pos === positions[idx - 1] + 1);
  assert.equal(isAllConsecutive, false, 'AI houses must not all be consecutive');
});

test('street names appear only when a colony has more than 5 houses and never repeat', () => {
  const layout = makeLayoutForPlayers(75, 1);
  const seenColonyNames = new Set();
  const seenStreetNames = new Set();

  for (const colony of layout.colonies) {
    assert.equal(seenColonyNames.has(colony.name), false, `duplicate colony ${colony.name}`);
    seenColonyNames.add(colony.name);

    const members = layout.houses.filter((h) => h.colonyIndex === colony.index);
    if (colony.houseCount <= 5) {
      assert.equal(colony.namedStreets.length, 0);
      for (const h of members) {
        assert.equal(h.street, null);
      }
    } else {
      assert.ok(colony.namedStreets.length >= 1 && colony.namedStreets.length <= 3);
      for (const sName of colony.namedStreets) {
        assert.equal(seenStreetNames.has(sName), false, `duplicate street ${sName}`);
        seenStreetNames.add(sName);
      }
      for (const h of members) {
        assert.ok(colony.namedStreets.includes(h.street), `${h.id} street missing from colony`);
      }
    }
  }

  // Also explicitly verify the <= 5 house case with 1 player across 2 open colonies
  const smallLayout = makeLayoutForPlayers(0, 1);
  for (const colony of smallLayout.colonies) {
    if (colony.houseCount <= 5) {
      assert.equal(colony.namedStreets.length, 0);
    } else {
      assert.ok(colony.namedStreets.length >= 1 && colony.namedStreets.length <= 3);
    }
  }
});

test('no overlaps for 1 player, 75 players, and 75 players plus 35 future houses', () => {
  assertNoOverlaps(makeLayoutForPlayers(1, 1));
  assertNoOverlaps(makeLayoutForPlayers(75, 1));
  assertNoOverlaps(
    computeCityLayout(LOCATIONS, makeRawHousesBeyondCap(110), CITY.name)
  );
});
