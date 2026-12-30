const test = require('node:test');
const assert = require('node:assert/strict');
const {
  ROOM_SETTINGS,
  createPatrolGrid,
  applyAction,
  publicView,
} = require('../game/minigames/patrolgrid');

function fixedRandom(phases) {
  let i = 0;
  return (min, max) => {
    const val = phases[i++];
    if (val === undefined) return min;
    return Math.min(max - 1, Math.max(min, val));
  };
}

function gcd(a, b) {
  return b === 0 ? a : gcd(b, a % b);
}

function lcm(a, b) {
  return (a / gcd(a, b)) * b;
}

function allPhaseCombinations(room) {
  const combos = [];
  function build(index, current) {
    if (index === room.watchers.length) {
      combos.push([...current]);
      return;
    }
    for (let p = 0; p < room.watchers[index].frames.length; p++) {
      current.push(p);
      build(index + 1, current);
      current.pop();
    }
  }
  build(0, []);
  return combos;
}

function getAllShortestPaths(room) {
  const wallSet = new Set(room.walls.map((w) => `${w.x},${w.y}`));
  const dist = new Map([[`${room.start.x},${room.start.y}`, 0]]);
  const queue = [{ x: room.start.x, y: room.start.y, d: 0 }];
  let shortestLen = Infinity;

  while (queue.length > 0) {
    const cur = queue.shift();
    if (cur.x === room.exit.x && cur.y === room.exit.y) {
      shortestLen = cur.d;
      break;
    }
    for (const [dx, dy, action] of [[0, -1, 'up'], [0, 1, 'down'], [-1, 0, 'left'], [1, 0, 'right']]) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      const key = `${nx},${ny}`;
      if (nx < 0 || ny < 0 || nx >= room.width || ny >= room.height) continue;
      if (wallSet.has(key) || dist.has(key)) continue;
      dist.set(key, cur.d + 1);
      queue.push({ x: nx, y: ny, d: cur.d + 1, action });
    }
  }

  const paths = [];
  function dfs(x, y, d, actions) {
    if (d === shortestLen) {
      if (x === room.exit.x && y === room.exit.y) {
        paths.push([...actions]);
      }
      return;
    }
    for (const [dx, dy, action] of [[0, -1, 'up'], [0, 1, 'down'], [-1, 0, 'left'], [1, 0, 'right']]) {
      const nx = x + dx;
      const ny = y + dy;
      const key = `${nx},${ny}`;
      if (nx < 0 || ny < 0 || nx >= room.width || ny >= room.height) continue;
      if (wallSet.has(key) || dist.get(key) !== d + 1) continue;
      actions.push(action);
      dfs(nx, ny, d + 1, actions);
      actions.pop();
    }
  }

  dfs(room.start.x, room.start.y, 0, []);
  return paths;
}

test('createPatrolGrid computes stat thresholds and rejects invalid inputs', () => {
  const highMargin = createPatrolGrid({
    roomId: 'cameras',
    stat: 13,
    difficulty: 10,
    alarm: 0,
    randomInt: (min) => min,
  });
  assert.equal(highMargin.state.allowedSpots, 3);
  assert.equal(highMargin.state.showNextStep, true);
  assert.ok(highMargin.state.watchers.every((w) => w.next !== null));

  const zeroMargin = createPatrolGrid({
    roomId: 'cameras',
    stat: 10,
    difficulty: 10,
    alarm: 0,
    randomInt: (min) => min,
  });
  assert.equal(zeroMargin.state.allowedSpots, 2);
  assert.equal(zeroMargin.state.showNextStep, true);

  const negativeOk = createPatrolGrid({
    roomId: 'cameras',
    stat: 8,
    difficulty: 10,
    alarm: 0,
    randomInt: (min) => min,
  });
  assert.equal(negativeOk.state.allowedSpots, 2);
  assert.equal(negativeOk.state.showNextStep, false);
  assert.ok(negativeOk.state.watchers.every((w) => w.next === null));

  const lowMargin = createPatrolGrid({
    roomId: 'cameras',
    stat: 7,
    difficulty: 10,
    alarm: 0,
    randomInt: (min) => min,
  });
  assert.equal(lowMargin.state.allowedSpots, 1);
  assert.equal(lowMargin.state.showNextStep, false);

  // Alarm bonus shifts margin: alarm 40 adds +2 difficulty (margin 2 -> 0), alarm 75 adds +5 (margin 2 -> -3)
  const alertAlarm = createPatrolGrid({
    roomId: 'atrium',
    stat: 12,
    difficulty: 10,
    alarm: 40,
    randomInt: (min) => min,
  });
  assert.equal(alertAlarm.state.allowedSpots, 2);
  assert.equal(alertAlarm.state.showNextStep, true);

  const highAlarm = createPatrolGrid({
    roomId: 'atrium',
    stat: 12,
    difficulty: 10,
    alarm: 75,
    randomInt: (min) => min,
  });
  assert.equal(highAlarm.state.allowedSpots, 1);
  assert.equal(highAlarm.state.showNextStep, false);

  assert.throws(
    () => createPatrolGrid({ roomId: 'nope', stat: 10, difficulty: 10 }),
    /Unknown patrol grid room/
  );
  assert.throws(
    () => createPatrolGrid({ roomId: '__proto__', stat: 10, difficulty: 10 }),
    /Unknown patrol grid room/
  );
  assert.throws(
    () => createPatrolGrid({ roomId: 'constructor', stat: 10, difficulty: 10 }),
    /Unknown patrol grid room/
  );
  assert.throws(
    () => createPatrolGrid({ roomId: 'cameras', stat: NaN, difficulty: 10 }),
    TypeError
  );
  assert.throws(
    () => createPatrolGrid({ roomId: 'cameras', stat: 10, difficulty: Infinity }),
    TypeError
  );
  assert.throws(
    () => createPatrolGrid({ roomId: 'cameras', stat: 10, difficulty: 10, alarm: NaN }),
    TypeError
  );
});

test('room layouts satisfy guard movement limits and start is unwatched for every phase', () => {
  assert.equal(ROOM_SETTINGS.cameras.width, 6);
  assert.equal(ROOM_SETTINGS.cameras.height, 6);
  assert.equal(ROOM_SETTINGS.cameras.turnLimit, 16);
  assert.equal(ROOM_SETTINGS.cameras.viewRadius, null);

  assert.equal(ROOM_SETTINGS.atrium.width, 7);
  assert.equal(ROOM_SETTINGS.atrium.height, 7);
  assert.equal(ROOM_SETTINGS.atrium.turnLimit, 18);
  assert.equal(ROOM_SETTINGS.atrium.viewRadius, null);
  assert.equal(ROOM_SETTINGS.atrium.watchers.length, 2);

  assert.equal(ROOM_SETTINGS.blackbox.width, 7);
  assert.equal(ROOM_SETTINGS.blackbox.height, 7);
  assert.equal(ROOM_SETTINGS.blackbox.turnLimit, 20);
  assert.equal(ROOM_SETTINGS.blackbox.viewRadius, 2);

  for (const [roomId, room] of Object.entries(ROOM_SETTINGS)) {
    const wallSet = new Set(room.walls.map((w) => `${w.x},${w.y}`));
    assert.equal(wallSet.has(`${room.start.x},${room.start.y}`), false, `${roomId} start on wall`);
    assert.equal(wallSet.has(`${room.exit.x},${room.exit.y}`), false, `${roomId} exit on wall`);

    for (const watcher of room.watchers) {
      for (let i = 0; i < watcher.frames.length; i++) {
        const frame = watcher.frames[i];
        const nextFrame = watcher.frames[(i + 1) % watcher.frames.length];
        assert.equal(wallSet.has(`${frame.x},${frame.y}`), false, `${roomId} ${watcher.id} on wall`);

        const dist = Math.abs(nextFrame.x - frame.x) + Math.abs(nextFrame.y - frame.y);
        if (watcher.kind === 'guard') {
          assert.ok(dist <= 1, `${roomId} ${watcher.id} moved ${dist} tiles between frames ${i} and next`);
        } else {
          assert.equal(dist, 0, `${roomId} ${watcher.id} camera must be stationary`);
        }
      }
    }

    for (const phases of allPhaseCombinations(room)) {
      const { state } = createPatrolGrid({
        roomId,
        stat: 10,
        difficulty: 10,
        alarm: 0,
        randomInt: fixedRandom(phases),
      });
      const startWatched = state.watchers.some((w) =>
        w.watched.some((t) => t.x === room.start.x && t.y === room.start.y)
      );
      assert.equal(startWatched, false, `${roomId} start watched at phases ${phases.join(',')}`);
    }
  }
});

test('applyAction rejects invalid actions, walls, out-of-bounds, and closed games without using a turn', () => {
  const { secret, state } = createPatrolGrid({
    roomId: 'cameras',
    stat: 10,
    difficulty: 10,
    randomInt: fixedRandom([0, 0, 0]),
  });

  // Start is (0,5); left/down are out of bounds
  assert.ok(applyAction({ secret, state, action: 'left' }).error);
  assert.ok(applyAction({ secret, state, action: 'down' }).error);
  assert.ok(applyAction({ secret, state, action: 'diagonal' }).error);
  assert.ok(applyAction({ secret, state, action: '__proto__' }).error);
  assert.equal(state.turn, 0);
  assert.equal(state.status, 'OPEN');

  // Move up to (0,4), then right into wall at (1,4)
  const up = applyAction({ secret, state, action: 'up' });
  assert.equal(up.error, undefined);
  assert.equal(up.state.turn, 1);

  const hitWall = applyAction({ secret, state: up.state, action: 'right' });
  assert.ok(hitWall.error);
  assert.equal(up.state.turn, 1);

  // Closed game rejects further actions
  const closed = { ...up.state, status: 'WON' };
  assert.ok(applyAction({ secret, state: closed, action: 'wait' }).error);
});

test('applyAction detects winning immediately on exit before watchers advance', () => {
  const { secret, state: initial } = createPatrolGrid({
    roomId: 'cameras',
    stat: 10,
    difficulty: 10,
    randomInt: fixedRandom([0, 0, 0]),
  });

  // Put player adjacent to exit (5,0) at turn 0 so watchers match turn 0
  const nearExit = {
    ...initial,
    player: { x: 4, y: 0 },
  };
  const beforeWatchers = JSON.stringify(nearExit.watchers);

  const win = applyAction({ secret, state: nearExit, action: 'right' });
  assert.equal(win.error, undefined);
  assert.equal(win.state.status, 'WON');
  assert.equal(win.state.turn, 1);
  assert.equal(win.state.spottedThisTurn, false);
  assert.equal(JSON.stringify(win.state.watchers), beforeWatchers);
  assert.ok(applyAction({ secret, state: win.state, action: 'wait' }).error);

  // Stepping onto exit on the final turn still wins instead of timing out
  const finalTurn = {
    ...initial,
    player: { x: 4, y: 0 },
    turn: initial.turnLimit - 1,
  };
  const lastTurnWin = applyAction({ secret, state: finalTurn, action: 'right' });
  assert.equal(lastTurnWin.error, undefined);
  assert.equal(lastTurnWin.state.status, 'WON');
  assert.equal(lastTurnWin.state.turn, initial.turnLimit);
  assert.equal(publicView(lastTurnWin.state).turnsLeft, 0);
});

test('applyAction handles spotting, at most one spot per turn, and losing by spots', () => {
  const { secret, state: initial } = createPatrolGrid({
    roomId: 'cameras',
    stat: 7,
    difficulty: 10,
    alarm: 0,
    randomInt: fixedRandom([0, 0, 0]),
  });
  // margin = -3 -> allowedSpots = 1
  assert.equal(initial.allowedSpots, 1);

  // At turn 1 with phase 0, cam-1 at (2,2) faces down watching (2,2),(2,3),(2,4)
  // Place player at (2,3) waiting -> spotted once (still OPEN because spotted === allowedSpots)
  const atWatchTile = {
    ...initial,
    player: { x: 2, y: 3 },
  };
  const spot1 = applyAction({ secret, state: atWatchTile, action: 'wait' });
  assert.equal(spot1.state.spottedThisTurn, true);
  assert.equal(spot1.state.spotted, 1);
  assert.equal(spot1.state.status, 'OPEN');

  // Even if watched by cam-2 at turn 2 (cam-2 faces right at turn 2, watching (3,3),(4,3),(5,3)),
  // test a tile watched by two watchers simultaneously: move/wait directly onto (2,2) or overlap.
  const doubleSpot = createPatrolGrid({
    roomId: 'cameras',
    stat: 13,
    difficulty: 10,
    alarm: 0,
    randomInt: fixedRandom([1, 1, 0]),
  });
  // At turn 1 (after wait): cam-1 phase 1+1=2 (left at 2,2), cam-2 phase 1+1=2 (right at 3,3).
  // Wait again on (2,3): check overlapping case via a synthetic single-turn setup where both watch (2,3).
  const overlapSecret = {
    roomId: 'cameras',
    watchers: [
      { id: 'w1', kind: 'camera', range: 2, phase: 0, frames: [{ x: 2, y: 2, facing: 'down' }] },
      { id: 'w2', kind: 'camera', range: 2, phase: 0, frames: [{ x: 1, y: 3, facing: 'right' }] },
    ],
  };
  const oneTurnOverlap = applyAction({
    secret: overlapSecret,
    state: { ...doubleSpot.state, player: { x: 2, y: 3 }, allowedSpots: 1 },
    action: 'wait',
  });
  assert.equal(oneTurnOverlap.state.spottedThisTurn, true);
  assert.equal(oneTurnOverlap.state.spotted, 1);
  assert.equal(oneTurnOverlap.state.status, 'OPEN');

  // Second spot exceeds allowedSpots (2 > 1) -> LOST
  const spot2 = applyAction({
    secret: overlapSecret,
    state: oneTurnOverlap.state,
    action: 'wait',
  });
  assert.equal(spot2.state.spottedThisTurn, true);
  assert.equal(spot2.state.spotted, 2);
  assert.equal(spot2.state.status, 'LOST');
});

test('applyAction handles losing by reaching turnLimit', () => {
  const { secret, state: initial } = createPatrolGrid({
    roomId: 'cameras',
    stat: 15,
    difficulty: 10,
    alarm: 0,
    randomInt: fixedRandom([0, 0, 0]),
  });

  const lastTurn = { ...initial, turn: initial.turnLimit - 1, player: { x: 0, y: 5 } };
  const lost = applyAction({ secret, state: lastTurn, action: 'wait' });
  assert.equal(lost.error, undefined);
  assert.equal(lost.state.spotted, 0);
  assert.equal(lost.state.turn, initial.turnLimit);
  assert.equal(lost.state.status, 'LOST');
  assert.equal(publicView(lost.state).turnsLeft, 0);
});

test('applyAction spots player who swaps tiles with a guard', () => {
  const { secret, state: initial } = createPatrolGrid({
    roomId: 'atrium',
    stat: 10,
    difficulty: 10,
    alarm: 0,
    randomInt: fixedRandom([0, 0]),
  });

  // guard-1 at turn 0 is at (1,1) facing right; at turn 1 moves to (2,1) facing right.
  // Player starts turn 0 at (2,1) and steps left to (1,1): swapped tiles, and (1,1) is NOT watched at turn 1!
  const facingGuard = { ...initial, player: { x: 2, y: 1 } };
  const result = applyAction({ secret, state: facingGuard, action: 'left' });

  assert.equal(result.error, undefined);
  const guard1 = result.state.watchers.find((w) => w.id === 'guard-1');
  assert.deepEqual({ x: guard1.x, y: guard1.y }, { x: 2, y: 1 });
  assert.equal(
    guard1.watched.some((t) => t.x === 1 && t.y === 1),
    false
  );
  assert.equal(result.state.spottedThisTurn, true);
  assert.equal(result.state.spotted, 1);
});

test('publicView hides next steps when showNextStep is false and filters by viewRadius', () => {
  const { secret, state } = createPatrolGrid({
    roomId: 'blackbox',
    stat: 8,
    difficulty: 10,
    alarm: 0,
    randomInt: fixedRandom([0, 0, 0]),
  });

  assert.equal(state.viewRadius, 2);
  assert.equal(state.showNextStep, false);

  const view = publicView(state);
  // At start (0,6), all guards are more than 2 tiles away
  assert.equal(view.watchers.length, 0);

  // Move player closer to guard-1 (at turn 0: 1,1; turn 1: 1,2)
  const near = {
    ...state,
    player: { x: 1, y: 4 },
  };
  const nearView = publicView(near);
  assert.ok(nearView.watchers.length >= 1);
  for (const watcher of nearView.watchers) {
    assert.ok(Math.abs(watcher.x - near.player.x) <= 2);
    assert.ok(Math.abs(watcher.y - near.player.y) <= 2);
    assert.equal(watcher.next, null);
    for (const tile of watcher.watched) {
      assert.ok(Math.abs(tile.x - near.player.x) <= 2);
      assert.ok(Math.abs(tile.y - near.player.y) <= 2);
    }
  }

  // Ensure a watcher at distance 2 can still have watched tiles clipped at distance 2
  const polluted = {
    ...state,
    secret,
    phases: [0, 0, 0],
    frames: [],
    player: { x: 2, y: 3 },
    watchers: [
      {
        id: 'guard-1',
        kind: 'guard',
        x: 1,
        y: 1,
        facing: 'right',
        watched: [
          { x: 1, y: 1 },
          { x: 4, y: 1 },
          { x: 5, y: 1 },
        ],
        next: { x: 1, y: 2, facing: 'right' },
        frames: [{ x: 1, y: 1, facing: 'right' }],
        phase: 0,
      },
    ],
  };
  const cleanView = publicView(polluted);
  assert.equal('secret' in cleanView, false);
  assert.equal('phases' in cleanView, false);
  assert.equal('frames' in cleanView, false);
  assert.equal(cleanView.watchers.length, 1);
  assert.equal('frames' in cleanView.watchers[0], false);
  assert.equal('phase' in cleanView.watchers[0], false);
  assert.equal(cleanView.watchers[0].next, null);
  assert.deepEqual(cleanView.watchers[0].watched, [
    { x: 1, y: 1 },
    { x: 4, y: 1 },
  ]);
});

test('applyAction and publicView do not mutate inputs or leak secret data', () => {
  const { secret, state } = createPatrolGrid({
    roomId: 'atrium',
    stat: 15,
    difficulty: 10,
    alarm: 0,
    randomInt: fixedRandom([0, 0]),
  });

  assert.equal('frames' in state, false);
  assert.equal('phases' in state, false);
  assert.equal('phase' in state, false);
  assert.equal('secret' in state, false);
  for (const watcher of state.watchers) {
    assert.equal('frames' in watcher, false);
    assert.equal('phase' in watcher, false);
    assert.equal('phases' in watcher, false);
  }

  const secretSnap = JSON.stringify(secret);
  const stateSnap = JSON.stringify(state);

  const res = applyAction({ secret, state, action: 'up' });
  assert.equal(res.error, undefined);
  res.state.walls.push({ x: 9, y: 9 });
  res.state.player.x = 99;
  res.state.watchers[0].watched.push({ x: 9, y: 9 });
  res.state.watchers[0].next.x = 99;

  assert.equal(JSON.stringify(secret), secretSnap);
  assert.equal(JSON.stringify(state), stateSnap);

  const view = publicView(state);
  assert.deepEqual(Object.keys(view).sort(), [
    'allowedSpots',
    'exit',
    'height',
    'player',
    'roomId',
    'showNextStep',
    'spotted',
    'spottedThisTurn',
    'start',
    'status',
    'turn',
    'turnLimit',
    'turnsLeft',
    'viewRadius',
    'walls',
    'watchers',
    'width',
  ]);
  view.walls.push({ x: 8, y: 8 });
  view.player.y = 88;
  view.watchers[0].watched.push({ x: 8, y: 8 });
  view.watchers[0].next.y = 88;
  assert.equal(JSON.stringify(state), stateSnap);
});

test('solver proves every room and phase combo is solvable with 0 spots in turnLimit - 3 and not trivial', () => {
  for (const [roomId, room] of Object.entries(ROOM_SETTINGS)) {
    const combos = allPhaseCombinations(room);
    const shortestPaths = getAllShortestPaths(room);
    const period = room.watchers.reduce((acc, w) => lcm(acc, w.frames.length), 1);
    const maxTurns = room.turnLimit - 3;
    let foundNonTrivialPhase = false;

    for (const phases of combos) {
      const { secret, state: startState } = createPatrolGrid({
        roomId,
        stat: 10,
        difficulty: 10,
        alarm: 0,
        randomInt: fixedRandom(phases),
      });

      // BFS with 0 spots allowed
      const visited = new Set([`${startState.player.x},${startState.player.y},0`]);
      const queue = [startState];
      let solved = false;

      while (queue.length > 0) {
        const current = queue.shift();
        if (current.turn >= maxTurns) continue;

        for (const action of ['up', 'down', 'left', 'right', 'wait']) {
          const step = applyAction({ secret, state: current, action });
          if (step.error) continue;
          const next = step.state;
          if (next.status === 'WON') {
            solved = true;
            break;
          }
          if (next.spotted > 0 || next.status !== 'OPEN') continue;

          const key = `${next.player.x},${next.player.y},${next.turn % period}`;
          if (!visited.has(key)) {
            visited.add(key);
            queue.push(next);
          }
        }
        if (solved) break;
      }

      assert.equal(
        solved,
        true,
        `${roomId} failed 0-spot BFS within ${maxTurns} turns for phases [${phases.join(',')}]`
      );

      // Check if every shortest path (ignoring watchers) gets spotted for this phase combo
      if (!foundNonTrivialPhase) {
        const allSpotted = shortestPaths.every((actions) => {
          let cur = startState;
          for (const action of actions) {
            const step = applyAction({ secret, state: cur, action });
            assert.equal(step.error, undefined);
            cur = step.state;
            if (cur.spotted > 0) return true;
            if (cur.status === 'WON') return false;
          }
          return cur.spotted > 0;
        });
        if (allSpotted) {
          foundNonTrivialPhase = true;
        }
      }
    }

    assert.equal(
      foundNonTrivialPhase,
      true,
      `${roomId} has no phase combo where every shortest path gets spotted`
    );
  }
});
