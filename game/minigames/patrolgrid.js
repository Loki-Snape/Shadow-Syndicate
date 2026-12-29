const crypto = require('crypto');
const { difficultyBonus } = require('../rules');

const FACING_DELTAS = {
  up: { dx: 0, dy: -1 },
  down: { dx: 0, dy: 1 },
  left: { dx: -1, dy: 0 },
  right: { dx: 1, dy: 0 },
};

const ACTION_DELTAS = {
  up: { dx: 0, dy: -1 },
  down: { dx: 0, dy: 1 },
  left: { dx: -1, dy: 0 },
  right: { dx: 1, dy: 0 },
  wait: { dx: 0, dy: 0 },
};

const ROOM_SETTINGS = {
  cameras: {
    width: 6,
    height: 6,
    turnLimit: 16,
    viewRadius: null,
    walls: [
      { x: 1, y: 4 },
      { x: 4, y: 1 },
      { x: 0, y: 2 },
      { x: 5, y: 3 },
    ],
    start: { x: 0, y: 5 },
    exit: { x: 5, y: 0 },
    watchers: [
      {
        id: 'cam-1',
        kind: 'camera',
        range: 2,
        frames: [
          { x: 2, y: 2, facing: 'right' },
          { x: 2, y: 2, facing: 'down' },
          { x: 2, y: 2, facing: 'left' },
          { x: 2, y: 2, facing: 'up' },
        ],
      },
      {
        id: 'cam-2',
        kind: 'camera',
        range: 2,
        frames: [
          { x: 3, y: 3, facing: 'left' },
          { x: 3, y: 3, facing: 'up' },
          { x: 3, y: 3, facing: 'right' },
          { x: 3, y: 3, facing: 'down' },
        ],
      },
      {
        id: 'cam-3',
        kind: 'camera',
        range: 2,
        frames: [
          { x: 4, y: 5, facing: 'up' },
          { x: 4, y: 5, facing: 'left' },
          { x: 4, y: 5, facing: 'right' },
          { x: 4, y: 5, facing: 'left' },
        ],
      },
    ],
  },
  atrium: {
    width: 7,
    height: 7,
    turnLimit: 18,
    viewRadius: null,
    walls: [
      { x: 2, y: 2 },
      { x: 4, y: 2 },
      { x: 2, y: 4 },
      { x: 4, y: 4 },
    ],
    start: { x: 0, y: 6 },
    exit: { x: 6, y: 0 },
    watchers: [
      {
        id: 'guard-1',
        kind: 'guard',
        range: 2,
        frames: [
          { x: 1, y: 1, facing: 'right' },
          { x: 2, y: 1, facing: 'right' },
          { x: 3, y: 1, facing: 'right' },
          { x: 4, y: 1, facing: 'right' },
          { x: 5, y: 1, facing: 'left' },
          { x: 4, y: 1, facing: 'left' },
          { x: 3, y: 1, facing: 'left' },
          { x: 2, y: 1, facing: 'left' },
        ],
      },
      {
        id: 'guard-2',
        kind: 'guard',
        range: 2,
        frames: [
          { x: 3, y: 5, facing: 'right' },
          { x: 4, y: 5, facing: 'right' },
          { x: 5, y: 5, facing: 'up' },
          { x: 5, y: 4, facing: 'up' },
          { x: 5, y: 3, facing: 'down' },
          { x: 5, y: 4, facing: 'down' },
          { x: 5, y: 5, facing: 'left' },
          { x: 4, y: 5, facing: 'left' },
        ],
      },
    ],
  },
  blackbox: {
    width: 7,
    height: 7,
    turnLimit: 20,
    viewRadius: 2,
    walls: [
      { x: 1, y: 3 },
      { x: 3, y: 1 },
      { x: 3, y: 5 },
      { x: 5, y: 3 },
    ],
    start: { x: 0, y: 6 },
    exit: { x: 6, y: 0 },
    watchers: [
      {
        id: 'guard-1',
        kind: 'guard',
        range: 2,
        frames: [
          { x: 1, y: 1, facing: 'down' },
          { x: 1, y: 2, facing: 'right' },
          { x: 2, y: 2, facing: 'right' },
          { x: 3, y: 2, facing: 'up' },
          { x: 2, y: 2, facing: 'left' },
          { x: 1, y: 2, facing: 'up' },
        ],
      },
      {
        id: 'guard-2',
        kind: 'guard',
        range: 2,
        frames: [
          { x: 5, y: 5, facing: 'up' },
          { x: 5, y: 4, facing: 'left' },
          { x: 4, y: 4, facing: 'left' },
          { x: 3, y: 4, facing: 'down' },
          { x: 4, y: 4, facing: 'right' },
          { x: 5, y: 4, facing: 'down' },
        ],
      },
      {
        id: 'guard-3',
        kind: 'guard',
        range: 2,
        frames: [
          { x: 3, y: 3, facing: 'right' },
          { x: 4, y: 3, facing: 'left' },
          { x: 3, y: 3, facing: 'up' },
          { x: 3, y: 2, facing: 'down' },
        ],
      },
    ],
  },
};

function assertFiniteNumber(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${name} must be a finite number`);
  }
}

function coordKey(x, y) {
  return `${x},${y}`;
}

function copyCoords(coords) {
  return coords.map((c) => ({ x: c.x, y: c.y }));
}

function makeWallSet(walls) {
  return new Set(walls.map((w) => coordKey(w.x, w.y)));
}

function computeWatchedTiles(frame, range, wallSet, width, height) {
  const tiles = [{ x: frame.x, y: frame.y }];
  const delta = FACING_DELTAS[frame.facing];

  for (let step = 1; step <= range; step++) {
    const nx = frame.x + delta.dx * step;
    const ny = frame.y + delta.dy * step;

    if (nx < 0 || ny < 0 || nx >= width || ny >= height) {
      break;
    }
    if (wallSet.has(coordKey(nx, ny))) {
      break;
    }

    tiles.push({ x: nx, y: ny });
  }

  return tiles;
}

function buildStateWatchers(secretWatchers, turn, wallSet, width, height, showNextStep) {
  return secretWatchers.map((watcher) => {
    const len = watcher.frames.length;
    const currentIndex = (watcher.phase + turn) % len;
    const nextIndex = (watcher.phase + turn + 1) % len;
    const frame = watcher.frames[currentIndex];
    const nextFrame = watcher.frames[nextIndex];

    return {
      id: watcher.id,
      kind: watcher.kind,
      x: frame.x,
      y: frame.y,
      facing: frame.facing,
      watched: computeWatchedTiles(frame, watcher.range, wallSet, width, height),
      next: showNextStep
        ? { x: nextFrame.x, y: nextFrame.y, facing: nextFrame.facing }
        : null,
    };
  });
}

function createPatrolGrid({ roomId, stat, difficulty, alarm = 0, randomInt = crypto.randomInt }) {
  if (typeof roomId !== 'string' || !Object.prototype.hasOwnProperty.call(ROOM_SETTINGS, roomId)) {
    throw new Error(`Unknown patrol grid room: ${roomId}`);
  }

  assertFiniteNumber(stat, 'stat');
  assertFiniteNumber(difficulty, 'difficulty');
  assertFiniteNumber(alarm, 'alarm');

  const room = ROOM_SETTINGS[roomId];
  const wallSet = makeWallSet(room.walls);
  const margin = stat - (difficulty + difficultyBonus(alarm));
  const allowedSpots = margin >= 3 ? 3 : margin >= -2 ? 2 : 1;
  const showNextStep = margin >= 0;

  const secretWatchers = room.watchers.map((watcher) => ({
    id: watcher.id,
    kind: watcher.kind,
    range: watcher.range,
    frames: watcher.frames.map((f) => ({ x: f.x, y: f.y, facing: f.facing })),
    phase: randomInt(0, watcher.frames.length),
  }));

  const secret = {
    roomId,
    watchers: secretWatchers,
  };

  const state = {
    roomId,
    width: room.width,
    height: room.height,
    walls: copyCoords(room.walls),
    start: { x: room.start.x, y: room.start.y },
    exit: { x: room.exit.x, y: room.exit.y },
    player: { x: room.start.x, y: room.start.y },
    turn: 0,
    turnLimit: room.turnLimit,
    allowedSpots,
    spotted: 0,
    spottedThisTurn: false,
    showNextStep,
    viewRadius: room.viewRadius,
    status: 'OPEN',
    watchers: buildStateWatchers(secretWatchers, 0, wallSet, room.width, room.height, showNextStep),
  };

  return { secret, state };
}

function applyAction({ secret, state, action }) {
  if (state.status !== 'OPEN') {
    return { error: 'Patrol grid is already closed.' };
  }

  if (typeof action !== 'string' || !Object.prototype.hasOwnProperty.call(ACTION_DELTAS, action)) {
    return { error: 'Invalid action.' };
  }

  const delta = ACTION_DELTAS[action];
  const nextPlayer = {
    x: state.player.x + delta.dx,
    y: state.player.y + delta.dy,
  };

  if (
    nextPlayer.x < 0 ||
    nextPlayer.y < 0 ||
    nextPlayer.x >= state.width ||
    nextPlayer.y >= state.height
  ) {
    return { error: 'Cannot move outside the grid.' };
  }

  const wallSet = makeWallSet(state.walls);
  if (wallSet.has(coordKey(nextPlayer.x, nextPlayer.y))) {
    return { error: 'Cannot move into a wall.' };
  }

  const nextTurn = state.turn + 1;
  const reachedExit = nextPlayer.x === state.exit.x && nextPlayer.y === state.exit.y;

  if (reachedExit) {
    const wonState = {
      roomId: state.roomId,
      width: state.width,
      height: state.height,
      walls: copyCoords(state.walls),
      start: { x: state.start.x, y: state.start.y },
      exit: { x: state.exit.x, y: state.exit.y },
      player: nextPlayer,
      turn: nextTurn,
      turnLimit: state.turnLimit,
      allowedSpots: state.allowedSpots,
      spotted: state.spotted,
      spottedThisTurn: false,
      showNextStep: state.showNextStep,
      viewRadius: state.viewRadius,
      status: 'WON',
      watchers: buildStateWatchers(
        secret.watchers,
        state.turn,
        wallSet,
        state.width,
        state.height,
        state.showNextStep
      ),
    };

    return { state: wonState };
  }

  const nextWatchers = buildStateWatchers(
    secret.watchers,
    nextTurn,
    wallSet,
    state.width,
    state.height,
    state.showNextStep
  );

  let spottedThisTurn = false;
  for (let i = 0; i < secret.watchers.length; i++) {
    const secretWatcher = secret.watchers[i];
    const nextWatcher = nextWatchers[i];

    if (nextWatcher.watched.some((tile) => tile.x === nextPlayer.x && tile.y === nextPlayer.y)) {
      spottedThisTurn = true;
      break;
    }

    if (secretWatcher.kind === 'guard') {
      const len = secretWatcher.frames.length;
      const prevFrame = secretWatcher.frames[(secretWatcher.phase + state.turn) % len];
      if (
        prevFrame.x === nextPlayer.x &&
        prevFrame.y === nextPlayer.y &&
        nextWatcher.x === state.player.x &&
        nextWatcher.y === state.player.y
      ) {
        spottedThisTurn = true;
        break;
      }
    }
  }

  const spotted = state.spotted + (spottedThisTurn ? 1 : 0);
  const status = spotted > state.allowedSpots || nextTurn >= state.turnLimit ? 'LOST' : 'OPEN';

  const nextState = {
    roomId: state.roomId,
    width: state.width,
    height: state.height,
    walls: copyCoords(state.walls),
    start: { x: state.start.x, y: state.start.y },
    exit: { x: state.exit.x, y: state.exit.y },
    player: nextPlayer,
    turn: nextTurn,
    turnLimit: state.turnLimit,
    allowedSpots: state.allowedSpots,
    spotted,
    spottedThisTurn,
    showNextStep: state.showNextStep,
    viewRadius: state.viewRadius,
    status,
    watchers: nextWatchers,
  };

  return { state: nextState };
}

function isWithinRadius(a, b, radius) {
  return Math.abs(a.x - b.x) <= radius && Math.abs(a.y - b.y) <= radius;
}

function publicView(state) {
  const player = { x: state.player.x, y: state.player.y };
  const hasRadius = typeof state.viewRadius === 'number' && Number.isFinite(state.viewRadius);
  const showNextStep = Boolean(state.showNextStep);

  const watchers = state.watchers
    .filter((watcher) => !hasRadius || isWithinRadius(watcher, player, state.viewRadius))
    .map((watcher) => ({
      id: watcher.id,
      kind: watcher.kind,
      x: watcher.x,
      y: watcher.y,
      facing: watcher.facing,
      watched: watcher.watched
        .filter((tile) => !hasRadius || isWithinRadius(tile, player, state.viewRadius))
        .map((tile) => ({ x: tile.x, y: tile.y })),
      next: showNextStep && watcher.next
        ? { x: watcher.next.x, y: watcher.next.y, facing: watcher.next.facing }
        : null,
    }));

  return {
    roomId: state.roomId,
    width: state.width,
    height: state.height,
    walls: copyCoords(state.walls),
    start: { x: state.start.x, y: state.start.y },
    exit: { x: state.exit.x, y: state.exit.y },
    player,
    turn: state.turn,
    turnLimit: state.turnLimit,
    turnsLeft: Math.max(0, state.turnLimit - state.turn),
    allowedSpots: state.allowedSpots,
    spotted: state.spotted,
    spottedThisTurn: state.spottedThisTurn,
    showNextStep,
    viewRadius: state.viewRadius,
    status: state.status,
    watchers,
  };
}

module.exports = {
  ROOM_SETTINGS,
  createPatrolGrid,
  applyAction,
  publicView,
};
