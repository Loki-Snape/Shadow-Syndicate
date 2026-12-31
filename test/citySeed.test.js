const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const ejs = require('ejs');
const express = require('express');
const expressLayouts = require('express-ejs-layouts');
const { CITY, LOCATIONS } = require('../game/world/claudetown');
const { buildResidentialLocations, houseMapLabel } = require('../game/world/residential');
const { computeCityLayout } = require('../game/world/mapLayout');
const { buildRoadGraph } = require('../game/world/roadGraph');
const {
  PROC_LANDMARK_R,
  minDistToPolyline,
  polyToPolyDist,
  pointInsideRing,
} = require('../game/world/cityProcedural');

const CITY_IDS = [
  'neon-bay',
  'iron-ridge',
  'glass-port',
  'rust-vale',
  'salt-quay',
  'ash-haven',
  'pine-bluff',
  'jade-ward',
  'coal-cross',
  'mint-spire',
  'gold-dock',
  'fog-point',
  'red-mesa',
  'blue-arc',
  'dark-pier',
  'west-ford',
  'east-gate',
  'north-rim',
  'south-end',
  'high-pass',
  'low-marsh',
  'old-mill',
  'new-dawn',
  'sun-basin',
];

function hashLayout(layout) {
  return crypto.createHash('sha256').update(JSON.stringify(layout)).digest('hex');
}

function makePlayers(count) {
  const rows = [];
  for (let i = 1; i <= count; i += 1) {
    rows.push({ id: i, username: `player_${i}` });
  }
  return rows;
}

function make110PlayerHouses() {
  const base75 = buildResidentialLocations(makePlayers(75), 1);
  const extras = [];
  for (let i = 76; i <= 110; i += 1) {
    extras.push({
      id: `player-${i}`,
      name: `operator_${i}`,
      kind: 'player-house',
      game: 'Break-In',
      engine: 'DUEL',
      difficulty: 'Varies',
      status: 'soon',
      href: null,
      blurb: 'Synthetic house for procedural capacity test.',
    });
  }
  return [...base75, ...extras];
}

function assertProceduralInvariants(layout, cityId, expectedHouseCount) {
  const W = layout.viewBox.width;
  const H = layout.viewBox.height;
  const plotR = 26;
  const roadHalf = layout.roadStroke / 2;
  const streetHalf = layout.sideStreetStroke / 2;

  assert.equal(layout.procedural, true, `${cityId}: expected procedural layout`);
  assert.equal(layout.houses.length, expectedHouseCount, `${cityId}: house count mismatch`);

  // All landmarks (including railway) and all 4 outposts are present and inside viewBox
  const byId = new Map(layout.downtown.map((d) => [d.id, d]));
  for (const orig of LOCATIONS) {
    const loc = byId.get(orig.id);
    assert.ok(loc, `${cityId}: missing location ${orig.id}`);
    assert.ok(loc.x >= 20 && loc.x <= W - 20, `${cityId}: ${orig.id} x out of bounds`);
    assert.ok(loc.y >= 20 && loc.y <= H - 20, `${cityId}: ${orig.id} y out of bounds`);
  }
  assert.ok(byId.has('railway'), `${cityId}: railway station missing`);
  for (const id of ['outpost-north', 'outpost-south', 'outpost-west', 'outpost-east']) {
    assert.ok(byId.has(id), `${cityId}: missing ${id}`);
  }

  // Non-outpost landmarks stay inside the ring road
  for (const d of layout.downtown) {
    if (d.kind === 'outpost') continue;
    assert.ok(pointInsideRing(d, layout.ringRoad), `${cityId}: landmark ${d.id} outside ring road`);
  }

  // Empty plots + occupied houses equal total colony capacity, and capacity >= 120
  const totalCapacity = layout.colonies.reduce((sum, c) => sum + c.capacity, 0);
  assert.equal(layout.houses.length + layout.emptyPlots.length, totalCapacity);
  assert.ok(totalCapacity >= 120, `${cityId}: capacity ${totalCapacity} < 120`);

  // Requirement 1: colony main streets, cross lanes, and turning circles stay inside map and
  // never cross river, spokes, ring road (except main street start), other colonies, or landmarks
  for (let i = 0; i < layout.colonies.length; i += 1) {
    const col = layout.colonies[i];
    for (const lane of col.lanes) {
      for (const pt of lane.points) {
        assert.ok(
          pt.x - streetHalf >= 0 && pt.x + streetHalf <= W && pt.y - streetHalf >= 0 && pt.y + streetHalf <= H,
          `${cityId}: ${col.id} lane ${lane.index} out of bounds`
        );
      }

      assert.ok(
        polyToPolyDist(lane.points, false, layout.riverPoints, false) >= layout.riverBounds.halfWidth + streetHalf,
        `${cityId}: ${col.id} lane ${lane.index} crosses river`
      );
      for (const s of layout.spokes) {
        assert.ok(
          polyToPolyDist(lane.points, false, s.points, false) >= roadHalf + streetHalf,
          `${cityId}: ${col.id} lane ${lane.index} crosses ${s.id}`
        );
      }

      const ringCheckPts = lane.kind === 'main' ? lane.points.slice(1) : lane.points;
      for (const pt of ringCheckPts) {
        assert.equal(
          pointInsideRing(pt, layout.ringRoad),
          false,
          `${cityId}: ${col.id} lane ${lane.index} enters ring road`
        );
      }
      if (ringCheckPts.length >= 2) {
        assert.ok(
          polyToPolyDist(ringCheckPts, false, layout.ringRoad.points, true) >= roadHalf + streetHalf,
          `${cityId}: ${col.id} lane ${lane.index} crosses ring road`
        );
      }

      for (const d of layout.downtown) {
        assert.ok(
          minDistToPolyline(d, lane.points, false) >= PROC_LANDMARK_R + streetHalf,
          `${cityId}: ${col.id} lane ${lane.index} passes over landmark ${d.id}`
        );
      }

      for (const tc of lane.turningCircles) {
        assert.ok(
          tc.x - tc.r >= 0 && tc.x + tc.r <= W && tc.y - tc.r >= 0 && tc.y + tc.r <= H,
          `${cityId}: ${col.id} turning circle out of bounds`
        );
        assert.equal(
          pointInsideRing(tc, layout.ringRoad),
          false,
          `${cityId}: ${col.id} turning circle inside ring road`
        );
        assert.ok(
          minDistToPolyline(tc, layout.riverPoints, false) >= layout.riverBounds.halfWidth + tc.r,
          `${cityId}: ${col.id} turning circle overlaps river`
        );
        assert.ok(
          minDistToPolyline(tc, layout.ringRoad.points, true) >= roadHalf + tc.r,
          `${cityId}: ${col.id} turning circle overlaps ring road`
        );
        for (const s of layout.spokes) {
          assert.ok(
            minDistToPolyline(tc, s.points, false) >= roadHalf + tc.r,
            `${cityId}: ${col.id} turning circle overlaps ${s.id}`
          );
        }
        for (const d of layout.downtown) {
          assert.ok(
            Math.hypot(tc.x - d.x, tc.y - d.y) >= PROC_LANDMARK_R + tc.r,
            `${cityId}: ${col.id} turning circle overlaps landmark ${d.id}`
          );
        }
      }

      for (let j = i + 1; j < layout.colonies.length; j += 1) {
        const otherCol = layout.colonies[j];
        for (const otherLane of otherCol.lanes) {
          assert.ok(
            polyToPolyDist(lane.points, false, otherLane.points, false) >= layout.sideStreetStroke,
            `${cityId}: ${col.id} lane ${lane.index} crosses ${otherCol.id} lane ${otherLane.index}`
          );
          for (const tc of lane.turningCircles) {
            assert.ok(
              minDistToPolyline(tc, otherLane.points, false) >= tc.r + streetHalf,
              `${cityId}: ${col.id} turning circle hits ${otherCol.id} lane ${otherLane.index}`
            );
            for (const otc of otherLane.turningCircles) {
              assert.ok(
                Math.hypot(tc.x - otc.x, tc.y - otc.y) >= tc.r + otc.r,
                `${cityId}: ${col.id} turning circle overlaps ${otherCol.id} turning circle`
              );
            }
          }
          for (const otc of otherLane.turningCircles) {
            assert.ok(
              minDistToPolyline(otc, lane.points, false) >= otc.r + streetHalf,
              `${cityId}: ${otherCol.id} turning circle hits ${col.id} lane ${lane.index}`
            );
          }
        }
      }
    }
  }

  // Requirement 2: landmarks never overlap river or each other; downtown roads skip non-endpoint landmarks
  for (let i = 0; i < layout.downtown.length; i += 1) {
    const a = layout.downtown[i];
    assert.ok(
      minDistToPolyline(a, layout.riverPoints, false) >= layout.riverBounds.halfWidth + PROC_LANDMARK_R,
      `${cityId}: landmark ${a.id} overlaps river`
    );
    for (let j = i + 1; j < layout.downtown.length; j += 1) {
      const b = layout.downtown[j];
      assert.ok(
        Math.hypot(a.x - b.x, a.y - b.y) >= 80,
        `${cityId}: landmarks ${a.id} and ${b.id} overlap`
      );
    }
  }
  for (const r of layout.downtownRoads) {
    const startPt = r.points[0];
    const endPt = r.points[r.points.length - 1];
    for (const d of layout.downtown) {
      if (d.kind === 'outpost') continue;
      if ((d.x === startPt.x && d.y === startPt.y) || (d.x === endPt.x && d.y === endPt.y)) continue;
      assert.ok(
        minDistToPolyline(d, r.points, false) >= PROC_LANDMARK_R + roadHalf,
        `${cityId}: downtown road ${r.id} passes through landmark ${d.id}`
      );
    }
  }

  // No overlaps and everything inside viewBox for all plots
  const allPlots = [...layout.houses, ...layout.emptyPlots];
  for (let i = 0; i < allPlots.length; i += 1) {
    const p = allPlots[i];
    assert.ok(p.x - plotR >= 0 && p.x + plotR <= W, `${cityId}: ${p.plotKey} x out of bounds`);
    assert.ok(p.y - plotR >= 0 && p.y + plotR <= H, `${cityId}: ${p.plotKey} y out of bounds`);

    assert.ok(
      minDistToPolyline(p, layout.riverPoints, false) >= layout.riverBounds.halfWidth + plotR,
      `${cityId}: ${p.plotKey} overlaps river`
    );
    assert.ok(
      minDistToPolyline(p, layout.ringRoad.points, true) >= plotR + roadHalf,
      `${cityId}: ${p.plotKey} overlaps ring road`
    );
    for (const s of layout.spokes) {
      assert.ok(
        minDistToPolyline(p, s.points, false) >= plotR + roadHalf,
        `${cityId}: ${p.plotKey} overlaps ${s.id}`
      );
    }
    for (const d of layout.downtown) {
      assert.ok(
        Math.hypot(p.x - d.x, p.y - d.y) >= plotR + 40,
        `${cityId}: ${p.plotKey} overlaps downtown ${d.id}`
      );
    }
    for (const col of layout.colonies) {
      for (const lane of col.lanes) {
        assert.ok(
          minDistToPolyline(p, lane.points, false) >= plotR + streetHalf,
          `${cityId}: ${p.plotKey} overlaps ${col.id} lane ${lane.index}`
        );
        for (const tc of lane.turningCircles) {
          assert.ok(
            Math.hypot(p.x - tc.x, p.y - tc.y) >= plotR + tc.r,
            `${cityId}: ${p.plotKey} overlaps ${col.id} turning circle`
          );
        }
      }
    }
    for (let j = i + 1; j < allPlots.length; j += 1) {
      const other = allPlots[j];
      const dist = Math.hypot(p.x - other.x, p.y - other.y);
      assert.ok(dist >= 58, `${cityId}: ${p.plotKey} overlaps ${other.plotKey} (dist=${dist.toFixed(1)})`);
    }
  }

  // Colony labels stay inside bounds
  for (const col of layout.colonies) {
    assert.ok(col.labelX - 80 >= 0 && col.labelX + 80 <= W, `${cityId}: ${col.id} label x out of bounds`);
    assert.ok(col.labelY - 14 >= 0 && col.labelY + 14 <= H, `${cityId}: ${col.id} label y out of bounds`);
  }

  // Road network connectivity:
  // 1. Every spoke connects its outpost to the ring road
  assert.equal(layout.spokes.length, 4, `${cityId}: expected 4 spokes`);
  for (const s of layout.spokes) {
    const outpost = byId.get(s.outpostId);
    assert.ok(outpost, `${cityId}: spoke references missing outpost ${s.outpostId}`);
    assert.ok(
      Math.hypot(s.points[0].x - outpost.x, s.points[0].y - outpost.y) < 2,
      `${cityId}: spoke ${s.id} disconnected from outpost`
    );
    const endDist = minDistToPolyline(s.points[s.points.length - 1], layout.ringRoad.points, true);
    assert.ok(endDist < 2, `${cityId}: spoke ${s.id} disconnected from ring road (d=${endDist.toFixed(2)})`);
  }

  // 2. Every colony main street starts on the ring road and every cross lane meets its main street
  for (const col of layout.colonies) {
    const mainLane = col.lanes[0];
    assert.equal(mainLane.kind, 'main');
    const distToRing = minDistToPolyline(mainLane.points[0], layout.ringRoad.points, true);
    assert.ok(distToRing < 2, `${cityId}: ${col.id} main street disconnected from ring road`);
    for (const lane of col.lanes.slice(1)) {
      const distToMain = minDistToPolyline(lane.junction, mainLane.points, false);
      assert.ok(distToMain < 2, `${cityId}: ${col.id} cross lane disconnected from main street`);
    }
  }

  // 3. Every non-outpost landmark is connected via downtownRoads to the ring road
  const dtLandmarks = layout.downtown.filter((d) => d.kind !== 'outpost');
  const keyOf = (pt) => `${pt.x},${pt.y}`;
  const adj = new Map();
  const addEdge = (a, b) => {
    const ka = keyOf(a);
    const kb = keyOf(b);
    if (!adj.has(ka)) adj.set(ka, new Set());
    if (!adj.has(kb)) adj.set(kb, new Set());
    adj.get(ka).add(kb);
    adj.get(kb).add(ka);
  };
  for (const r of layout.downtownRoads) {
    addEdge(r.points[0], r.points[r.points.length - 1]);
  }
  const ringNodes = new Set();
  for (const r of layout.downtownRoads) {
    for (const pt of [r.points[0], r.points[r.points.length - 1]]) {
      if (minDistToPolyline(pt, layout.ringRoad.points, true) < 2) {
        ringNodes.add(keyOf(pt));
      }
    }
  }
  assert.ok(ringNodes.size >= 1, `${cityId}: downtown roads do not reach ring road`);
  const visited = new Set(ringNodes);
  const queue = Array.from(ringNodes);
  while (queue.length > 0) {
    const cur = queue.shift();
    const neighbors = adj.get(cur) || new Set();
    for (const next of neighbors) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  for (const lm of dtLandmarks) {
    assert.ok(visited.has(keyOf(lm)), `${cityId}: landmark ${lm.id} not connected to ring road`);
  }
}

test('Claude Town output stays byte-for-byte identical (locked hash, 20 players)', () => {
  const layout = computeCityLayout(
    LOCATIONS,
    buildResidentialLocations(makePlayers(20), 1),
    CITY.name
  );
  assert.equal(
    hashLayout(layout),
    'f69e5b67d38a2c1b65949cf7fdf59698ec3d29d7b5d1d7d66eecd2dbf5adc9a6'
  );
});

test('Claude Town output stays byte-for-byte identical (locked hash, 75 players)', () => {
  const layout = computeCityLayout(
    LOCATIONS,
    buildResidentialLocations(makePlayers(75), 1),
    CITY.name
  );
  assert.equal(
    hashLayout(layout),
    'efe0438dd5b37720fe0cd18d19711b61fc2d0af0b3be38d037f8280c3d84449d'
  );
});

test('generation modules never use Math.random or Date', () => {
  for (const rel of [
    '../game/world/colonies.js',
    '../game/world/mapLayout.js',
    '../game/world/cityProcedural.js',
  ]) {
    const src = fs.readFileSync(path.join(__dirname, rel), 'utf8');
    assert.equal(/Math\.random\s*\(/.test(src), false, `${rel} uses Math.random`);
    assert.equal(/\bDate\b/.test(src), false, `${rel} uses Date`);
  }
});

test('24 procedural city ids are deterministic, distinct, valid, and stable at 1, 75, and 110 player houses', () => {
  const houses1 = buildResidentialLocations(makePlayers(1), 1);
  const houses75 = buildResidentialLocations(makePlayers(75), 1);
  const houses110 = make110PlayerHouses();

  const seenRingPaths = new Set();
  const seenRiverPaths = new Set();
  const seenSpokes = new Set();
  const seenColonies = new Set();
  const seenLandmarks = new Set();
  const seenParks = new Set();
  const seenEmptyPlots = new Set();

  for (const cityId of CITY_IDS) {
    const l1a = computeCityLayout(LOCATIONS, houses1, cityId);
    const l1b = computeCityLayout(LOCATIONS, houses1, cityId);
    assert.deepEqual(l1a, l1b, `${cityId}: layout is not deterministic`);

    const l75 = computeCityLayout(LOCATIONS, houses75, cityId);
    const l110 = computeCityLayout(LOCATIONS, houses110, cityId);

    assertProceduralInvariants(l1a, cityId, houses1.length);
    assertProceduralInvariants(l75, cityId, houses75.length);
    assertProceduralInvariants(l110, cityId, houses110.length);

    // Adding players moves no existing house, plot, or road
    assert.deepEqual(l1a.ringRoad, l75.ringRoad);
    assert.deepEqual(l1a.spokes, l75.spokes);
    assert.deepEqual(l1a.downtownRoads, l75.downtownRoads);
    assert.deepEqual(l75.ringRoad, l110.ringRoad);
    assert.deepEqual(l75.spokes, l110.spokes);
    assert.deepEqual(l75.downtownRoads, l110.downtownRoads);
    for (let i = 0; i < l1a.colonies.length; i += 1) {
      assert.deepEqual(
        l1a.colonies[i].lanes.map((l) => l.path),
        l110.colonies[i].lanes.map((l) => l.path)
      );
    }
    for (const h of l1a.houses) {
      const moved = l75.houses.find((x) => x.id === h.id);
      assert.ok(moved, `${cityId}: missing ${h.id} after adding players`);
      assert.equal(moved.x, h.x);
      assert.equal(moved.y, h.y);
      assert.equal(moved.plotKey, h.plotKey);
      assert.equal(moved.rotation, h.rotation);
    }
    for (const h of l75.houses) {
      const moved = l110.houses.find((x) => x.id === h.id);
      assert.ok(moved, `${cityId}: missing ${h.id} at 110 houses`);
      assert.equal(moved.x, h.x);
      assert.equal(moved.y, h.y);
      assert.equal(moved.plotKey, h.plotKey);
    }

    // Track visual distinctness across all 24 cities
    seenRingPaths.add(l1a.ringRoad.path);
    seenRiverPaths.add(l1a.riverPath);
    seenSpokes.add(JSON.stringify(l1a.spokes.map((s) => s.path)));
    seenColonies.add(JSON.stringify(l1a.colonies.map((c) => [c.anchor, c.angle])));
    seenLandmarks.add(
      JSON.stringify(l1a.downtown.filter((d) => d.kind !== 'outpost').map((d) => [d.id, d.x, d.y]))
    );
    seenParks.add(JSON.stringify(l1a.scenery.parks));
    seenEmptyPlots.add(JSON.stringify(l1a.emptyPlots.map((p) => [p.x, p.y])));
  }

  assert.equal(seenRingPaths.size, CITY_IDS.length, 'ring roads must differ across cities');
  assert.equal(seenRiverPaths.size, CITY_IDS.length, 'river paths must differ across cities');
  assert.equal(seenSpokes.size, CITY_IDS.length, 'spoke roads must differ across cities');
  assert.equal(seenColonies.size, CITY_IDS.length, 'colony anchors/angles must differ across cities');
  assert.equal(seenLandmarks.size, CITY_IDS.length, 'landmark positions must differ across cities');
  assert.equal(seenParks.size, CITY_IDS.length, 'parks must differ across cities');
  assert.equal(seenEmptyPlots.size, CITY_IDS.length, 'empty plots must differ across cities');
});

test('city-map.ejs renders a procedural city cleanly', async () => {
  const layout = computeCityLayout(
    LOCATIONS,
    buildResidentialLocations(makePlayers(5), 1),
    'neon-bay'
  );
  const templatePath = path.join(__dirname, '../views/city-map.ejs');
  const html = await ejs.renderFile(templatePath, {
    city: { name: 'Neon Bay', state: 'CPP State', country: 'PERN United' },
    cityLayout: layout,
    roadGraph: buildRoadGraph(layout),
    houseMapLabel,
  });
  assert.ok(html.includes('city-downtown-blocks'));
  assert.ok(html.includes(layout.ringRoad.path));
  assert.ok(html.includes(layout.spokes[0].path));
  assert.ok(html.includes(layout.downtownRoads[0].path));
});

function httpGetWithHost(port, urlPath, hostHeader) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: urlPath,
        method: 'GET',
        headers: { Host: hostHeader },
      },
      (res) => {
        let body = '';
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, body }));
      }
    );
    req.on('error', reject);
    req.end();
  });
}

test('GET /city?preview=<id> works only on localhost with valid id and performs no DB writes', async () => {
  const dbPath = require.resolve('../config/db');
  const controllerPath = require.resolve('../controllers/cityController');
  const routesPath = require.resolve('../routes/cityRoutes');
  const savedDb = require.cache[dbPath];
  const savedController = require.cache[controllerPath];
  const savedRoutes = require.cache[routesPath];

  require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: {
      query: async (sql) => {
        if (/^\s*(INSERT|UPDATE|DELETE|ALTER|DROP|CREATE|TRUNCATE)\b/i.test(sql)) {
          throw new Error(`Unexpected DB write query: ${sql}`);
        }
        return { rows: [{ id: 1, username: 'Tester' }] };
      },
      pool: { on: () => {} },
    },
  };
  delete require.cache[controllerPath];
  delete require.cache[routesPath];

  const cityRoutes = require('../routes/cityRoutes');
  const app = express();
  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, '..', 'views'));
  app.use(expressLayouts);
  app.set('layout', 'layout');
  app.use((req, res, next) => {
    req.session = { userId: 1, username: 'Tester' };
    res.locals.csrfToken = 'test-csrf-token';
    next();
  });
  app.use('/', cityRoutes);

  const server = await new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });

  try {
    const { port } = server.address();
    const expectedNeon = computeCityLayout(
      LOCATIONS,
      buildResidentialLocations([{ id: 1, username: 'Tester' }], 1),
      'neon-bay'
    );

    const localValid = await httpGetWithHost(port, '/city?preview=neon-bay', 'localhost');
    assert.equal(localValid.status, 200);
    assert.ok(localValid.body.includes('city-downtown-blocks'));
    assert.ok(localValid.body.includes(expectedNeon.ringRoad.path));

    const remoteHost = await httpGetWithHost(port, '/city?preview=neon-bay', 'example.com');
    assert.equal(remoteHost.status, 200);
    assert.equal(remoteHost.body.includes('city-downtown-blocks'), false);
    assert.ok(remoteHost.body.includes('Claude Town'));

    const invalidChars = await httpGetWithHost(port, '/city?preview=Bad_ID!', 'localhost');
    assert.equal(invalidChars.status, 200);
    assert.equal(invalidChars.body.includes('city-downtown-blocks'), false);

    const tooLongId = 'a'.repeat(31);
    const tooLong = await httpGetWithHost(port, `/city?preview=${tooLongId}`, 'localhost');
    assert.equal(tooLong.status, 200);
    assert.equal(tooLong.body.includes('city-downtown-blocks'), false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (savedDb) require.cache[dbPath] = savedDb;
    else delete require.cache[dbPath];
    if (savedController) require.cache[controllerPath] = savedController;
    else delete require.cache[controllerPath];
    if (savedRoutes) require.cache[routesPath] = savedRoutes;
    else delete require.cache[routesPath];
  }
});
