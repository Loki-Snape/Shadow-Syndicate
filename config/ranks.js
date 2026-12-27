function getRank(reputation) {
  const rep = Number(reputation) || 0;
  if (rep >= 310) return 'Neo-Veridia Phantom';
  if (rep >= 160) return 'Syndicate Legend';
  if (rep >= 60) return 'Net Master';
  if (rep >= 10) return 'Rising Shadow';
  return 'Novice Operator';
}

module.exports = { getRank };
