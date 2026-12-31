const SNAP_EPS = 2.5;
const RING_ARC_STEPS = 12;

function distPointToSeg(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return { dist: Math.hypot(px - x1, py - y1), t: 0, x: x1, y: y1 };
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  const x = x1 + t * dx;
  const y = y1 + t * dy;
  return { dist: Math.hypot(px - x, py - y), t, x, y };
}

function segmentIntersectionParams(a, b, c, d) {
  const rX = b.x - a.x;
  const rY = b.y - a.y;
  const sX = d.x - c.x;
  const sY = d.y - c.y;
  const denom = rX * sY - rY * sX;
  if (Math.abs(denom) < 1e-7) return null;
  const qpX = c.x - a.x;
  const qpY = c.y - a.y;
  const t = (qpX * sY - qpY * sX) / denom;
  const u = (qpX * rY - qpY * rX) / denom;
  if (t >= -1e-6 && t <= 1 + 1e-6 && u >= -1e-6 && u <= 1 + 1e-6) {
    const tc = Math.max(0, Math.min(1, t));
    const uc = Math.max(0, Math.min(1, u));
    return { t: tc, u: uc };
  }
  return null;
}

function round1(n) {
  return Number(n.toFixed(1));
}

function polylineLength(points) {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  return Number(total.toFixed(1));
}

function pointsToSvgPath(points, closed = false) {
  if (!points.length) return '';
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length; i += 1) {
    d += ` L ${points[i].x} ${points[i].y}`;
  }
  if (closed) d += ' Z';
  return d;
}

// Samples Claude Town's rounded-rectangle ring road cleanly matching `buildRingRoadPath`
function sampleRoundedRectRing(ringRoad) {
  const { left, right, top, bottom, r } = ringRoad;
  const pts = [];
  const pushArc = (cx, cy, startDeg, endDeg) => {
    for (let i = 0; i <= RING_ARC_STEPS; i += 1) {
      const deg = startDeg + ((endDeg - startDeg) * i) / RING_ARC_STEPS;
      const rad = (deg * Math.PI) / 180;
      pts.push({
        x: round1(cx + r * Math.cos(rad)),
        y: round1(cy + r * Math.sin(rad)),
      });
    }
  };
  // Top-right corner, bottom-right, bottom-left, top-left (clockwise)
  pushArc(right - r, top + r, -90, 0);
  pushArc(right - r, bottom - r, 0, 90);
  pushArc(left + r, bottom - r, 90, 180);
  pushArc(left + r, top + r, 180, 270);
  return pts;
}

// Finds exact intersection/contact of a line with Claude Town's rounded-rect ring top/bottom edge
function ringYAtX(ringRoad, x, isTop) {
  const { left, right, top, bottom, r } = ringRoad;
  if (x >= left + r && x <= right - r) {
    return isTop ? top : bottom;
  }
  const cx = x < left + r ? left + r : right - r;
  const cy = isTop ? top + r : bottom - r;
  const dx = Math.min(r, Math.abs(x - cx));
  const dy = Math.sqrt(Math.max(0, r * r - dx * dx));
  return round1(isTop ? cy - dy : cy + dy);
}

/**
 * Single shared source for Claude Town's highways and internal downtown roads.
 * Used both by views/city-map.ejs (drawing) and buildRoadGraph (traffic).
 */
function getClaudeTownRoads(cityLayout) {
  const dx = cityLayout.downtownOffset.x;
  const dy = cityLayout.downtownOffset.y;
  const roadW = cityLayout.roadStroke || 20;
  const ring = cityLayout.ringRoad;

  const ewHighway = [
    { x: cityLayout.outposts['outpost-west'].x, y: cityLayout.center.y },
    { x: cityLayout.outposts['outpost-east'].x, y: cityLayout.center.y },
  ];
  const nsHighway = [
    { x: cityLayout.center.x, y: cityLayout.outposts['outpost-north'].y },
    { x: cityLayout.center.x, y: cityLayout.outposts['outpost-south'].y },
  ];

  // Downtown roads snapped cleanly onto the rounded-rectangle ring edges (no overhang)
  const dtWestX = dx + 300;
  const dtEastTopX = dx + 1300;
  const dtEastBotX = dx + 1330;
  const dtSouthWestX = dx + 420;

  const downtownRoads = [
    {
      id: 'ct-dt-north-ave',
      kind: 'downtown',
      width: roadW,
      points: [
        { x: dx + 300, y: dy + 240 },
        { x: dx + 1050, y: dy + 240 },
        { x: dx + 1300, y: dy + 220 },
      ],
    },
    {
      id: 'ct-dt-south-ave',
      kind: 'downtown',
      width: roadW,
      points: [
        { x: dx + 300, y: dy + 560 },
        { x: dx + 420, y: dy + 740 },
        { x: dx + 800, y: dy + 690 },
        { x: dx + 1070, y: dy + 710 },
        { x: dx + 1330, y: dy + 700 },
      ],
    },
    {
      id: 'ct-dt-west-link',
      kind: 'downtown',
      width: roadW,
      points: [
        { x: dtWestX, y: ringYAtX(ring, dtWestX, true) },
        { x: dtWestX, y: dy + 560 },
      ],
    },
    {
      id: 'ct-dt-mid-west',
      kind: 'downtown',
      width: roadW,
      points: [
        { x: dx + 550, y: dy + 240 },
        { x: dx + 550, y: dy + 450 },
      ],
    },
    {
      id: 'ct-dt-mid-east',
      kind: 'downtown',
      width: roadW,
      points: [
        { x: dx + 1050, y: dy + 240 },
        { x: dx + 1070, y: dy + 710 },
      ],
    },
    {
      id: 'ct-dt-east-link',
      kind: 'downtown',
      width: roadW,
      points: [
        { x: dtEastTopX, y: ringYAtX(ring, dtEastTopX, true) },
        { x: dtEastBotX, y: ringYAtX(ring, dtEastBotX, false) },
      ],
    },
    {
      id: 'ct-dt-sw-link',
      kind: 'downtown',
      width: roadW,
      points: [
        { x: dtSouthWestX, y: dy + 740 },
        { x: dtSouthWestX, y: ringYAtX(ring, dtSouthWestX, false) },
      ],
    },
  ];

  const highways = [
    { id: 'ct-hwy-ew', kind: 'highway', width: roadW, points: ewHighway },
    { id: 'ct-hwy-ns', kind: 'highway', width: roadW, points: nsHighway },
  ];

  return [...highways, ...downtownRoads].map((r) => ({
    ...r,
    path: pointsToSvgPath(r.points, false),
  }));
}

function extractRawRoads(cityLayout) {
  const roadW = cityLayout.roadStroke || 20;
  const streetW = cityLayout.sideStreetStroke || 12;
  const raw = [];
  let drawRoads = [];

  if (cityLayout.procedural) {
    for (const spoke of cityLayout.spokes || []) {
      raw.push({ id: spoke.id, kind: 'highway', width: roadW, points: spoke.points });
    }
    if (cityLayout.ringRoad && Array.isArray(cityLayout.ringRoad.points)) {
      raw.push({
        id: 'ring-road',
        kind: 'ring',
        width: roadW,
        closed: true,
        points: cityLayout.ringRoad.points,
      });
    }
    for (const road of cityLayout.downtownRoads || []) {
      raw.push({ id: road.id, kind: 'downtown', width: roadW, points: road.points });
    }
  } else {
    drawRoads = getClaudeTownRoads(cityLayout);
    for (const road of drawRoads) {
      raw.push({ id: road.id, kind: road.kind, width: road.width, points: road.points });
    }
    const ringPts = sampleRoundedRectRing(cityLayout.ringRoad);
    raw.push({
      id: 'ring-road',
      kind: 'ring',
      width: roadW,
      closed: true,
      points: ringPts,
    });
  }

  for (const col of cityLayout.colonies || []) {
    for (const lane of col.lanes || []) {
      raw.push({
        id: `${col.id}-lane-${lane.index}`,
        kind: lane.kind === 'main' ? 'colony-main' : 'colony-cross',
        width: streetW,
        points: lane.points,
      });
    }
  }

  return { raw, drawRoads };
}

/**
 * Builds a connected undirected road graph covering every drawn road:
 * highways/spokes, ring road, downtown roads, colony main streets, and cross lanes.
 * Splits segments at all crossings and T-junctions so vehicles can turn there.
 */
function buildRoadGraph(cityLayout) {
  const { raw, drawRoads } = extractRawRoads(cityLayout);

  // Flatten polylines into base segments
  const baseSegs = [];
  for (const road of raw) {
    const pts = road.points || [];
    if (pts.length < 2) continue;
    const count = road.closed ? pts.length : pts.length - 1;
    for (let i = 0; i < count; i += 1) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      if (Math.hypot(b.x - a.x, b.y - a.y) < 0.5) continue;
      baseSegs.push({
        a: { x: a.x, y: a.y },
        b: { x: b.x, y: b.y },
        kind: road.kind,
        width: road.width,
        roadId: road.id,
        splits: [0, 1],
      });
    }
  }

  // 1. Exact segment-segment intersections (crossings and touching T-junctions)
  for (let i = 0; i < baseSegs.length; i += 1) {
    const s1 = baseSegs[i];
    for (let j = i + 1; j < baseSegs.length; j += 1) {
      const s2 = baseSegs[j];
      const hit = segmentIntersectionParams(s1.a, s1.b, s2.a, s2.b);
      if (hit) {
        s1.splits.push(hit.t);
        s2.splits.push(hit.u);
      }
    }
  }

  // 2. Near-touching T-junction snap (handles rounded-rect ring arc chords <= SNAP_EPS)
  for (let i = 0; i < baseSegs.length; i += 1) {
    const s1 = baseSegs[i];
    const endpoints = [s1.a, s1.b];
    for (const ep of endpoints) {
      for (let j = 0; j < baseSegs.length; j += 1) {
        if (i === j) continue;
        const s2 = baseSegs[j];
        if (s1.roadId === s2.roadId) continue;
        const res = distPointToSeg(ep.x, ep.y, s2.a.x, s2.a.y, s2.b.x, s2.b.y);
        if (res.dist <= SNAP_EPS && res.dist > 0.01) {
          s2.splits.push(res.t);
        }
      }
    }
  }

  // Node registry merging points within SNAP_EPS
  const nodes = [];
  const getOrCreateNode = (pt) => {
    let bestId = -1;
    let bestDist = SNAP_EPS;
    for (let i = 0; i < nodes.length; i += 1) {
      const d = Math.hypot(nodes[i].x - pt.x, nodes[i].y - pt.y);
      if (d <= bestDist) {
        bestDist = d;
        bestId = i;
      }
    }
    if (bestId !== -1) return bestId;
    const id = nodes.length;
    nodes.push({ id, x: round1(pt.x), y: round1(pt.y) });
    return id;
  };

  // Emit split elementary edges
  const rawEdges = [];
  const seenEdgeKey = new Set();
  for (const seg of baseSegs) {
    const segLen = Math.hypot(seg.b.x - seg.a.x, seg.b.y - seg.a.y);
    const sorted = seg.splits.slice().sort((x, y) => x - y);
    const unique = [sorted[0]];
    for (let k = 1; k < sorted.length; k += 1) {
      if ((sorted[k] - unique[unique.length - 1]) * segLen >= 0.5) {
        unique.push(sorted[k]);
      }
    }
    for (let k = 1; k < unique.length; k += 1) {
      const t0 = unique[k - 1];
      const t1 = unique[k];
      const p0 = { x: seg.a.x + (seg.b.x - seg.a.x) * t0, y: seg.a.y + (seg.b.y - seg.a.y) * t0 };
      const p1 = { x: seg.a.x + (seg.b.x - seg.a.x) * t1, y: seg.a.y + (seg.b.y - seg.a.y) * t1 };
      const from = getOrCreateNode(p0);
      const to = getOrCreateNode(p1);
      if (from === to) continue;
      const key = from < to ? `${from}-${to}` : `${to}-${from}`;
      if (seenEdgeKey.has(key)) continue;
      seenEdgeKey.add(key);
      rawEdges.push({
        from,
        to,
        kind: seg.kind,
        width: seg.width,
        roadId: seg.roadId,
        points: [
          { x: nodes[from].x, y: nodes[from].y },
          { x: nodes[to].x, y: nodes[to].y },
        ],
      });
    }
  }

  // Compact degree-2 vertices within the same roadId/kind into smooth polyline edges
  const incCount = new Array(nodes.length).fill(0);
  const incMap = Array.from({ length: nodes.length }, () => []);
  rawEdges.forEach((e, idx) => {
    incCount[e.from] += 1;
    incCount[e.to] += 1;
    incMap[e.from].push(idx);
    incMap[e.to].push(idx);
  });

  const canCompactNode = (nodeId) => {
    if (incCount[nodeId] !== 2) return false;
    const eA = rawEdges[incMap[nodeId][0]];
    const eB = rawEdges[incMap[nodeId][1]];
    return eA.roadId === eB.roadId && eA.kind === eB.kind;
  };

  const usedEdge = new Array(rawEdges.length).fill(false);
  const compactedEdges = [];

  const traceFrom = (startNode, startEdgeIdx) => {
    const firstEdge = rawEdges[startEdgeIdx];
    usedEdge[startEdgeIdx] = true;
    let prevNode = startNode;
    let curNode = firstEdge.from === startNode ? firstEdge.to : firstEdge.from;
    const pts = [
      { x: nodes[startNode].x, y: nodes[startNode].y },
      { x: nodes[curNode].x, y: nodes[curNode].y },
    ];

    while (canCompactNode(curNode) && curNode !== startNode) {
      const options = incMap[curNode];
      const nextEdgeIdx = options[0] === startEdgeIdx && usedEdge[options[0]]
        ? options[1]
        : !usedEdge[options[0]]
          ? options[0]
          : options[1];
      if (usedEdge[nextEdgeIdx]) break;
      const nextEdge = rawEdges[nextEdgeIdx];
      usedEdge[nextEdgeIdx] = true;
      prevNode = curNode;
      curNode = nextEdge.from === prevNode ? nextEdge.to : nextEdge.from;
      pts.push({ x: nodes[curNode].x, y: nodes[curNode].y });
    }

    compactedEdges.push({
      id: compactedEdges.length,
      from: startNode,
      to: curNode,
      kind: firstEdge.kind,
      width: firstEdge.width,
      roadId: firstEdge.roadId,
      length: polylineLength(pts),
      points: pts,
    });
  };

  // Start traces from non-compactable junction/endpoint nodes first
  for (let nId = 0; nId < nodes.length; nId += 1) {
    if (canCompactNode(nId)) continue;
    for (const eIdx of incMap[nId]) {
      if (!usedEdge[eIdx]) traceFrom(nId, eIdx);
    }
  }
  // Handle any pure closed loop with zero junctions
  for (let eIdx = 0; eIdx < rawEdges.length; eIdx += 1) {
    if (!usedEdge[eIdx]) traceFrom(rawEdges[eIdx].from, eIdx);
  }

  // Re-index only active nodes referenced by compactedEdges
  const oldToNew = new Map();
  const compactNodes = [];
  const remapNode = (oldId) => {
    if (oldToNew.has(oldId)) return oldToNew.get(oldId);
    const newId = compactNodes.length;
    oldToNew.set(oldId, newId);
    compactNodes.push({ id: newId, x: nodes[oldId].x, y: nodes[oldId].y });
    return newId;
  };

  const finalEdges = compactedEdges.map((e, idx) => ({
    id: idx,
    from: remapNode(e.from),
    to: remapNode(e.to),
    kind: e.kind,
    width: e.width,
    length: e.length,
    points: e.points,
  }));

  return {
    nodes: compactNodes,
    edges: finalEdges,
    drawRoads,
  };
}

/**
 * Picks the next edge at a junction node.
 * Never U-turns onto currentEdgeId unless arrivalNodeId is a dead end (degree 1).
 */
function chooseNextEdge(incidentEdges, currentEdgeId, rng = Math.random) {
  if (!Array.isArray(incidentEdges) || incidentEdges.length === 0) return null;
  if (incidentEdges.length === 1) return incidentEdges[0];
  const choices = incidentEdges.filter((e) => e.id !== currentEdgeId);
  const pool = choices.length ? choices : incidentEdges;
  const idx = Math.floor(rng() * pool.length);
  return pool[Math.max(0, Math.min(pool.length - 1, idx))];
}

module.exports = {
  SNAP_EPS,
  getClaudeTownRoads,
  buildRoadGraph,
  chooseNextEdge,
};
