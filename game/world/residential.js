const MAX_PLAYER_HOUSES = 75;
const MAX_MAP_LABEL_LENGTH = 16;

const HOME_HOUSE = {
  id: 'home',
  name: 'Your House',
  kind: 'home',
  game: 'Home Base',
  engine: null,
  difficulty: 'Safe',
  status: 'planned',
  href: null,
  blurb: 'A low-profile safehouse where your crew lays low between jobs.',
};

const ORDINARY_HOUSES = [
  {
    id: 'house-1',
    name: 'Maple Cottage',
    kind: 'house',
    game: 'Pin Tumbler',
    engine: 'CODE',
    difficulty: 'Easy',
    status: 'planned',
    href: null,
    blurb: 'A faded clapboard home with a rusted padlock on the back porch.',
  },
  {
    id: 'house-2',
    name: 'Pine Bungalow',
    kind: 'house',
    game: 'Pin Tumbler',
    engine: 'CODE',
    difficulty: 'Easy',
    status: 'planned',
    href: null,
    blurb: 'A single-story house tucked behind overgrown hedges and a noisy gate.',
  },
  {
    id: 'house-3',
    name: 'Oak Duplex',
    kind: 'house',
    game: 'Pin Tumbler',
    engine: 'CODE',
    difficulty: 'Easy',
    status: 'planned',
    href: null,
    blurb: 'Shared hallway, thin walls, and a spare key hidden under the doormat.',
  },
  {
    id: 'house-4',
    name: 'Cedar Townhome',
    kind: 'house',
    game: 'Pin Tumbler',
    engine: 'CODE',
    difficulty: 'Easy',
    status: 'planned',
    href: null,
    blurb: 'A narrow brick row house with an aging alarm box by the front steps.',
  },
  {
    id: 'house-5',
    name: 'Elm Ranch',
    kind: 'house',
    game: 'Pin Tumbler',
    engine: 'CODE',
    difficulty: 'Easy',
    status: 'planned',
    href: null,
    blurb: 'A quiet corner lot where the porch light stays on past midnight.',
  },
];

const AI_HOUSES = [
  {
    id: 'ai-1',
    name: 'Rook Loft [AI]',
    kind: 'ai-house',
    game: 'Break-In',
    engine: 'DUEL',
    difficulty: 'Medium',
    status: 'soon',
    href: null,
    blurb: 'An automated safehouse defended by a bot-controlled crew.',
  },
  {
    id: 'ai-2',
    name: 'Cipher Flat [AI]',
    kind: 'ai-house',
    game: 'Break-In',
    engine: 'DUEL',
    difficulty: 'Medium',
    status: 'soon',
    href: null,
    blurb: 'Reinforced shutters and scripted patrols guard this AI-run stash house.',
  },
  {
    id: 'ai-3',
    name: 'Viper Den [AI]',
    kind: 'ai-house',
    game: 'Break-In',
    engine: 'DUEL',
    difficulty: 'Hard',
    status: 'soon',
    href: null,
    blurb: 'An AI syndicate cell wired with motion sensors and quick-response locks.',
  },
  {
    id: 'ai-4',
    name: 'Iron Keep [AI]',
    kind: 'ai-house',
    game: 'Break-In',
    engine: 'DUEL',
    difficulty: 'Hard',
    status: 'soon',
    href: null,
    blurb: 'Heavy doors and tireless synthetic sentries guard a rotating vault.',
  },
  {
    id: 'ai-5',
    name: 'Ghost Manor [AI]',
    kind: 'ai-house',
    game: 'Break-In',
    engine: 'DUEL',
    difficulty: 'Very hard',
    status: 'soon',
    href: null,
    blurb: 'A dark hillside residence held by a coordinated AI crew.',
  },
];

const FIXED_HOUSES = [...ORDINARY_HOUSES, ...AI_HOUSES];
const STATIC_RESIDENTIAL = [HOME_HOUSE, ...ORDINARY_HOUSES, ...AI_HOUSES];

function formatPlayerHouse(row, isOwn) {
  if (isOwn) {
    return {
      ...HOME_HOUSE,
    };
  }
  const userId = Number(row.id);
  return {
    id: `player-${userId}`,
    name: row.username,
    kind: 'player-house',
    game: 'Break-In',
    engine: 'DUEL',
    difficulty: 'Varies',
    status: 'soon',
    href: null,
    blurb: 'Another registered player’s residence in Claude Town.',
  };
}

function mapPlayerHouses(rows, currentUserId) {
  if (!Array.isArray(rows)) {
    return [];
  }

  const hasCurrentUser =
    currentUserId !== null &&
    currentUserId !== undefined &&
    currentUserId !== '' &&
    Number.isFinite(Number(currentUserId));
  const currentId = hasCurrentUser ? Number(currentUserId) : null;

  const houses = [];
  let includedCurrent = false;
  let extraCurrentRow = null;

  for (const row of rows) {
    if (!row || typeof row !== 'object') {
      continue;
    }

    const userId = Number(row.id);
    if (!Number.isInteger(userId) || userId <= 0) {
      continue;
    }
    if (typeof row.username !== 'string' || row.username.trim().length === 0) {
      continue;
    }

    const isOwn = currentId !== null && userId === currentId;

    if (houses.length < MAX_PLAYER_HOUSES) {
      if (isOwn) includedCurrent = true;
      houses.push(formatPlayerHouse(row, isOwn));
    } else if (isOwn && !includedCurrent && !extraCurrentRow) {
      // Signed-in user beyond the first 75: keep them without shifting anyone
      extraCurrentRow = row;
    }
  }

  if (extraCurrentRow) {
    houses.push(formatPlayerHouse(extraCurrentRow, true));
  }

  return houses;
}

function buildResidentialLocations(playerRows, currentUserId) {
  return [...FIXED_HOUSES, ...mapPlayerHouses(playerRows, currentUserId)];
}

function getResidentialLocation(id) {
  if (typeof id !== 'string') {
    return null;
  }
  return STATIC_RESIDENTIAL.find((loc) => loc.id === id) || null;
}

function truncateMapLabel(name, maxLength = MAX_MAP_LABEL_LENGTH) {
  const str = typeof name === 'string' ? name : '';
  if (str.length <= maxLength) {
    return str;
  }
  return `${str.slice(0, maxLength - 1)}…`;
}

function houseMapLabel(loc, maxLength = MAX_MAP_LABEL_LENGTH) {
  const rawName = loc && typeof loc.name === 'string' ? loc.name : '';
  const displayName =
    loc && loc.kind === 'ai-house'
      ? rawName.replace(/\s*\[AI\]\s*$/, '')
      : rawName;
  return truncateMapLabel(displayName, maxLength);
}

module.exports = {
  MAX_PLAYER_HOUSES,
  MAX_MAP_LABEL_LENGTH,
  HOME_HOUSE,
  ORDINARY_HOUSES,
  AI_HOUSES,
  FIXED_HOUSES,
  STATIC_RESIDENTIAL,
  mapPlayerHouses,
  buildResidentialLocations,
  getResidentialLocation,
  truncateMapLabel,
  houseMapLabel,
};
