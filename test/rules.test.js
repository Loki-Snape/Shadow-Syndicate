const test = require('node:test');
const assert = require('node:assert/strict');
const {
  CLASS_STATS,
  resolveStats,
  alarmStage,
  difficultyBonus,
  calculateOdds,
  nextAlarm,
  rollSuccess,
  resolveMove,
} = require('../game/rules');

test('calculateOdds computes expected values and clamps to 10..95', () => {
  assert.equal(calculateOdds(18, 16), 56);
  assert.equal(calculateOdds(18, 16, 40), 50);
  assert.equal(calculateOdds(18, 16, 75), 41);
  assert.equal(calculateOdds(40, 0), 95);
  assert.equal(calculateOdds(0, 40), 10);
});

test('calculateOdds and nextAlarm throw on non-finite numeric input', () => {
  assert.throws(() => calculateOdds(NaN, 10, 0));
  assert.throws(() => calculateOdds(10, Infinity, 0));
  assert.throws(() => calculateOdds(10, 10, -Infinity));
  assert.throws(() => calculateOdds('10', 10, 0));
  assert.throws(() => nextAlarm(NaN, true));
  assert.throws(() => nextAlarm(Infinity, false));
  assert.throws(() => nextAlarm('10', true));
});

test('alarmStage handles boundaries 39/40, 74/75, 99/100', () => {
  assert.equal(alarmStage(39), 'calm');
  assert.equal(alarmStage(40), 'alert');
  assert.equal(alarmStage(74), 'alert');
  assert.equal(alarmStage(75), 'high');
  assert.equal(alarmStage(99), 'high');
  assert.equal(alarmStage(100), 'lockdown');
});

test('difficultyBonus matches alarm stages and is not cumulative', () => {
  assert.equal(difficultyBonus(39), 0);
  assert.equal(difficultyBonus(40), 2);
  assert.equal(difficultyBonus(74), 2);
  assert.equal(difficultyBonus(75), 5);
  assert.equal(difficultyBonus(100), 5);
});

test('nextAlarm increases by 5 on success, 25 on failure, capped at 100', () => {
  assert.equal(nextAlarm(0, true), 5);
  assert.equal(nextAlarm(0, false), 25);
  assert.equal(nextAlarm(90, false), 100);
});

test('rollSuccess returns true just below odds and false at exact odds', () => {
  assert.equal(rollSuccess(56, () => 0.5599), true);
  assert.equal(rollSuccess(56, () => 0.56), false);
});

test('resolveMove handles success to alert, failure to high/injured, and failure to lockdown', () => {
  const successResult = resolveMove({
    stat: 18,
    difficulty: 16,
    alarm: 35,
    rng: () => 0.55,
  });
  assert.deepEqual(successResult, {
    odds: 56,
    success: true,
    alarm: 40,
    stage: 'alert',
    injured: false,
    lockdown: false,
  });

  const injuredResult = resolveMove({
    stat: 18,
    difficulty: 16,
    alarm: 55,
    rng: () => 0.50,
  });
  assert.deepEqual(injuredResult, {
    odds: 50,
    success: false,
    alarm: 80,
    stage: 'high',
    injured: true,
    lockdown: false,
  });

  const lockdownResult = resolveMove({
    stat: 18,
    difficulty: 16,
    alarm: 90,
    rng: () => 0.99,
  });
  assert.deepEqual(lockdownResult, {
    odds: 41,
    success: false,
    alarm: 100,
    stage: 'lockdown',
    injured: false,
    lockdown: true,
  });
});

test('resolveStats returns CLASS_STATS copy for legacy agents, preserves non-legacy, throws on unknown class', () => {
  for (const className of ['Netrunner', 'Enforcer', 'Decryptor']) {
    const resolved = resolveStats({
      class: className,
      hack_stat: 25,
      stealth_stat: 10,
      combat_stat: 10,
    });
    assert.deepEqual(resolved, CLASS_STATS[className]);
    assert.notEqual(resolved, CLASS_STATS[className]);
  }

  const customAgent = resolveStats({
    class: 'Netrunner',
    hack_stat: 22,
    stealth_stat: 14,
    combat_stat: 9,
  });
  assert.deepEqual(customAgent, { hack: 22, stealth: 14, combat: 9 });

  assert.throws(() =>
    resolveStats({
      class: 'UnknownClass',
      hack_stat: 10,
      stealth_stat: 10,
      combat_stat: 10,
    })
  );
});
