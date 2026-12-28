const test = require('node:test');
const assert = require('node:assert/strict');
const { RECRUIT_COST } = require('../config/game');
const { heistRewards, recruitPrice } = require('../game/economy');

test('heistRewards returns credits equal to loot and floored reputation per 100', () => {
  assert.deepEqual(heistRewards(0), { credits: 0, reputation: 0 });
  assert.deepEqual(heistRewards(99), { credits: 99, reputation: 0 });
  assert.deepEqual(heistRewards(100), { credits: 100, reputation: 1 });
  assert.deepEqual(heistRewards(350), { credits: 350, reputation: 3 });
  assert.deepEqual(heistRewards('650'), { credits: 650, reputation: 6 });
});

test('heistRewards throws on invalid loot', () => {
  assert.throws(() => heistRewards(-1), TypeError);
  assert.throws(() => heistRewards(NaN), TypeError);
  assert.throws(() => heistRewards(Infinity), TypeError);
  assert.throws(() => heistRewards('nope'), TypeError);
});

test('recruitPrice is 0 only when usableAgents is 0 and credits < RECRUIT_COST', () => {
  assert.equal(recruitPrice({ usableAgents: 0, credits: 0 }), 0);
  assert.equal(recruitPrice({ usableAgents: 0, credits: RECRUIT_COST - 1 }), 0);
  assert.equal(recruitPrice({ usableAgents: 0, credits: '499.99' }), 0);

  assert.equal(recruitPrice({ usableAgents: 0, credits: RECRUIT_COST }), RECRUIT_COST);
  assert.equal(recruitPrice({ usableAgents: 0, credits: '500.00' }), RECRUIT_COST);
  assert.equal(recruitPrice({ usableAgents: 0, credits: '1500.00' }), RECRUIT_COST);

  assert.equal(recruitPrice({ usableAgents: 1, credits: 0 }), RECRUIT_COST);
  assert.equal(recruitPrice({ usableAgents: 2, credits: '100' }), RECRUIT_COST);
});

test('recruitPrice throws on invalid inputs', () => {
  assert.throws(() => recruitPrice({ usableAgents: -1, credits: 0 }), TypeError);
  assert.throws(() => recruitPrice({ usableAgents: NaN, credits: 0 }), TypeError);
  assert.throws(() => recruitPrice({ usableAgents: 0, credits: NaN }), TypeError);
  assert.throws(() => recruitPrice({ usableAgents: 0, credits: 'abc' }), TypeError);
});
