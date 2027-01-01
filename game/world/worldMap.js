const CITY_CAPACITY = 75;
const DIRECTIONS = ['N', 'E', 'S', 'W'];

const DIR_DELTAS = {
  N: { dr: -1, dc: 0 },
  E: { dr: 0, dc: 1 },
  S: { dr: 1, dc: 0 },
  W: { dr: 0, dc: -1 },
};

const COUNTRIES = [
  { id: 'pern-united', name: 'PERN United', open: true },
  { id: 'jaicity', name: 'Jaicity', open: false },
  { id: 'leetland', name: 'LeetLand', open: false },
];

// PERN United states in a 2x2 grid (row 0 = north, col 0 = west)
const STATES = [
  { id: 'cpp-state', name: 'CPP State', countryId: 'pern-united', row: 0, col: 0, open: true },
  { id: 'united-hubs-of-git', name: 'United Hubs of Git', countryId: 'pern-united', row: 0, col: 1, open: false },
  { id: 'bihar', name: 'BIHAR', countryId: 'pern-united', row: 1, col: 0, open: false },
  { id: 'null-frontier', name: 'Null Frontier', countryId: 'pern-united', row: 1, col: 1, open: false },
];

// Bordering countries where a state sits on the outer edge of PERN United
const STATE_BORDER_COUNTRIES = {
  'cpp-state': {
    N: 'jaicity',
    W: 'leetland',
  },
};

// CPP State cities in a 3x2 grid (3 columns x 2 rows)
// Top row:    Anti Gravity Land | Gemini Town | Kernel Harbour
// Bottom row: Darbhanga         | Claude Town | Omchester
const CITIES = [
  { id: 'anti-gravity-land', name: 'Anti Gravity Land', stateId: 'cpp-state', countryId: 'pern-united', row: 0, col: 0, open: true },
  { id: 'gemini-town', name: 'Gemini Town', stateId: 'cpp-state', countryId: 'pern-united', row: 0, col: 1, open: true },
  { id: 'kernel-harbour', name: 'Kernel Harbour', stateId: 'cpp-state', countryId: 'pern-united', row: 0, col: 2, open: true },
  { id: 'darbhanga', name: 'Darbhanga', stateId: 'cpp-state', countryId: 'pern-united', row: 1, col: 0, open: true },
  { id: 'claude-town', name: 'Claude Town', stateId: 'cpp-state', countryId: 'pern-united', row: 1, col: 1, open: true },
  { id: 'omchester', name: 'Omchester', stateId: 'cpp-state', countryId: 'pern-united', row: 1, col: 2, open: true },
];

function normalizeKey(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ');
}

function getCountry(id) {
  if (typeof id !== 'string') return null;
  return COUNTRIES.find((c) => c.id === id) || null;
}

function getState(id) {
  if (typeof id !== 'string') return null;
  return STATES.find((s) => s.id === id) || null;
}

function getCity(idOrName) {
  if (typeof idOrName !== 'string') return null;
  const trimmed = idOrName.trim();
  if (!trimmed) return null;
  const direct = CITIES.find((c) => c.id === trimmed);
  if (direct) return direct;
  const key = normalizeKey(trimmed);
  return CITIES.find((c) => normalizeKey(c.name) === key || normalizeKey(c.id) === key) || null;
}

function getNeighbour(cityId, direction) {
  if (!Object.prototype.hasOwnProperty.call(DIR_DELTAS, direction)) {
    return null;
  }
  const city = getCity(cityId);
  if (!city) return null;

  const state = getState(city.stateId);
  if (!state) return null;

  const { dr, dc } = DIR_DELTAS[direction];

  // 1. Neighbouring city inside the same state grid
  const adjCity = CITIES.find(
    (c) => c.stateId === city.stateId && c.row === city.row + dr && c.col === city.col + dc
  );
  if (adjCity) {
    return {
      type: 'city',
      id: adjCity.id,
      name: adjCity.name,
      open: Boolean(adjCity.open),
    };
  }

  // 2. Neighbouring state inside the same country grid
  const adjState = STATES.find(
    (s) => s.countryId === state.countryId && s.row === state.row + dr && s.col === state.col + dc
  );
  if (adjState) {
    return {
      type: 'state',
      id: adjState.id,
      name: adjState.name,
      open: false,
    };
  }

  // 3. Bordering country when at the outer edge of the country
  const borders = Object.prototype.hasOwnProperty.call(STATE_BORDER_COUNTRIES, state.id)
    ? STATE_BORDER_COUNTRIES[state.id]
    : null;
  const countryId = borders && Object.prototype.hasOwnProperty.call(borders, direction)
    ? borders[direction]
    : null;
  const adjCountry = countryId ? getCountry(countryId) : null;
  if (adjCountry) {
    return {
      type: 'country',
      id: adjCountry.id,
      name: adjCountry.name,
      open: false,
    };
  }

  return null;
}

module.exports = {
  CITY_CAPACITY,
  DIRECTIONS,
  COUNTRIES,
  STATES,
  CITIES,
  STATE_BORDER_COUNTRIES,
  getCountry,
  getState,
  getCity,
  getNeighbour,
};
