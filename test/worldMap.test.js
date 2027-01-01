const test = require('node:test');
const assert = require('node:assert/strict');
const {
  CITY_CAPACITY,
  DIRECTIONS,
  COUNTRIES,
  STATES,
  CITIES,
  getCountry,
  getState,
  getCity,
  getNeighbour,
} = require('../game/world/worldMap');

const OPPOSITE = { N: 'S', S: 'N', E: 'W', W: 'E' };

test('worldMap defines countries, 2x2 PERN United states, 3x2 CPP State cities, and capacity 75', () => {
  assert.equal(CITY_CAPACITY, 75);
  assert.deepEqual(
    COUNTRIES.map((c) => c.name),
    ['PERN United', 'Jaicity', 'LeetLand']
  );
  assert.equal(getCountry('pern-united').open, true);
  assert.equal(getCountry('jaicity').open, false);
  assert.equal(getCountry('leetland').open, false);

  assert.equal(STATES.length, 4);
  assert.equal(STATES.find((s) => s.row === 0 && s.col === 0).name, 'CPP State');
  assert.equal(STATES.find((s) => s.row === 0 && s.col === 1).name, 'United Hubs of Git');
  assert.equal(STATES.find((s) => s.row === 1 && s.col === 0).name, 'BIHAR');
  assert.equal(STATES.find((s) => s.row === 1 && s.col === 1).name, 'Null Frontier');

  assert.equal(CITIES.length, 6);
  assert.equal(CITIES.find((c) => c.row === 0 && c.col === 0).name, 'Anti Gravity Land');
  assert.equal(CITIES.find((c) => c.row === 0 && c.col === 1).name, 'Gemini Town');
  assert.equal(CITIES.find((c) => c.row === 0 && c.col === 2).name, 'Kernel Harbour');
  assert.equal(CITIES.find((c) => c.row === 1 && c.col === 0).name, 'Darbhanga');
  assert.equal(CITIES.find((c) => c.row === 1 && c.col === 1).name, 'Claude Town');
  assert.equal(CITIES.find((c) => c.row === 1 && c.col === 2).name, 'Omchester');
});

test('every city has 4 valid neighbours and city-to-city links are reciprocal', () => {
  for (const city of CITIES) {
    for (const dir of DIRECTIONS) {
      const n = getNeighbour(city.id, dir);
      assert.ok(n, `${city.id} missing neighbour ${dir}`);
      assert.ok(['city', 'state', 'country'].includes(n.type));
      assert.equal(typeof n.id, 'string');
      assert.equal(typeof n.name, 'string');
      assert.equal(typeof n.open, 'boolean');

      if (n.type === 'city') {
        const back = getNeighbour(n.id, OPPOSITE[dir]);
        assert.ok(back, `${n.id} missing reciprocal neighbour ${OPPOSITE[dir]}`);
        assert.equal(back.type, 'city');
        assert.equal(back.id, city.id);
      } else {
        assert.equal(n.open, false, `${city.id} ${dir} ${n.type} ${n.name} must have open: false`);
      }
    }
  }
});

test('Claude Town neighbours are N Gemini Town, W Darbhanga, E Omchester, S BIHAR', () => {
  assert.deepEqual(getNeighbour('claude-town', 'N'), {
    type: 'city',
    id: 'gemini-town',
    name: 'Gemini Town',
    open: true,
  });
  assert.deepEqual(getNeighbour('claude-town', 'W'), {
    type: 'city',
    id: 'darbhanga',
    name: 'Darbhanga',
    open: true,
  });
  assert.deepEqual(getNeighbour('claude-town', 'E'), {
    type: 'city',
    id: 'omchester',
    name: 'Omchester',
    open: true,
  });
  assert.deepEqual(getNeighbour('claude-town', 'S'), {
    type: 'state',
    id: 'bihar',
    name: 'BIHAR',
    open: false,
  });
});

test('grid edges return the correct neighbouring state or bordering country', () => {
  // North edge of CPP State -> Jaicity (country)
  for (const id of ['anti-gravity-land', 'gemini-town', 'kernel-harbour']) {
    assert.deepEqual(getNeighbour(id, 'N'), {
      type: 'country',
      id: 'jaicity',
      name: 'Jaicity',
      open: false,
    });
  }
  // West edge of CPP State -> LeetLand (country)
  for (const id of ['anti-gravity-land', 'darbhanga']) {
    assert.deepEqual(getNeighbour(id, 'W'), {
      type: 'country',
      id: 'leetland',
      name: 'LeetLand',
      open: false,
    });
  }
  // East edge of CPP State -> United Hubs of Git (state)
  for (const id of ['kernel-harbour', 'omchester']) {
    assert.deepEqual(getNeighbour(id, 'E'), {
      type: 'state',
      id: 'united-hubs-of-git',
      name: 'United Hubs of Git',
      open: false,
    });
  }
  // South edge of CPP State -> BIHAR (state)
  for (const id of ['darbhanga', 'claude-town', 'omchester']) {
    assert.deepEqual(getNeighbour(id, 'S'), {
      type: 'state',
      id: 'bihar',
      name: 'BIHAR',
      open: false,
    });
  }
});

test('lookups handle unknown ids and prototype keys safely', () => {
  assert.equal(getCity('unknown-town'), null);
  assert.equal(getCity('__proto__'), null);
  assert.equal(getState('constructor'), null);
  assert.equal(getCountry('toString'), null);
  assert.equal(getNeighbour('claude-town', 'NW'), null);
  assert.equal(getNeighbour('__proto__', 'N'), null);
});
