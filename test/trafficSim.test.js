const test = require('node:test');
const assert = require('node:assert/strict');
const { CITY, LOCATIONS } = require('../game/world/claudetown');
const { buildResidentialLocations } = require('../game/world/residential');
const { computeCityLayout } = require('../game/world/mapLayout');
const { buildRoadGraph } = require('../game/world/roadGraph');
const TrafficSim = require('../public/js/trafficSim');

function makeRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TEST_CITIES = [
  CITY.name,
  'neon-bay',
  'iron-ridge',
  'glass-port',
  'rust-vale',
  'salt-quay',
];

test('opposite lanes never overlap on width-12 colony streets or width-20 highways (including buses)', () => {
  const maxHalfWid = Math.max(...TrafficSim.VEHICLE_TYPES.map((t) => t.width / 2));
  const maxHalfLen = Math.max(...TrafficSim.VEHICLE_TYPES.map((t) => t.length / 2));

  for (const width of [12, 20]) {
    const offset = TrafficSim.laneOffsetForWidth(width);
    assert.ok(offset + maxHalfWid <= width / 2, `width ${width}: vehicle exceeds road edge`);
    assert.ok(offset - maxHalfWid > 0.5, `width ${width}: opposite lanes too close`);

    const edge = {
      id: 0,
      from: 0,
      to: 1,
      width,
      points: [{ x: 0, y: 0 }, { x: 200, y: 0 }],
      _segs: [{ ax: 0, ay: 0, dx: 200, dy: 0, ux: 1, uy: 0, start: 0, len: 200 }],
      _totalLen: 200,
    };
    const forward = TrafficSim.sampleEdgePose(edge, 100, 1);
    const backward = TrafficSim.sampleEdgePose(edge, 100, -1);
    const boxA = { x: forward.x, y: forward.y, angleRad: forward.angleRad, halfLen: maxHalfLen, halfWid: maxHalfWid };
    const boxB = { x: backward.x, y: backward.y, angleRad: backward.angleRad, halfLen: maxHalfLen, halfWid: maxHalfWid };
    assert.equal(TrafficSim.obbOverlap(boxA, boxB, 0), false, `width ${width}: opposite buses overlap`);
  }
});

test('junction clustering merges short edges shorter than CLUSTER_DIST into one cluster', () => {
  const layout = computeCityLayout(
    LOCATIONS,
    buildResidentialLocations([{ id: 1, username: 'p1' }], 1),
    CITY.name
  );
  const graph = buildRoadGraph(layout);
  const shortEdges = graph.edges.filter((e) => e.length < TrafficSim.CLUSTER_DIST);
  assert.ok(shortEdges.length > 0, 'expected at least one short edge in Claude Town');

  const sim = TrafficSim.createSimulation(graph, { rng: makeRng(42) });
  for (const se of shortEdges) {
    assert.equal(
      sim.drivingEdges.some((e) => e.id === se.id),
      false,
      `short edge ${se.id} (len ${se.length}) should be absorbed inside a cluster`
    );
  }
});

test('spawn places vehicles without overlaps and uses fewer if they do not fit', () => {
  const layout = computeCityLayout(
    LOCATIONS,
    buildResidentialLocations([{ id: 1, username: 'p1' }], 1),
    CITY.name
  );
  const graph = buildRoadGraph(layout);
  const sim = TrafficSim.createSimulation(graph, { rng: makeRng(7) });
  sim.spawn(52);
  assert.ok(sim.vehicles.length > 0);
  for (let i = 0; i < sim.vehicles.length; i += 1) {
    for (let j = i + 1; j < sim.vehicles.length; j += 1) {
      assert.equal(
        TrafficSim.obbOverlap(sim.vehicles[i], sim.vehicles[j], 0),
        false,
        `spawn overlap between vehicle ${sim.vehicles[i].id} and ${sim.vehicles[j].id}`
      );
    }
  }

  // Tiny single road: requesting 50 vehicles must fit fewer with zero overlaps
  const tinyGraph = {
    nodes: [{ id: 0, x: 0, y: 0 }, { id: 1, x: 90, y: 0 }],
    edges: [{ id: 0, from: 0, to: 1, kind: 'colony-main', width: 12, length: 90, points: [{ x: 0, y: 0 }, { x: 90, y: 0 }] }],
  };
  const tinySim = TrafficSim.createSimulation(tinyGraph, { rng: makeRng(9) });
  tinySim.spawn(50);
  assert.ok(tinySim.vehicles.length < 50, 'tiny road should spawn fewer than 50 vehicles');
  for (let i = 0; i < tinySim.vehicles.length; i += 1) {
    for (let j = i + 1; j < tinySim.vehicles.length; j += 1) {
      assert.equal(TrafficSim.obbOverlap(tinySim.vehicles[i], tinySim.vehicles[j], 0), false);
    }
  }
});

test('120-second seeded simulation has zero OBB overlaps, no jumps, smooth turns, and no vehicle stuck > 15s across Claude Town and 5 other cities', () => {
  const houses = buildResidentialLocations([{ id: 1, username: 'p1' }], 1);
  const dt = 0.05;
  const steps = Math.round(120 / dt);

  for (let ci = 0; ci < TEST_CITIES.length; ci += 1) {
    const cityName = TEST_CITIES[ci];
    const layout = computeCityLayout(LOCATIONS, houses, cityName);
    const graph = buildRoadGraph(layout);
    const sim = TrafficSim.createSimulation(graph, { rng: makeRng(1000 + ci * 73) });
    const target = cityName === CITY.name ? 52 : 68;
    sim.spawn(target);
    assert.ok(sim.vehicles.length >= 20, `${cityName}: too few vehicles spawned`);

    const prev = sim.vehicles.map((v) => ({ x: v.x, y: v.y, angleRad: v.angleRad }));
    let maxStepDist = 0;
    let maxAngleDeg = 0;
    let maxWait = 0;

    for (let s = 0; s < steps; s += 1) {
      sim.step(dt);
      const vs = sim.vehicles;
      for (let i = 0; i < vs.length; i += 1) {
        const v = vs[i];
        const moveDist = Math.hypot(v.x - prev[i].x, v.y - prev[i].y);
        let da = Math.abs(v.angleRad - prev[i].angleRad);
        while (da > Math.PI) da = Math.abs(da - Math.PI * 2);
        const daDeg = (da * 180) / Math.PI;

        if (moveDist > maxStepDist) maxStepDist = moveDist;
        if (daDeg > maxAngleDeg) maxAngleDeg = daDeg;
        if (v.waitTime > maxWait) maxWait = v.waitTime;

        assert.ok(
          moveDist <= 5.5,
          `${cityName}: vehicle ${v.id} (${v.kind}) jumped ${moveDist.toFixed(2)}px at t=${(s * dt).toFixed(2)}s`
        );
        assert.ok(
          daDeg <= 30,
          `${cityName}: vehicle ${v.id} (${v.kind}) rotated ${daDeg.toFixed(1)}deg at t=${(s * dt).toFixed(2)}s`
        );
        assert.ok(
          v.waitTime <= 15,
          `${cityName}: vehicle ${v.id} (${v.kind}) stuck for ${v.waitTime.toFixed(2)}s at (${v.x.toFixed(1)}, ${v.y.toFixed(1)})`
        );

        prev[i].x = v.x;
        prev[i].y = v.y;
        prev[i].angleRad = v.angleRad;

        for (let j = i + 1; j < vs.length; j += 1) {
          assert.equal(
            TrafficSim.obbOverlap(v, vs[j], 0),
            false,
            `${cityName}: OBB overlap between ${v.id} (${v.kind}) and ${vs[j].id} (${vs[j].kind}) at t=${(s * dt).toFixed(2)}s`
          );
        }
      }
    }

    assert.ok(maxStepDist > 0 && maxStepDist <= 5.5);
    assert.ok(maxAngleDeg <= 30);
    assert.ok(maxWait <= 15);
  }
});
