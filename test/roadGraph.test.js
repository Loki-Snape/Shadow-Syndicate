const test = require('node:test');
const assert = require('node:assert/strict');
const { CITY, LOCATIONS } = require('../game/world/claudetown');
const { buildResidentialLocations } = require('../game/world/residential');
const { computeCityLayout } = require('../game/world/mapLayout');
const {
  getClaudeTownRoads,
  buildRoadGraph,
  chooseNextEdge,
} = require('../game/world/roadGraph');

const SAMPLE_CITIES = [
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
];

function makePlayers(count) {
  const rows = [];
  for (let i = 1; i <= count; i += 1) {
    rows.push({ id: i, username: `driver_${i}` });
  }
  return rows;
}

function assertGraphConnectedAndComplete(graph, label) {
  assert.ok(graph.nodes.length > 0, `${label}: no nodes`);
  assert.ok(graph.edges.length > 0, `${label}: no edges`);

  // Every required road type is covered
  const kinds = new Set(graph.edges.map((e) => e.kind));
  for (const required of ['highway', 'ring', 'downtown', 'colony-main', 'colony-cross']) {
    assert.ok(kinds.has(required), `${label}: missing road kind '${required}'`);
  }

  // Every edge has valid node ids, positive length, and >= 2 points
  const nodeIds = new Set(graph.nodes.map((n) => n.id));
  const adj = new Map();
  for (const n of graph.nodes) adj.set(n.id, []);
  for (const e of graph.edges) {
    assert.ok(nodeIds.has(e.from), `${label}: edge ${e.id} missing from node`);
    assert.ok(nodeIds.has(e.to), `${label}: edge ${e.id} missing to node`);
    assert.ok(e.length > 0, `${label}: edge ${e.id} has non-positive length`);
    assert.ok(Array.isArray(e.points) && e.points.length >= 2, `${label}: edge ${e.id} missing points`);
    adj.get(e.from).push(e.to);
    adj.get(e.to).push(e.from);
  }

  // BFS connectivity check: single connected component
  const start = graph.nodes[0].id;
  const visited = new Set([start]);
  const queue = [start];
  while (queue.length > 0) {
    const cur = queue.shift();
    for (const next of adj.get(cur) || []) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  assert.equal(
    visited.size,
    graph.nodes.length,
    `${label}: road graph disconnected (${visited.size}/${graph.nodes.length} reachable)`
  );
}

test('Claude Town road graph is connected, covers every road type, and joins crossings', () => {
  const layout = computeCityLayout(
    LOCATIONS,
    buildResidentialLocations(makePlayers(10), 1),
    CITY.name
  );
  const graph = buildRoadGraph(layout);

  assertGraphConnectedAndComplete(graph, 'Claude Town');
  assert.ok(graph.drawRoads.length >= 9, 'shared Claude Town drawRoads should include highways and downtown roads');

  // Verify E-W and N-S highway crossing at center (1600, 1200) is split into a 4-way junction
  const centerNode = graph.nodes.find((n) => Math.hypot(n.x - 1600, n.y - 1200) < 3);
  assert.ok(centerNode, 'expected a junction node at the highway crossing (1600, 1200)');
  const incidentAtCenter = graph.edges.filter((e) => e.from === centerNode.id || e.to === centerNode.id);
  assert.equal(incidentAtCenter.length, 4, 'highway crossing should have 4 incident edges');

  // Verify E-W highway crossing with downtown road at (1100, 1200) is also a 4-way junction
  const westCross = graph.nodes.find((n) => Math.hypot(n.x - 1100, n.y - 1200) < 3);
  assert.ok(westCross, 'expected a junction node at (1100, 1200)');
  const incidentWestCross = graph.edges.filter((e) => e.from === westCross.id || e.to === westCross.id);
  assert.equal(incidentWestCross.length, 4, 'downtown/highway crossing at (1100, 1200) should have 4 edges');

  // Verify shared source matches getClaudeTownRoads output
  assert.deepEqual(graph.drawRoads, getClaudeTownRoads(layout));
});

test('procedural cities produce connected road graphs covering every road type and splitting crossings', () => {
  const houses = buildResidentialLocations(makePlayers(10), 1);
  for (const cityId of SAMPLE_CITIES) {
    const layout = computeCityLayout(LOCATIONS, houses, cityId);
    const graph = buildRoadGraph(layout);
    assertGraphConnectedAndComplete(graph, cityId);

    // Every colony cross-lane junction must split its main street into a node with degree >= 3
    for (const col of layout.colonies) {
      for (const lane of col.lanes.slice(1)) {
        const jNode = graph.nodes.find(
          (n) => Math.hypot(n.x - lane.junction.x, n.y - lane.junction.y) < 3.5
        );
        assert.ok(jNode, `${cityId}: missing junction node for ${col.id} lane ${lane.index}`);
        const deg = graph.edges.filter((e) => e.from === jNode.id || e.to === jNode.id).length;
        assert.ok(deg >= 3, `${cityId}: ${col.id} cross lane junction has degree ${deg} < 3`);
      }
    }
  }
});

test('chooseNextEdge never U-turns unless arriving at a dead end', () => {
  const e1 = { id: 1 };
  const e2 = { id: 2 };
  const e3 = { id: 3 };

  // Dead end (degree 1): must U-turn back onto current edge
  assert.equal(chooseNextEdge([e1], 1, () => 0), e1);
  assert.equal(chooseNextEdge([e1], 1, () => 0.99), e1);

  // Degree 2 junction: never picks current edge
  for (const r of [0, 0.25, 0.5, 0.75, 0.999]) {
    assert.equal(chooseNextEdge([e1, e2], 1, () => r), e2);
    assert.equal(chooseNextEdge([e1, e2], 2, () => r), e1);
  }

  // Degree 3 junction: picks randomly among non-current edges, never current edge
  const picked = new Set();
  for (let i = 0; i < 40; i += 1) {
    const rngVal = (i % 10) / 10;
    const choice = chooseNextEdge([e1, e2, e3], 2, () => rngVal);
    assert.notEqual(choice.id, 2, 'must not U-turn at a 3-way junction');
    picked.add(choice.id);
  }
  assert.deepEqual([...picked].sort(), [1, 3]);

  // Empty edge list returns null
  assert.equal(chooseNextEdge([], 1, () => 0), null);
});
