const { RECRUIT_COST } = require('../config/game');

function heistRewards(loot) {
  const amount = Number(loot);
  if (!Number.isFinite(amount) || amount < 0) {
    throw new TypeError('loot must be a non-negative finite number');
  }

  return {
    credits: amount,
    reputation: Math.floor(amount / 100),
  };
}

function recruitPrice({ usableAgents, credits }) {
  const agentCount = Number(usableAgents);
  const balance = Number(credits);

  if (!Number.isFinite(agentCount) || agentCount < 0) {
    throw new TypeError('usableAgents must be a non-negative finite number');
  }
  if (!Number.isFinite(balance)) {
    throw new TypeError('credits must be a finite number');
  }

  if (agentCount === 0 && balance < RECRUIT_COST) {
    return 0;
  }

  return RECRUIT_COST;
}

module.exports = {
  heistRewards,
  recruitPrice,
};
