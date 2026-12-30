const test = require('node:test');
const assert = require('node:assert/strict');
const { CITY, LOCATIONS, getLocation } = require('../game/world/claudetown');

test('location ids are unique', () => {
  const ids = LOCATIONS.map((loc) => loc.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('every location x and y is inside the city viewBox', () => {
  const { width, height } = CITY.viewBox;
  for (const loc of LOCATIONS) {
    assert.ok(loc.x >= 0 && loc.x <= width, `${loc.id} x=${loc.x} out of bounds`);
    assert.ok(loc.y >= 0 && loc.y <= height, `${loc.id} y=${loc.y} out of bounds`);
  }
});

test('there are four outposts', () => {
  const outposts = LOCATIONS.filter((loc) => loc.kind === 'outpost');
  assert.equal(outposts.length, 4);
});

test('all DUEL entries have status soon', () => {
  const duels = LOCATIONS.filter((loc) => loc.engine === 'DUEL');
  assert.ok(duels.length > 0);
  for (const loc of duels) {
    assert.equal(loc.status, 'soon', `${loc.id} expected status soon`);
  }
});

test('only open entries have an href', () => {
  for (const loc of LOCATIONS) {
    if (loc.status === 'open') {
      assert.equal(typeof loc.href, 'string', `${loc.id} open location must have href`);
      assert.ok(loc.href.length > 0, `${loc.id} href must not be empty`);
    } else {
      assert.equal(loc.href, null, `${loc.id} non-open location must have null href`);
    }
  }
});

test('getLocation returns null for unknown ids and prototype keys', () => {
  assert.equal(getLocation('nope'), null);
  assert.equal(getLocation('__proto__'), null);
  assert.equal(getLocation('constructor'), null);
  assert.equal(getLocation(null), null);
  assert.equal(getLocation('omnidata').id, 'omnidata');
});
