const test = require('node:test');
const assert = require('node:assert/strict');
const {
  SYMBOLS,
  createCodeBreaker,
  scoreGuess,
  applyGuess,
  publicView,
} = require('../game/minigames/codebreaker');

test('createCodeBreaker computes attempts and reveal for relay and vault cases', () => {
  const relayGame = createCodeBreaker({
    roomId: 'relay',
    stat: 18,
    difficulty: 11,
    alarm: 0,
    randomInt: (min) => min,
  });
  assert.equal(relayGame.state.maxAttempts, 9);
  assert.deepEqual(relayGame.state.revealed, {
    position: 0,
    symbol: relayGame.secret[0],
  });
  assert.equal(relayGame.state.length, 4);
  assert.deepEqual(relayGame.state.symbols, ['A', 'B', 'C', 'D', 'E', 'F']);
  assert.equal(relayGame.state.status, 'OPEN');
  assert.deepEqual(relayGame.state.guesses, []);

  const vaultCalm = createCodeBreaker({
    roomId: 'vault',
    stat: 8,
    difficulty: 16,
    alarm: 0,
    randomInt: (min) => min,
  });
  assert.equal(vaultCalm.state.maxAttempts, 5);
  assert.equal(vaultCalm.state.revealed, null);
  assert.equal(vaultCalm.state.length, 5);
  assert.deepEqual(vaultCalm.state.symbols, SYMBOLS);

  const vaultHigh = createCodeBreaker({
    roomId: 'vault',
    stat: 8,
    difficulty: 16,
    alarm: 75,
    randomInt: (min) => min,
  });
  assert.equal(vaultHigh.state.maxAttempts, 4);
  assert.equal(vaultHigh.state.revealed, null);
});

test('createCodeBreaker clamps maxAttempts to 4..10 and rejects invalid inputs', () => {
  const highMargin = createCodeBreaker({
    roomId: 'vault',
    stat: 40,
    difficulty: 0,
    alarm: 0,
    randomInt: (min) => min,
  });
  assert.equal(highMargin.state.maxAttempts, 10);
  assert.ok(highMargin.state.revealed);

  assert.throws(
    () => createCodeBreaker({ roomId: 'unknown', stat: 10, difficulty: 10, alarm: 0 }),
    /Unknown code breaker room/
  );
  assert.throws(
    () => createCodeBreaker({ roomId: '__proto__', stat: 10, difficulty: 10, alarm: 0 }),
    /Unknown code breaker room/
  );
  assert.throws(
    () => createCodeBreaker({ roomId: 'constructor', stat: 10, difficulty: 10, alarm: 0 }),
    /Unknown code breaker room/
  );
  assert.throws(
    () => createCodeBreaker({ roomId: 'relay', stat: NaN, difficulty: 10, alarm: 0 }),
    TypeError
  );
  assert.throws(
    () => createCodeBreaker({ roomId: 'relay', stat: 10, difficulty: Infinity, alarm: 0 }),
    TypeError
  );
  assert.throws(
    () => createCodeBreaker({ roomId: 'relay', stat: 10, difficulty: 10, alarm: NaN }),
    TypeError
  );
});

test('createCodeBreaker picks unique symbols from the room symbol pool', () => {
  const relay = createCodeBreaker({
    roomId: 'relay',
    stat: 10,
    difficulty: 10,
    alarm: 0,
  });
  assert.equal(relay.secret.length, 4);
  assert.equal(new Set(relay.secret).size, 4);
  for (const sym of relay.secret) {
    assert.ok(SYMBOLS.slice(0, 6).includes(sym));
  }

  const servers = createCodeBreaker({
    roomId: 'servers',
    stat: 10,
    difficulty: 10,
    alarm: 0,
  });
  assert.equal(servers.secret.length, 4);
  assert.equal(new Set(servers.secret).size, 4);
  for (const sym of servers.secret) {
    assert.ok(SYMBOLS.includes(sym));
  }

  const vault = createCodeBreaker({
    roomId: 'vault',
    stat: 10,
    difficulty: 10,
    alarm: 0,
  });
  assert.equal(vault.secret.length, 5);
  assert.equal(new Set(vault.secret).size, 5);
  for (const sym of vault.secret) {
    assert.ok(SYMBOLS.includes(sym));
  }
});

test('scoreGuess counts locked and loose symbols accurately', () => {
  assert.deepEqual(scoreGuess(['A', 'B', 'C', 'D'], ['A', 'B', 'C', 'D']), { locked: 4, loose: 0 });
  assert.deepEqual(scoreGuess(['A', 'B', 'C', 'D'], ['D', 'C', 'B', 'A']), { locked: 0, loose: 4 });
  assert.deepEqual(scoreGuess(['A', 'B', 'C', 'D'], ['A', 'C', 'E', 'F']), { locked: 1, loose: 1 });
  assert.deepEqual(scoreGuess(['A', 'B', 'C', 'D'], ['E', 'F', 'G', 'X']), { locked: 0, loose: 0 });
});

test('applyGuess handles winning a game', () => {
  const secret = ['A', 'B', 'C', 'D'];
  const { state } = createCodeBreaker({
    roomId: 'relay',
    stat: 18,
    difficulty: 11,
    alarm: 0,
    randomInt: (min) => min,
  });

  const first = applyGuess({ secret, state, guess: ['A', 'C', 'E', 'F'] });
  assert.equal(first.error, undefined);
  assert.equal(first.state.status, 'OPEN');
  assert.deepEqual(first.state.guesses[0], {
    guess: ['A', 'C', 'E', 'F'],
    locked: 1,
    loose: 1,
  });

  const win = applyGuess({ secret, state: first.state, guess: ['A', 'B', 'C', 'D'] });
  assert.equal(win.error, undefined);
  assert.equal(win.state.status, 'WON');
  assert.equal(win.state.guesses.length, 2);
  assert.equal(publicView(win.state).attemptsLeft, 7);

  const afterWin = applyGuess({ secret, state: win.state, guess: ['A', 'B', 'C', 'D'] });
  assert.ok(afterWin.error);
});

test('applyGuess handles losing when attempts run out', () => {
  const secret = ['A', 'B', 'C', 'D', 'E'];
  const { state: initial } = createCodeBreaker({
    roomId: 'vault',
    stat: 8,
    difficulty: 16,
    alarm: 75,
    randomInt: (min) => min,
  });
  assert.equal(initial.maxAttempts, 4);

  let state = initial;
  for (let i = 0; i < 3; i++) {
    const step = applyGuess({ secret, state, guess: ['E', 'D', 'C', 'B', 'A'] });
    assert.equal(step.state.status, 'OPEN');
    state = step.state;
  }

  const final = applyGuess({ secret, state, guess: ['G', 'F', 'E', 'D', 'C'] });
  assert.equal(final.state.status, 'LOST');
  assert.equal(final.state.guesses.length, 4);
  assert.equal(publicView(final.state).attemptsLeft, 0);

  const afterLoss = applyGuess({ secret, state: final.state, guess: secret });
  assert.ok(afterLoss.error);
});

test('applyGuess rejects invalid guesses without using an attempt', () => {
  const secret = ['A', 'B', 'C', 'D'];
  const { state } = createCodeBreaker({
    roomId: 'relay',
    stat: 10,
    difficulty: 10,
    alarm: 0,
    randomInt: (min) => min,
  });

  assert.ok(applyGuess({ secret, state, guess: 'ABCD' }).error);
  assert.ok(applyGuess({ secret, state, guess: ['A', 'B', 'C'] }).error);
  assert.ok(applyGuess({ secret, state, guess: ['A', 'B', 'C', 'G'] }).error);
  assert.ok(applyGuess({ secret, state, guess: ['A', 'A', 'B', 'C'] }).error);

  assert.equal(state.guesses.length, 0);
  assert.equal(state.status, 'OPEN');
});

test('applyGuess does not mutate secret, state, or guess inputs', () => {
  const secret = ['A', 'B', 'C', 'D'];
  const { state } = createCodeBreaker({
    roomId: 'relay',
    stat: 18,
    difficulty: 11,
    alarm: 0,
    randomInt: (min) => min,
  });
  const guess = ['B', 'A', 'E', 'F'];

  const secretSnap = JSON.stringify(secret);
  const stateSnap = JSON.stringify(state);
  const guessSnap = JSON.stringify(guess);

  const res = applyGuess({ secret, state, guess });
  res.state.symbols.push('Z');
  res.state.revealed.symbol = 'Z';
  res.state.guesses[0].guess.push('Z');
  guess.push('Z');

  assert.equal(JSON.stringify(secret), secretSnap);
  assert.equal(JSON.stringify(state), stateSnap);
  assert.notEqual(res.state.guesses[0].guess[0], undefined);
  assert.equal(JSON.stringify(res.state.guesses[0].guess), '["B","A","E","F","Z"]');
  assert.notEqual(JSON.stringify(guess), guessSnap);
});

test('publicView returns deep copy with attemptsLeft and hides secret', () => {
  const { secret, state } = createCodeBreaker({
    roomId: 'relay',
    stat: 18,
    difficulty: 11,
    alarm: 0,
    randomInt: (min) => min,
  });
  const polluted = { ...state, secret, extraField: 'should-not-leak' };

  const view = publicView(polluted);
  assert.equal('secret' in view, false);
  assert.equal('extraField' in view, false);
  assert.equal(view.attemptsLeft, view.maxAttempts);
  assert.deepEqual(Object.keys(view).sort(), [
    'attemptsLeft',
    'guesses',
    'length',
    'maxAttempts',
    'revealed',
    'roomId',
    'status',
    'symbols',
  ]);

  view.symbols.push('Z');
  view.revealed.symbol = 'Z';
  assert.equal(state.symbols.includes('Z'), false);
  assert.notEqual(state.revealed.symbol, 'Z');
});
