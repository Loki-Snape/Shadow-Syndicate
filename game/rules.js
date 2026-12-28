const CLASS_STATS = {
  Netrunner: { hack: 18, stealth: 12, combat: 6 },
  Enforcer: { hack: 8, stealth: 6, combat: 20 },
  Decryptor: { hack: 16, stealth: 10, combat: 8 },
};

function assertFiniteNumber(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${name} must be a finite number`);
  }
}

function resolveStats(agent) {
  if (!agent || !Object.prototype.hasOwnProperty.call(CLASS_STATS, agent.class)) {
    throw new Error(`Unknown agent class: ${agent ? agent.class : agent}`);
  }

  if (agent.stealth_stat === 10 && agent.combat_stat === 10) {
    return { ...CLASS_STATS[agent.class] };
  }

  return {
    hack: agent.hack_stat,
    stealth: agent.stealth_stat,
    combat: agent.combat_stat,
  };
}

function alarmStage(alarm) {
  if (alarm >= 100) return 'lockdown';
  if (alarm >= 75) return 'high';
  if (alarm >= 40) return 'alert';
  return 'calm';
}

function difficultyBonus(alarm) {
  if (alarm >= 75) return 5;
  if (alarm >= 40) return 2;
  return 0;
}

function calculateOdds(stat, difficulty, alarm = 0) {
  assertFiniteNumber(stat, 'stat');
  assertFiniteNumber(difficulty, 'difficulty');
  assertFiniteNumber(alarm, 'alarm');

  const raw = 50 + 3 * (stat - (difficulty + difficultyBonus(alarm)));
  return Math.min(95, Math.max(10, raw));
}

function nextAlarm(alarm, success) {
  assertFiniteNumber(alarm, 'alarm');

  const increase = success ? 5 : 25;
  return Math.min(100, alarm + increase);
}

function rollSuccess(odds, rng = Math.random) {
  return rng() * 100 < odds;
}

function resolveMove({ stat, difficulty, alarm, rng }) {
  const odds = calculateOdds(stat, difficulty, alarm);
  const success = rollSuccess(odds, rng);
  const updatedAlarm = nextAlarm(alarm, success);
  const stage = alarmStage(updatedAlarm);
  const lockdown = updatedAlarm >= 100;
  const injured = !success && updatedAlarm >= 75 && updatedAlarm <= 99;

  return {
    odds,
    success,
    alarm: updatedAlarm,
    stage,
    injured,
    lockdown,
  };
}

module.exports = {
  CLASS_STATS,
  resolveStats,
  alarmStage,
  difficultyBonus,
  calculateOdds,
  nextAlarm,
  rollSuccess,
  resolveMove,
};
