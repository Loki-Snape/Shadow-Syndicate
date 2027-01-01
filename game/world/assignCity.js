const { CITY_CAPACITY } = require('./worldMap');

const FILL_ORDER = [
  'claude-town',
  'gemini-town',
  'anti-gravity-land',
  'darbhanga',
  'omchester',
  'kernel-harbour',
];

function parseCount(raw) {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) {
    return 0;
  }
  return Math.floor(num);
}

function pickHomeCity(countsByCityId) {
  const counts =
    countsByCityId && typeof countsByCityId === 'object' ? countsByCityId : {};

  // First pass: return the first city in fill order below CITY_CAPACITY
  for (const cityId of FILL_ORDER) {
    const raw = Object.prototype.hasOwnProperty.call(counts, cityId)
      ? counts[cityId]
      : 0;
    if (parseCount(raw) < CITY_CAPACITY) {
      return cityId;
    }
  }

  // Fallback when all cities are full: fewest users (ties follow fill order)
  let bestCity = FILL_ORDER[0];
  let bestCount = parseCount(
    Object.prototype.hasOwnProperty.call(counts, bestCity) ? counts[bestCity] : 0
  );

  for (let i = 1; i < FILL_ORDER.length; i += 1) {
    const cityId = FILL_ORDER[i];
    const count = parseCount(
      Object.prototype.hasOwnProperty.call(counts, cityId) ? counts[cityId] : 0
    );
    if (count < bestCount) {
      bestCity = cityId;
      bestCount = count;
    }
  }

  return bestCity;
}

module.exports = {
  FILL_ORDER,
  pickHomeCity,
};
