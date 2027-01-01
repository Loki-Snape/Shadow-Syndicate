const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ejs = require('ejs');
const { CITY, LOCATIONS } = require('../game/world/claudetown');
const { buildResidentialLocations, houseMapLabel } = require('../game/world/residential');
const { computeCityLayout } = require('../game/world/mapLayout');
const { buildRoadGraph } = require('../game/world/roadGraph');
const {
  TOWNS,
  PLOT_CLEAR_RADIUS,
  LANDMARK_CLEAR_RADIUS,
  STREET_CLEAR_RADIUS,
  getNextTownNames,
  buildRailway,
} = require('../game/world/railway');
const TrainSim = require('../public/js/trainSim');

const OTHER_CITIES = [
  'Gemini Town',
  'Anti Gravity Land',
  'Darbhanga',
  'Omchester',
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
];

function makeRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function distPointToSeg(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function minDistPtToPolyline(pt, points) {
  let min = Infinity;
  for (let i = 1; i < points.length; i += 1) {
    const d = distPointToSeg(pt.x, pt.y, points[i - 1].x, points[i - 1].y, points[i].x, points[i].y);
    if (d < min) min = d;
  }
  return min;
}

function segsIntersect(a, b, c, d) {
  const rX = b.x - a.x;
  const rY = b.y - a.y;
  const sX = d.x - c.x;
  const sY = d.y - c.y;
  const denom = rX * sY - rY * sX;
  if (Math.abs(denom) < 1e-7) return false;
  const qpX = c.x - a.x;
  const qpY = c.y - a.y;
  const t = (qpX * sY - qpY * sX) / denom;
  const u = (qpX * rY - qpY * rX) / denom;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}

function labelBox(cx, cy, text) {
  const w = Math.max(108, Math.round(text.length * 8.2 + 28));
  const h = 26;
  return { left: cx - w / 2, right: cx + w / 2, top: cy - h / 2, bottom: cy + h / 2 };
}

function boxesOverlap(a, b, pad = 2) {
  return (
    a.left - pad < b.right &&
    a.right + pad > b.left &&
    a.top - pad < b.bottom &&
    a.bottom + pad > b.top
  );
}

test('railway module never uses Math.random or Date', () => {
  const src = fs.readFileSync(path.join(__dirname, '../game/world/railway.js'), 'utf8');
  assert.equal(/Math\.random\s*\(/.test(src), false, 'railway.js must not use Math.random');
  assert.equal(/\bDate\b/.test(src), false, 'railway.js must not use Date');
});

test('getNextTownNames lists the other four towns in exact N, E, S, W order', () => {
  assert.deepEqual(TOWNS, [
    'Claude Town',
    'Gemini Town',
    'Anti Gravity Land',
    'Darbhanga',
    'Omchester',
  ]);
  assert.deepEqual(getNextTownNames('Claude Town'), {
    N: 'Gemini Town',
    E: 'Anti Gravity Land',
    S: 'Darbhanga',
    W: 'Omchester',
  });
  assert.deepEqual(getNextTownNames('Gemini Town'), {
    N: 'Claude Town',
    E: 'Anti Gravity Land',
    S: 'Darbhanga',
    W: 'Omchester',
  });
  assert.deepEqual(getNextTownNames('Omchester'), {
    N: 'Claude Town',
    E: 'Gemini Town',
    S: 'Anti Gravity Land',
    W: 'Darbhanga',
  });
  assert.deepEqual(getNextTownNames('claude-town'), getNextTownNames('Claude Town'));
});

test('Claude Town and 14 other cities route 4 deterministic tracks to edges without hitting plots, streets, landmarks, or outposts', () => {
  const houses = buildResidentialLocations(
    Array.from({ length: 15 }, (_, i) => ({ id: i + 1, username: `rail_p_${i + 1}` })),
    1
  );
  const allCities = [CITY.name, ...OTHER_CITIES];
  const seenSignatures = new Set();

  for (const cityName of allCities) {
    const layout = computeCityLayout(LOCATIONS, houses, cityName);
    const railA = buildRailway(layout, cityName);
    const railB = buildRailway(layout, cityName);
    assert.deepEqual(railA, railB, `${cityName}: railway must be deterministic`);

    assert.equal(railA.ok, true, `${cityName}: expected ok=true, got issues ${JSON.stringify(railA.issues)}`);
    assert.equal(railA.issues.length, 0);
    assert.equal(railA.tracks.length, 4);

    const W = layout.viewBox.width;
    const H = layout.viewBox.height;
    const expectedTowns = getNextTownNames(cityName);
    const station = layout.downtown.find((d) => d.id === 'railway');
    const allPlots = [...layout.houses, ...layout.emptyPlots];

    for (const track of railA.tracks) {
      assert.equal(track.town, expectedTowns[track.direction], `${cityName}: wrong town for ${track.direction}`);
      const start = track.points[0];
      const end = track.points[track.points.length - 1];
      assert.ok(Math.hypot(start.x - station.x, start.y - station.y) < 1, `${cityName} ${track.direction}: must start at station`);

      if (track.direction === 'N') assert.equal(end.y, 0, `${cityName} N must reach top edge`);
      if (track.direction === 'S') assert.equal(end.y, H, `${cityName} S must reach bottom edge`);
      if (track.direction === 'W') assert.equal(end.x, 0, `${cityName} W must reach left edge`);
      if (track.direction === 'E') assert.equal(end.x, W, `${cityName} E must reach right edge`);

      // Never hit occupied or empty house plots
      for (const p of allPlots) {
        const d = minDistPtToPolyline(p, track.points);
        assert.ok(
          d >= PLOT_CLEAR_RADIUS - 0.1,
          `${cityName} ${track.direction}: hits plot ${p.plotKey} (dist=${d.toFixed(1)})`
        );
      }

      // Never hit landmarks (except railway) or outposts
      for (const lm of layout.downtown) {
        if (lm.id === 'railway') continue;
        const d = minDistPtToPolyline(lm, track.points);
        const minR = lm.kind === 'outpost' ? 54 : LANDMARK_CLEAR_RADIUS - 0.1;
        assert.ok(d >= minR, `${cityName} ${track.direction}: hits ${lm.id} (dist=${d.toFixed(1)})`);
      }

      // Never cross or hit colony streets or turning circles
      for (const col of layout.colonies) {
        for (const lane of col.lanes) {
          for (let i = 1; i < track.points.length; i += 1) {
            for (let j = 1; j < lane.points.length; j += 1) {
              assert.equal(
                segsIntersect(track.points[i - 1], track.points[i], lane.points[j - 1], lane.points[j]),
                false,
                `${cityName} ${track.direction}: crosses ${col.id} lane ${lane.index}`
              );
            }
          }
          for (const tc of lane.turningCircles) {
            const d = minDistPtToPolyline(tc, track.points);
            assert.ok(d >= tc.r + 8, `${cityName} ${track.direction}: hits turning circle in ${col.id}`);
          }
          for (const p of lane.points) {
            const d = minDistPtToPolyline(p, track.points);
            assert.ok(d >= STREET_CLEAR_RADIUS - 1, `${cityName} ${track.direction}: hugs street in ${col.id}`);
          }
        }
      }
    }

    // Labels are inside bounds and do not overlap each other, landmark labels, or colony labels
    assert.equal(railA.labels.length, 4);
    const otherBoxes = [];
    for (const d of layout.downtown) {
      otherBoxes.push(labelBox(d.x, d.y + (d.id === 'outpost-south' ? -38 : 38), d.name));
    }
    for (const col of layout.colonies) {
      otherBoxes.push(labelBox(col.labelX, col.labelY, col.name));
    }
    const railBoxes = [];
    for (const lbl of railA.labels) {
      const box = labelBox(lbl.x, lbl.y, lbl.text);
      assert.ok(box.left >= 0 && box.right <= W && box.top >= 0 && box.bottom <= H, `${cityName}: label ${lbl.text} out of bounds`);
      for (const ob of otherBoxes) {
        assert.equal(boxesOverlap(box, ob), false, `${cityName}: label ${lbl.text} overlaps existing label`);
      }
      for (const rb of railBoxes) {
        assert.equal(boxesOverlap(box, rb), false, `${cityName}: label ${lbl.text} overlaps another rail label`);
      }
      railBoxes.push(box);
    }

    // Every city has bridges where tracks cross roads/river
    assert.ok(railA.bridges.length >= 1, `${cityName}: expected at least one bridge`);
    seenSignatures.add(railA.tracks.map((t) => `${t.exitPoint.x},${t.exitPoint.y}`).join('|'));
  }

  assert.ok(seenSignatures.size >= 10, 'tracks should vary across seeded cities');
});

test('buildRailway reports blocked routes and never draws over a house when walled off', () => {
  const layout = computeCityLayout(LOCATIONS, [], CITY.name);
  const station = layout.downtown.find((d) => d.id === 'railway');
  const wallHouses = [];
  for (let i = 0; i < 24; i += 1) {
    const rad = (i / 24) * Math.PI * 2;
    wallHouses.push({
      id: `wall-${i}`,
      plotKey: `wall-${i}`,
      x: station.x + Math.cos(rad) * 70,
      y: station.y + Math.sin(rad) * 70,
    });
  }
  const walled = { ...layout, houses: wallHouses, emptyPlots: [] };
  const result = buildRailway(walled, CITY.name);
  assert.equal(result.ok, false);
  assert.equal(result.tracks.length, 0);
  assert.equal(result.issues.length, 4);
});

test('120-second train simulation on Claude Town and 12 other cities has zero overlaps, jumps, or angle snaps', () => {
  const houses = buildResidentialLocations([{ id: 1, username: 'commuter' }], 1);
  const simCities = [CITY.name, ...OTHER_CITIES.slice(0, 12)];
  const dt = 0.05;
  const steps = Math.round(120 / dt);

  for (let ci = 0; ci < simCities.length; ci += 1) {
    const cityName = simCities[ci];
    const layout = computeCityLayout(LOCATIONS, houses, cityName);
    const railway = buildRailway(layout, cityName);
    assert.equal(railway.ok, true);

    const carriages = ci % 4 === 0 ? TrainSim.DEFAULT_CARRIAGES_SMALL : TrainSim.DEFAULT_CARRIAGES_DESKTOP;
    const sim = TrainSim.createTrainSimulation(railway, { rng: makeRng(2026 + ci * 19) });
    sim.spawn(carriages);
    assert.equal(sim.trains.length, 4);

    const phasesSeen = new Set();
    const prev = sim.trains.map((t) =>
      t.units.map((u) => ({ x: u.x, y: u.y, angleRad: u.angleRad, phase: t.phase }))
    );

    for (let s = 0; s < steps; s += 1) {
      sim.step(dt);
      const trains = sim.trains;
      for (let i = 0; i < trains.length; i += 1) {
        const t = trains[i];
        phasesSeen.add(t.phase);
        assert.equal(t.units.length, 1 + carriages);

        for (let u = 0; u < t.units.length; u += 1) {
          const cur = t.units[u];
          const p = prev[i][u];
          if (t.phase !== 'waiting' && p.phase !== 'waiting') {
            const dist = Math.hypot(cur.x - p.x, cur.y - p.y);
            let da = Math.abs(cur.angleRad - p.angleRad);
            while (da > Math.PI) da = Math.abs(da - Math.PI * 2);
            const deg = (da * 180) / Math.PI;
            assert.ok(dist <= 6.0, `${cityName} ${t.direction}: jump ${dist.toFixed(2)}px`);
            assert.ok(deg <= 15, `${cityName} ${t.direction}: angle snap ${deg.toFixed(1)}deg`);
          }
          p.x = cur.x;
          p.y = cur.y;
          p.angleRad = cur.angleRad;
          p.phase = t.phase;
        }

        if (t.phase === 'waiting') continue;
        for (let j = i + 1; j < trains.length; j += 1) {
          const other = trains[j];
          if (other.phase === 'waiting') continue;
          for (const a of t.units) {
            for (const b of other.units) {
              assert.equal(
                TrainSim.obbOverlap(a, b, 0),
                false,
                `${cityName}: overlap between ${t.direction} and ${other.direction} at t=${(s * dt).toFixed(2)}s`
              );
            }
          }
        }
      }
    }

    assert.ok(phasesSeen.has('approaching'), `${cityName}: no approaching train observed`);
    assert.ok(phasesSeen.has('stopped'), `${cityName}: no stopped train observed`);
    assert.ok(phasesSeen.has('departing'), `${cityName}: no departing train observed`);
    const totalVisits = sim.trains.reduce((sum, t) => sum + t.stationVisits, 0);
    assert.ok(totalVisits >= 4, `${cityName}: expected multiple station visits, got ${totalVisits}`);
  }
});

test('city-map.ejs renders elevated railway and trains above cars, below icons/labels, with pointer-events none', async () => {
  const layout = computeCityLayout(
    LOCATIONS,
    buildResidentialLocations([{ id: 1, username: 'p1' }], 1),
    CITY.name
  );
  const roadGraph = buildRoadGraph(layout);
  const railway = buildRailway(layout, CITY.name, { roadGraph });

  const html = await ejs.renderFile(path.join(__dirname, '../views/city-map.ejs'), {
    city: CITY,
    cityLayout: layout,
    roadGraph,
    railway,
    houseMapLabel,
  });

  const idxTraffic = html.indexOf('id="city-traffic"');
  const idxRailway = html.indexOf('id="city-railway"');
  const idxTrains = html.indexOf('id="city-trains"');
  const idxMarkers = html.indexOf('id="city-markers"');
  const idxHouses = html.indexOf('id="house-markers"');
  const idxLabels = html.indexOf('id="city-dynamic-labels"');

  assert.ok(idxTraffic > 0 && idxRailway > idxTraffic, 'railway must draw above traffic');
  assert.ok(idxTrains > idxRailway, 'trains must draw above railway tracks');
  assert.ok(idxMarkers > idxTrains && idxHouses > idxTrains && idxLabels > idxTrains, 'icons and labels must stay above trains');
  assert.ok(html.includes('<g id="city-railway" pointer-events="none"'));
  assert.ok(html.includes('<g id="city-trains" pointer-events="none"'));
  assert.ok(html.includes('city-rail-bridge'));
  assert.ok(html.includes('data-label-kind="rail-town"'));
  assert.ok(html.includes('Gemini Town'));
  assert.ok(html.includes('Anti Gravity Land'));
  assert.ok(html.includes('Darbhanga'));
  assert.ok(html.includes('Omchester'));
  assert.ok(html.includes('src="/js/trainSim.js" defer'));
  assert.ok(html.includes('src="/js/citytrains.js" defer'));
});
