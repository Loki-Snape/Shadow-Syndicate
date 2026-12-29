const crypto = require('crypto');
const { difficultyBonus } = require('../rules');

const SYMBOLS = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];

const ROOM_SETTINGS = {
  relay: { length: 4, symbolCount: 6, baseAttempts: 7 },
  servers: { length: 4, symbolCount: 7, baseAttempts: 7 },
  vault: { length: 5, symbolCount: 7, baseAttempts: 8 },
};

function assertFiniteNumber(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${name} must be a finite number`);
  }
}

function createCodeBreaker({ roomId, stat, difficulty, alarm = 0, randomInt = crypto.randomInt }) {
  if (typeof roomId !== 'string' || !Object.prototype.hasOwnProperty.call(ROOM_SETTINGS, roomId)) {
    throw new Error(`Unknown code breaker room: ${roomId}`);
  }

  assertFiniteNumber(stat, 'stat');
  assertFiniteNumber(difficulty, 'difficulty');
  assertFiniteNumber(alarm, 'alarm');

  const settings = ROOM_SETTINGS[roomId];
  const symbols = SYMBOLS.slice(0, settings.symbolCount);
  const pool = [...symbols];
  const secret = [];

  for (let i = 0; i < settings.length; i++) {
    const index = randomInt(0, pool.length);
    secret.push(pool[index]);
    pool.splice(index, 1);
  }

  const margin = stat - (difficulty + difficultyBonus(alarm));
  const rawAttempts = settings.baseAttempts + Math.floor(margin / 3);
  const maxAttempts = Math.min(10, Math.max(4, rawAttempts));

  let revealed = null;
  if (margin >= 5) {
    const position = randomInt(0, settings.length);
    revealed = { position, symbol: secret[position] };
  }

  const state = {
    roomId,
    symbols: [...symbols],
    length: settings.length,
    maxAttempts,
    revealed,
    guesses: [],
    status: 'OPEN',
  };

  return { secret, state };
}

function scoreGuess(secret, guess) {
  let locked = 0;
  const secretCounts = new Map();
  const unmatchedGuess = [];

  for (let i = 0; i < secret.length; i++) {
    if (guess[i] === secret[i]) {
      locked++;
    } else {
      secretCounts.set(secret[i], (secretCounts.get(secret[i]) || 0) + 1);
      unmatchedGuess.push(guess[i]);
    }
  }

  let loose = 0;
  for (const sym of unmatchedGuess) {
    const count = secretCounts.get(sym) || 0;
    if (count > 0) {
      loose++;
      secretCounts.set(sym, count - 1);
    }
  }

  return { locked, loose };
}

function copyGuesses(guesses) {
  return guesses.map((entry) => ({
    guess: [...entry.guess],
    locked: entry.locked,
    loose: entry.loose,
  }));
}

function applyGuess({ secret, state, guess }) {
  if (state.status !== 'OPEN') {
    return { error: 'Code breaker is already closed.' };
  }

  if (!Array.isArray(guess) || guess.length !== state.length) {
    return { error: `Guess must be an array of ${state.length} symbols.` };
  }

  const allowed = new Set(state.symbols);
  for (const sym of guess) {
    if (!allowed.has(sym)) {
      return { error: 'Guess contains an invalid symbol.' };
    }
  }

  if (new Set(guess).size !== guess.length) {
    return { error: 'Guess must not repeat symbols.' };
  }

  const { locked, loose } = scoreGuess(secret, guess);
  const guesses = [
    ...copyGuesses(state.guesses),
    { guess: [...guess], locked, loose },
  ];

  let status = 'OPEN';
  if (locked === state.length) {
    status = 'WON';
  } else if (guesses.length >= state.maxAttempts) {
    status = 'LOST';
  }

  const nextState = {
    roomId: state.roomId,
    symbols: [...state.symbols],
    length: state.length,
    maxAttempts: state.maxAttempts,
    revealed: state.revealed
      ? { position: state.revealed.position, symbol: state.revealed.symbol }
      : null,
    guesses,
    status,
  };

  return { state: nextState };
}

function publicView(state) {
  const guesses = copyGuesses(state.guesses);
  const attemptsLeft = Math.max(0, state.maxAttempts - guesses.length);

  return {
    roomId: state.roomId,
    symbols: [...state.symbols],
    length: state.length,
    maxAttempts: state.maxAttempts,
    revealed: state.revealed
      ? { position: state.revealed.position, symbol: state.revealed.symbol }
      : null,
    guesses,
    status: state.status,
    attemptsLeft,
  };
}

module.exports = {
  SYMBOLS,
  ROOM_SETTINGS,
  createCodeBreaker,
  scoreGuess,
  applyGuess,
  publicView,
};
