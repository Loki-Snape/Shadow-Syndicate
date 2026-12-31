const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MAX_PLAYER_HOUSES,
  HOME_HOUSE,
  ORDINARY_HOUSES,
  AI_HOUSES,
  FIXED_HOUSES,
  mapPlayerHouses,
  buildResidentialLocations,
  getResidentialLocation,
  truncateMapLabel,
  houseMapLabel,
} = require('../game/world/residential');

test('has 5 ordinary houses with required fields and distinct names and blurbs', () => {
  assert.equal(ORDINARY_HOUSES.length, 5);
  assert.deepEqual(
    ORDINARY_HOUSES.map((h) => h.id),
    ['house-1', 'house-2', 'house-3', 'house-4', 'house-5']
  );
  assert.equal(new Set(ORDINARY_HOUSES.map((h) => h.name)).size, 5);
  assert.equal(new Set(ORDINARY_HOUSES.map((h) => h.blurb)).size, 5);

  for (const house of ORDINARY_HOUSES) {
    assert.equal(house.kind, 'house');
    assert.equal(house.game, 'Pin Tumbler');
    assert.equal(house.engine, 'CODE');
    assert.equal(house.difficulty, 'Easy');
    assert.equal(house.status, 'planned');
    assert.equal(house.href, null);
  }
});

test('has 5 AI houses marked with [AI], status soon, and DUEL engine', () => {
  assert.equal(AI_HOUSES.length, 5);
  assert.deepEqual(
    AI_HOUSES.map((h) => h.id),
    ['ai-1', 'ai-2', 'ai-3', 'ai-4', 'ai-5']
  );
  assert.equal(new Set(AI_HOUSES.map((h) => h.name)).size, 5);
  assert.equal(new Set(AI_HOUSES.map((h) => h.blurb)).size, 5);

  for (const house of AI_HOUSES) {
    assert.equal(house.kind, 'ai-house');
    assert.equal(house.name.endsWith('[AI]'), true, `${house.id} name must end with [AI]`);
    assert.equal(house.game, 'Break-In');
    assert.equal(house.engine, 'DUEL');
    assert.equal(house.status, 'soon');
    assert.equal(house.href, null);
  }
});

test('mapPlayerHouses includes current user as Your House, caps at 75, and outputs no extra fields', () => {
  const rows = [];
  for (let i = 1; i <= 90; i += 1) {
    rows.push({
      id: i,
      username: `runner_${i}`,
      email: `runner_${i}@example.com`,
      password_hash: 'secret-hash',
      credits: 9999,
      extra_field: 'leak',
    });
  }

  const mapped = mapPlayerHouses(rows, 5);
  assert.equal(MAX_PLAYER_HOUSES, 75);
  assert.equal(mapped.length, 75);
  assert.equal(mapped[0].id, 'player-1');
  assert.equal(mapped[0].name, 'runner_1');
  assert.equal(mapped[3].id, 'player-4');
  assert.equal(mapped[4].id, 'home');
  assert.equal(mapped[4].name, 'Your House');
  assert.equal(mapped[4].kind, 'home');
  assert.equal(mapped[5].id, 'player-6');

  const expectedKeys = [
    'blurb',
    'difficulty',
    'engine',
    'game',
    'href',
    'id',
    'kind',
    'name',
    'status',
  ];
  for (const house of mapped) {
    assert.deepEqual(Object.keys(house).sort(), expectedKeys);
    assert.equal('email' in house, false);
    assert.equal('password_hash' in house, false);
    assert.equal('credits' in house, false);
    assert.equal('extra_field' in house, false);
  }
});

test('mapPlayerHouses appends signed-in user beyond first 75 without moving anyone', () => {
  const rows = [];
  for (let i = 1; i <= 85; i += 1) {
    rows.push({ id: i, username: `runner_${i}` });
  }

  const mapped = mapPlayerHouses(rows, 82);
  assert.equal(mapped.length, 76);
  assert.equal(mapped[0].id, 'player-1');
  assert.equal(mapped[74].id, 'player-75');
  assert.equal(mapped[75].id, 'home');
  assert.equal(mapped[75].name, 'Your House');
  assert.equal(mapped[75].kind, 'home');
});

test('mapPlayerHouses handles string currentUserId and invalid rows safely', () => {
  const rows = [
    null,
    { id: 0, username: 'bad_zero' },
    { id: -2, username: 'bad_neg' },
    { id: 10, username: '' },
    { id: 11, username: 'current_user' },
    { id: 12, username: 'other_user', email: 'hidden@example.com' },
  ];

  const mapped = mapPlayerHouses(rows, '11');
  assert.equal(mapped.length, 2);
  assert.equal(mapped[0].id, 'home');
  assert.equal(mapped[0].name, 'Your House');
  assert.equal(mapped[1].id, 'player-12');
  assert.equal(mapped[1].name, 'other_user');
  assert.deepEqual(mapPlayerHouses(null, 1), []);
});

test('buildResidentialLocations returns 10 fixed houses then players with no extra home entry', () => {
  const list = buildResidentialLocations(
    [
      { id: 1, username: 'self' },
      { id: 2, username: 'alice' },
      { id: 3, username: 'bob' },
    ],
    1
  );

  assert.equal(FIXED_HOUSES.length, 10);
  assert.deepEqual(
    list.slice(0, 5).map((h) => h.id),
    ['house-1', 'house-2', 'house-3', 'house-4', 'house-5']
  );
  assert.deepEqual(
    list.slice(5, 10).map((h) => h.id),
    ['ai-1', 'ai-2', 'ai-3', 'ai-4', 'ai-5']
  );
  assert.deepEqual(
    list.slice(10).map((h) => h.id),
    [HOME_HOUSE.id, 'player-2', 'player-3']
  );
});

test('getResidentialLocation resolves static houses only', () => {
  assert.equal(getResidentialLocation('home').id, 'home');
  assert.equal(getResidentialLocation('house-1').id, 'house-1');
  assert.equal(getResidentialLocation('ai-5').id, 'ai-5');
  assert.equal(getResidentialLocation('player-1'), null);
  assert.equal(getResidentialLocation('__proto__'), null);
  assert.equal(getResidentialLocation('nope'), null);
});

test('truncateMapLabel truncates labels longer than 16 characters', () => {
  assert.equal(truncateMapLabel('Your House'), 'Your House');
  assert.equal(truncateMapLabel('1234567890123456'), '1234567890123456');
  assert.equal(truncateMapLabel('12345678901234567'), '123456789012345…');
  assert.equal(truncateMapLabel('12345678901234567').length, 16);
  assert.equal(truncateMapLabel('VeryLongPlayerName123').length, 16);
});

test('houseMapLabel drops [AI] suffix on map only and keeps full names on others', () => {
  assert.equal(houseMapLabel({ kind: 'ai-house', name: 'Rook Loft [AI]' }), 'Rook Loft');
  assert.equal(
    houseMapLabel({ kind: 'ai-house', name: 'Very Long AI House Name [AI]' }),
    'Very Long AI Ho…'
  );
  assert.equal(
    houseMapLabel({ kind: 'player-house', name: 'PlayerOne [AI]' }),
    'PlayerOne [AI]'
  );
  assert.equal(houseMapLabel({ kind: 'home', name: 'Your House' }), 'Your House');
});
