const test = require('node:test');
const assert = require('node:assert/strict');
const { LOCATIONS } = require('../game/world/claudetown');
const { STATIC_RESIDENTIAL } = require('../game/world/residential');
const {
  HOUSES_PER_ROW,
  computeCityLayout,
} = require('../game/world/mapLayout');

function makeSyntheticHouses(playerCount) {
  const players = [];
  for (let i = 1; i <= playerCount; i += 1) {
    players.push({
      id: `player-${i}`,
      name: `operator_${i}`,
      kind: 'player-house',
      game: 'Break-In',
      engine: 'DUEL',
      difficulty: 'Varies',
      status: 'soon',
      href: null,
      blurb: 'Synthetic player house for layout testing.',
    });
  }
  return [...STATIC_RESIDENTIAL, ...players];
}

function boundingBox(loc, isHouse) {
  if (isHouse) {
    // Covers lot pad (-56..56), AI badge top (-40), and 16-char label width/height
    return {
      id: loc.id,
      left: loc.x - 64,
      right: loc.x + 64,
      top: loc.y - 42,
      bottom: loc.y + 52,
    };
  }
  // Covers scaled downtown marker ring (40.5) and label (-50 for south outpost, +56 otherwise)
  return {
    id: loc.id,
    left: loc.x - 41,
    right: loc.x + 41,
    top: loc.id === 'outpost-south' ? loc.y - 72 : loc.y - 41,
    bottom: loc.id === 'outpost-south' ? loc.y + 41 : loc.y + 66,
  };
}

function boxesOverlap(a, b) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function assertLayoutValid(playerCount) {
  const housesInput = makeSyntheticHouses(playerCount);
  const layout = computeCityLayout(LOCATIONS, housesInput);

  assert.equal(HOUSES_PER_ROW, 10);
  assert.equal(layout.houses.length, housesInput.length);

  const allBoxes = [
    ...layout.downtown.map((loc) => boundingBox(loc, false)),
    ...layout.houses.map((loc) => boundingBox(loc, true)),
  ];

  // Every place lies inside the viewBox
  for (const box of allBoxes) {
    assert.ok(box.left >= 0, `${box.id} left=${box.left} < 0`);
    assert.ok(box.right <= layout.viewBox.width, `${box.id} right=${box.right} > width`);
    assert.ok(box.top >= 0, `${box.id} top=${box.top} < 0`);
    assert.ok(box.bottom <= layout.viewBox.height, `${box.id} bottom=${box.bottom} > height`);
  }

  // No two places overlap (downtown vs downtown, house vs house, downtown vs house)
  for (let i = 0; i < allBoxes.length; i += 1) {
    for (let j = i + 1; j < allBoxes.length; j += 1) {
      assert.equal(
        boxesOverlap(allBoxes[i], allBoxes[j]),
        false,
        `${allBoxes[i].id} overlaps ${allBoxes[j].id}`
      );
    }
  }

  const {
    collectorY,
    centralRoadX,
    roadStroke,
    streetStroke,
  } = layout.housingArea;
  const roadHalf = roadStroke / 2;
  const streetHalf = streetStroke / 2;

  // No house overlaps the river, central road, collector boulevard, or any horizontal lane
  for (const house of layout.houses) {
    const box = boundingBox(house, true);

    const overlapsRiver =
      box.bottom > layout.riverBounds.minY && box.top < layout.riverBounds.maxY;
    assert.equal(overlapsRiver, false, `${house.id} overlaps river`);

    const overlapsCentralRoad =
      box.right > centralRoadX - roadHalf && box.left < centralRoadX + roadHalf;
    assert.equal(overlapsCentralRoad, false, `${house.id} overlaps central north-south road`);

    const overlapsCollector =
      box.bottom > collectorY - roadHalf && box.top < collectorY + roadHalf;
    assert.equal(overlapsCollector, false, `${house.id} overlaps collector boulevard`);

    for (const street of layout.streets) {
      const overlapsStreet =
        box.bottom > street.y - streetHalf && box.top < street.y + streetHalf;
      assert.equal(overlapsStreet, false, `${house.id} overlaps street at y=${street.y}`);
    }
  }

  // South Outpost sits on the central road at the bottom below every house
  const south = layout.downtown.find((loc) => loc.id === 'outpost-south');
  assert.equal(south.x, centralRoadX);
  assert.equal(south.y, layout.southOutpost.y);
  for (const house of layout.houses) {
    const hBox = boundingBox(house, true);
    const sBox = boundingBox(south, false);
    assert.ok(sBox.top > hBox.bottom, `South Outpost must sit below ${house.id}`);
  }

  return layout;
}

test('computeCityLayout produces valid non-overlapping layout for 0 player houses', () => {
  const layout = assertLayoutValid(0);
  assert.equal(layout.housingArea.rowCount, 2);
});

test('computeCityLayout produces valid non-overlapping layout for 100 player houses', () => {
  const layout = assertLayoutValid(100);
  assert.equal(layout.housingArea.rowCount, 12);
});

test('computeCityLayout grows viewBox height with more houses and does not mutate inputs', () => {
  const downtownCopy = JSON.stringify(LOCATIONS);
  const houses0 = makeSyntheticHouses(0);
  const houses0Copy = JSON.stringify(houses0);

  const layout0 = computeCityLayout(LOCATIONS, houses0);
  const layout74 = computeCityLayout(LOCATIONS, makeSyntheticHouses(74));
  const layout100 = computeCityLayout(LOCATIONS, makeSyntheticHouses(100));

  assert.ok(layout74.viewBox.height > layout0.viewBox.height);
  assert.ok(layout100.viewBox.height > layout74.viewBox.height);
  assert.equal(JSON.stringify(LOCATIONS), downtownCopy);
  assert.equal(JSON.stringify(houses0), houses0Copy);
});
