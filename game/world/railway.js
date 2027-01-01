const { hashSeed, createRng, randRange } = require('./colonies');
const { buildRoadGraph } = require('./roadGraph');
const { CITIES, getCity, getNeighbour } = require('./worldMap');

const TOWNS = CITIES.map((c) => c.name);

const DIRECTIONS = ['N', 'E', 'S', 'W'];

// Visual & geometric clearance constants (SVG world units)
const TRACK_HALF_WIDTH = 7.5;
const PLOT_RADIUS = 26;
const PLOT_CLEAR_RADIUS = 36; // plot (26) + track half (7.5) + buffer (2.5)
const LANDMARK_RADIUS = 36;
const LANDMARK_CLEAR_RADIUS = 48; // landmark (36) + track half (7.5) + buffer (4.5)
const OUTPOST_CLEAR_RADIUS = 56;
const STREET_CLEAR_RADIUS = 18; // colony street half (6) + track half (7.5) + buffer (4.5)
const TURNING_CIRCLE_CLEAR_PAD = 11;
const TRACK_SEPARATION_DIST = 42;
const STATION_EXIT_RADIUS = 96; // Ignore own station & close switchyard fan-out for track separation

// Min-heap for fast deterministic A*
class MinHeap {
  constructor() {
    this.items = [];
  }
  get size() {
    return this.items.length;
  }
  push(node) {
    const arr = this.items;
    arr.push(node);
    let i = arr.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (arr[p].f <= arr[i].f) break;
      const tmp = arr[p];
      arr[p] = arr[i];
      arr[i] = tmp;
      i = p;
    }
  }
  pop() {
    const arr = this.items;
    if (arr.length === 0) return null;
    const top = arr[0];
    const last = arr.pop();
    if (arr.length > 0) {
      arr[0] = last;
      let i = 0;
      const n = arr.length;
      while (true) {
        const l = (i << 1) + 1;
        const r = l + 1;
        let smallest = i;
        if (l < n && arr[l].f < arr[smallest].f) smallest = l;
        if (r < n && arr[r].f < arr[smallest].f) smallest = r;
        if (smallest === i) break;
        const tmp = arr[i];
        arr[i] = arr[smallest];
        arr[smallest] = tmp;
        i = smallest;
      }
    }
    return top;
  }
}

function round1(n) {
  return Number(n.toFixed(1));
}

function normalizeCityKey(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ');
}

function getNextTownNames(cityName) {
  const city = getCity(cityName);
  if (city) {
    return {
      N: getNeighbour(city.id, 'N').name,
      E: getNeighbour(city.id, 'E').name,
      S: getNeighbour(city.id, 'S').name,
      W: getNeighbour(city.id, 'W').name,
    };
  }
  const key = normalizeCityKey(cityName);
  const others = TOWNS.filter((t) => normalizeCityKey(t) !== key);
  return {
    N: others[0],
    E: others[1],
    S: others[2],
    W: others[3],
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

function minDistToPolyline(pt, points) {
  let min = Infinity;
  for (let i = 1; i < points.length; i += 1) {
    const d = distPointToSeg(
      pt.x,
      pt.y,
      points[i - 1].x,
      points[i - 1].y,
      points[i].x,
      points[i].y
    );
    if (d < min) min = d;
  }
  return min;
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
  if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
    return { t, u };
  }
  return null;
}

function evalCubic(p0, p1, p2, p3, t) {
  const u = 1 - t;
  const u2 = u * u;
  const t2 = t * t;
  const b0 = u2 * u;
  const b1 = 3 * u2 * t;
  const b2 = 3 * u * t2;
  const b3 = t2 * t;
  return {
    x: round1(b0 * p0.x + b1 * p1.x + b2 * p2.x + b3 * p3.x),
    y: round1(b0 * p0.y + b1 * p1.y + b2 * p2.y + b3 * p3.y),
  };
}

// Parse M x y (C x1 y1 x2 y2 x y)+ river SVG path into a sampled polyline
function parseRiverPath(pathStr) {
  if (typeof pathStr !== 'string' || !pathStr.trim()) return [];
  const tokens = pathStr.match(/[MC]|-?\d+(?:\.\d+)?/g);
  if (!tokens) return [];
  const pts = [];
  let i = 0;
  let cur = { x: 0, y: 0 };
  while (i < tokens.length) {
    const cmd = tokens[i];
    if (cmd === 'M') {
      cur = { x: Number(tokens[i + 1]), y: Number(tokens[i + 2]) };
      pts.push(cur);
      i += 3;
    } else if (cmd === 'C') {
      const p1 = { x: Number(tokens[i + 1]), y: Number(tokens[i + 2]) };
      const p2 = { x: Number(tokens[i + 3]), y: Number(tokens[i + 4]) };
      const p3 = { x: Number(tokens[i + 5]), y: Number(tokens[i + 6]) };
      const steps = 16;
      for (let s = 1; s <= steps; s += 1) {
        pts.push(evalCubic(cur, p1, p2, p3, s / steps));
      }
      cur = p3;
      i += 7;
    } else {
      i += 1;
    }
  }
  return pts;
}

function getRiverPolyline(cityLayout) {
  if (Array.isArray(cityLayout.riverPoints) && cityLayout.riverPoints.length >= 2) {
    return {
      points: cityLayout.riverPoints,
      halfWidth:
        cityLayout.riverBounds && typeof cityLayout.riverBounds.halfWidth === 'number'
          ? cityLayout.riverBounds.halfWidth
          : 26,
    };
  }
  return {
    points: parseRiverPath(cityLayout.riverPath),
    halfWidth: 24,
  };
}

function polylineLength(points) {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  return Number(total.toFixed(1));
}

function pointsToSvgPath(points) {
  if (!points.length) return '';
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length; i += 1) {
    d += ` L ${points[i].x} ${points[i].y}`;
  }
  return d;
}

function samplePolylineAtS(points, cumLens, targetS) {
  const total = cumLens[cumLens.length - 1];
  const s = Math.max(0, Math.min(total, targetS));
  for (let i = 1; i < cumLens.length; i += 1) {
    if (s <= cumLens[i]) {
      const span = cumLens[i] - cumLens[i - 1];
      const f = span > 1e-6 ? (s - cumLens[i - 1]) / span : 0;
      const a = points[i - 1];
      const b = points[i];
      return {
        x: round1(a.x + (b.x - a.x) * f),
        y: round1(a.y + (b.y - a.y) * f),
      };
    }
  }
  const last = points[points.length - 1];
  return { x: last.x, y: last.y };
}

function buildCumLens(points) {
  const cum = [0];
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    cum.push(total);
  }
  return cum;
}

function slicePolyline(points, cumLens, startS, endS) {
  const out = [samplePolylineAtS(points, cumLens, startS)];
  for (let i = 1; i < points.length - 1; i += 1) {
    if (cumLens[i] > startS + 0.5 && cumLens[i] < endS - 0.5) {
      out.push({ x: points[i].x, y: points[i].y });
    }
  }
  out.push(samplePolylineAtS(points, cumLens, endS));
  return out;
}

function collectObstacles(cityLayout, station) {
  const plots = [];
  const allPlots = [...(cityLayout.houses || []), ...(cityLayout.emptyPlots || [])];
  for (const p of allPlots) {
    plots.push({ x: p.x, y: p.y, r: PLOT_CLEAR_RADIUS, id: p.plotKey || p.id });
  }

  const landmarks = [];
  for (const d of cityLayout.downtown || []) {
    if (d.id === 'railway') continue;
    const isOutpost = d.kind === 'outpost';
    landmarks.push({
      x: d.x,
      y: d.y,
      r: isOutpost ? OUTPOST_CLEAR_RADIUS : LANDMARK_CLEAR_RADIUS,
      id: d.id,
      isOutpost,
    });
  }

  const streets = [];
  const turningCircles = [];
  for (const col of cityLayout.colonies || []) {
    for (const lane of col.lanes || []) {
      if (Array.isArray(lane.points) && lane.points.length >= 2) {
        streets.push({
          points: lane.points,
          r: STREET_CLEAR_RADIUS,
          id: `${col.id}-lane-${lane.index}`,
        });
      }
      for (const tc of lane.turningCircles || []) {
        turningCircles.push({
          x: tc.x,
          y: tc.y,
          r: tc.r + TURNING_CIRCLE_CLEAR_PAD,
          id: `${col.id}-tc`,
        });
      }
    }
  }

  return { plots, landmarks, streets, turningCircles, station };
}

function isSegmentClear(a, b, obstacles, existingTracks, options = {}) {
  const pad = options.pad || 0;
  const station = obstacles.station;
  const segMinX = Math.min(a.x, b.x);
  const segMaxX = Math.max(a.x, b.x);
  const segMinY = Math.min(a.y, b.y);
  const segMaxY = Math.max(a.y, b.y);

  for (const p of obstacles.plots) {
    const rad = p.r + pad;
    if (p.x + rad < segMinX || p.x - rad > segMaxX || p.y + rad < segMinY || p.y - rad > segMaxY) {
      continue;
    }
    if (distPointToSeg(p.x, p.y, a.x, a.y, b.x, b.y) < rad) {
      return false;
    }
  }

  for (const lm of obstacles.landmarks) {
    const rad = lm.r + pad;
    if (lm.x + rad < segMinX || lm.x - rad > segMaxX || lm.y + rad < segMinY || lm.y - rad > segMaxY) {
      continue;
    }
    if (distPointToSeg(lm.x, lm.y, a.x, a.y, b.x, b.y) < rad) {
      return false;
    }
  }

  for (const tc of obstacles.turningCircles) {
    const rad = tc.r + pad;
    if (tc.x + rad < segMinX || tc.x - rad > segMaxX || tc.y + rad < segMinY || tc.y - rad > segMaxY) {
      continue;
    }
    if (distPointToSeg(tc.x, tc.y, a.x, a.y, b.x, b.y) < rad) {
      return false;
    }
  }

  for (const st of obstacles.streets) {
    const rad = st.r + pad;
    const pts = st.points;
    for (let i = 1; i < pts.length; i += 1) {
      const c = pts[i - 1];
      const d = pts[i];
      if (
        Math.max(c.x, d.x) + rad < segMinX ||
        Math.min(c.x, d.x) - rad > segMaxX ||
        Math.max(c.y, d.y) + rad < segMinY ||
        Math.min(c.y, d.y) - rad > segMaxY
      ) {
        continue;
      }
      if (segmentIntersectionParams(a, b, c, d)) return false;
      if (
        distPointToSeg(a.x, a.y, c.x, c.y, d.x, d.y) < rad ||
        distPointToSeg(b.x, b.y, c.x, c.y, d.x, d.y) < rad ||
        distPointToSeg(c.x, c.y, a.x, a.y, b.x, b.y) < rad ||
        distPointToSeg(d.x, d.y, a.x, a.y, b.x, b.y) < rad
      ) {
        return false;
      }
    }
  }

  if (options.avoidTracks && Array.isArray(existingTracks)) {
    const midX = (a.x + b.x) / 2;
    const midY = (a.y + b.y) / 2;
    const nearStation = Math.hypot(midX - station.x, midY - station.y) < STATION_EXIT_RADIUS;
    if (!nearStation) {
      for (const tr of existingTracks) {
        const pts = tr.points;
        for (let i = 1; i < pts.length; i += 1) {
          const c = pts[i - 1];
          const d = pts[i];
          if (
            Math.hypot((c.x + d.x) / 2 - station.x, (c.y + d.y) / 2 - station.y) <
            STATION_EXIT_RADIUS
          ) {
            continue;
          }
          if (
            Math.max(c.x, d.x) + TRACK_SEPARATION_DIST < segMinX ||
            Math.min(c.x, d.x) - TRACK_SEPARATION_DIST > segMaxX ||
            Math.max(c.y, d.y) + TRACK_SEPARATION_DIST < segMinY ||
            Math.min(c.y, d.y) - TRACK_SEPARATION_DIST > segMaxY
          ) {
            continue;
          }
          if (segmentIntersectionParams(a, b, c, d)) return false;
          if (
            distPointToSeg(a.x, a.y, c.x, c.y, d.x, d.y) < TRACK_SEPARATION_DIST ||
            distPointToSeg(b.x, b.y, c.x, c.y, d.x, d.y) < TRACK_SEPARATION_DIST
          ) {
            return false;
          }
        }
      }
    }
  }

  return true;
}

function isPointClear(pt, obstacles, pad = 0) {
  for (const p of obstacles.plots) {
    if (Math.hypot(pt.x - p.x, pt.y - p.y) < p.r + pad) return false;
  }
  for (const lm of obstacles.landmarks) {
    if (Math.hypot(pt.x - lm.x, pt.y - lm.y) < lm.r + pad) return false;
  }
  for (const tc of obstacles.turningCircles) {
    if (Math.hypot(pt.x - tc.x, pt.y - tc.y) < tc.r + pad) return false;
  }
  for (const st of obstacles.streets) {
    if (minDistToPolyline(pt, st.points) < st.r + pad) return false;
  }
  return true;
}

function chooseExitTarget(direction, station, cityLayout, rng, obstacles) {
  const W = cityLayout.viewBox.width;
  const H = cityLayout.viewBox.height;
  const margin = Math.round(direction === 'N' || direction === 'S' ? W * 0.14 : H * 0.14);

  let base;
  if (direction === 'N') base = { x: station.x + randRange(rng, -240, 240), y: 0 };
  else if (direction === 'S') base = { x: station.x + randRange(rng, -240, 240), y: H };
  else if (direction === 'E') base = { x: W, y: station.y + randRange(rng, -200, 200) };
  else base = { x: 0, y: station.y + randRange(rng, -200, 200) };

  const clampTarget = (pt) => {
    if (direction === 'N' || direction === 'S') {
      return { x: Math.round(Math.max(margin, Math.min(W - margin, pt.x))), y: pt.y };
    }
    return { x: pt.x, y: Math.round(Math.max(margin, Math.min(H - margin, pt.y))) };
  };

  base = clampTarget(base);
  // Nudge target away from any outpost or landmark near the edge
  if (isPointClear(base, obstacles, 14)) return base;
  for (let offset = 70; offset <= 700; offset += 70) {
    for (const sign of [1, -1]) {
      const cand =
        direction === 'N' || direction === 'S'
          ? clampTarget({ x: base.x + sign * offset, y: base.y })
          : clampTarget({ x: base.x, y: base.y + sign * offset });
      if (isPointClear(cand, obstacles, 14)) return cand;
    }
  }
  return base;
}

function buildBlockedGrid(cityLayout, obstacles, existingTracks, river, cellSize, extraPad, avoidTracks) {
  const W = cityLayout.viewBox.width;
  const H = cityLayout.viewBox.height;
  const cols = Math.floor(W / cellSize) + 1;
  const rows = Math.floor(H / cellSize) + 1;
  const blocked = new Uint8Array(cols * rows);
  const softCost = new Float32Array(cols * rows);

  const markCircle = (cx, cy, hardR, softR, weight) => {
    const rOuter = Math.max(hardR, softR);
    const x0 = Math.max(0, Math.floor((cx - rOuter) / cellSize));
    const x1 = Math.min(cols - 1, Math.ceil((cx + rOuter) / cellSize));
    const y0 = Math.max(0, Math.floor((cy - rOuter) / cellSize));
    const y1 = Math.min(rows - 1, Math.ceil((cy + rOuter) / cellSize));
    for (let gy = y0; gy <= y1; gy += 1) {
      const py = gy * cellSize;
      for (let gx = x0; gx <= x1; gx += 1) {
        const px = gx * cellSize;
        const d = Math.hypot(px - cx, py - cy);
        const idx = gy * cols + gx;
        if (d < hardR) {
          blocked[idx] = 1;
        } else if (d < softR) {
          const pen = ((softR - d) / (softR - hardR)) * weight;
          if (pen > softCost[idx]) softCost[idx] = pen;
        }
      }
    }
  };

  const markPolyline = (pts, hardR, softR, weight, ignoreNearStation = false) => {
    const rOuter = Math.max(hardR, softR);
    for (let i = 1; i < pts.length; i += 1) {
      const a = pts[i - 1];
      const b = pts[i];
      const x0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - rOuter) / cellSize));
      const x1 = Math.min(cols - 1, Math.ceil((Math.max(a.x, b.x) + rOuter) / cellSize));
      const y0 = Math.max(0, Math.floor((Math.min(a.y, b.y) - rOuter) / cellSize));
      const y1 = Math.min(rows - 1, Math.ceil((Math.max(a.y, b.y) + rOuter) / cellSize));
      for (let gy = y0; gy <= y1; gy += 1) {
        const py = gy * cellSize;
        for (let gx = x0; gx <= x1; gx += 1) {
          const px = gx * cellSize;
          if (
            ignoreNearStation &&
            Math.hypot(px - obstacles.station.x, py - obstacles.station.y) < STATION_EXIT_RADIUS
          ) {
            continue;
          }
          const d = distPointToSeg(px, py, a.x, a.y, b.x, b.y);
          const idx = gy * cols + gx;
          if (d < hardR) {
            blocked[idx] = 1;
          } else if (d < softR) {
            const pen = ((softR - d) / (softR - hardR)) * weight;
            if (pen > softCost[idx]) softCost[idx] = pen;
          }
        }
      }
    }
  };

  // Extra buffer compensates for discrete grid diagonal chords grazing rounded obstacles
  const gridBuf = Math.ceil(cellSize * 0.55) + extraPad;

  for (const p of obstacles.plots) {
    markCircle(p.x, p.y, p.r + gridBuf, p.r + gridBuf + 36, 1.4);
  }
  for (const lm of obstacles.landmarks) {
    markCircle(lm.x, lm.y, lm.r + gridBuf, lm.r + gridBuf + 40, lm.isOutpost ? 2.5 : 1.5);
  }
  for (const tc of obstacles.turningCircles) {
    markCircle(tc.x, tc.y, tc.r + gridBuf, tc.r + gridBuf + 26, 1.0);
  }
  for (const st of obstacles.streets) {
    markPolyline(st.points, st.r + gridBuf, st.r + gridBuf + 28, 1.1, false);
  }

  // Mild soft cost inside the river so tracks prefer clean short bridge crossings over running along the water
  if (river && Array.isArray(river.points) && river.points.length >= 2) {
    markPolyline(river.points, 0, river.halfWidth + 24, 1.35, false);
  }

  if (Array.isArray(existingTracks)) {
    for (const tr of existingTracks) {
      if (avoidTracks) {
        markPolyline(
          tr.points,
          TRACK_SEPARATION_DIST + Math.ceil(cellSize * 0.4),
          TRACK_SEPARATION_DIST + 52,
          2.2,
          true
        );
      } else {
        // Soft repulsion so tracks fan into separate corridors when tight
        markPolyline(tr.points, 0, TRACK_SEPARATION_DIST + 56, 3.0, true);
      }
    }
  }

  // Ensure the station cell itself is always walkable
  const sx = Math.max(0, Math.min(cols - 1, Math.round(obstacles.station.x / cellSize)));
  const sy = Math.max(0, Math.min(rows - 1, Math.round(obstacles.station.y / cellSize)));
  blocked[sy * cols + sx] = 0;

  return { cols, rows, cellSize, blocked, softCost };
}

function runAStar(grid, startWorld, goalWorld, direction, cityLayout) {
  const { cols, rows, cellSize, blocked, softCost } = grid;
  const startGx = Math.max(0, Math.min(cols - 1, Math.round(startWorld.x / cellSize)));
  const startGy = Math.max(0, Math.min(rows - 1, Math.round(startWorld.y / cellSize)));
  const goalGx = Math.max(0, Math.min(cols - 1, Math.round(goalWorld.x / cellSize)));
  const goalGy = Math.max(0, Math.min(rows - 1, Math.round(goalWorld.y / cellSize)));

  const startIdx = startGy * cols + startGx;
  const nCells = cols * rows;
  const dirs = [
    [1, 0, 1.0],
    [-1, 0, 1.0],
    [0, 1, 1.0],
    [0, -1, 1.0],
    [1, 1, Math.SQRT2],
    [1, -1, Math.SQRT2],
    [-1, 1, Math.SQRT2],
    [-1, -1, Math.SQRT2],
  ];

  // Goal condition: reach the intended map boundary (any unblocked cell along that edge)
  const isGoalCell = (gx, gy) => {
    if (direction === 'N') return gy === 0;
    if (direction === 'S') return gy === rows - 1;
    if (direction === 'W') return gx === 0;
    return gx === cols - 1;
  };

  const heuristic = (gx, gy) => {
    const edgeDist =
      direction === 'N'
        ? gy
        : direction === 'S'
          ? rows - 1 - gy
          : direction === 'W'
            ? gx
            : cols - 1 - gx;
    const lateral =
      direction === 'N' || direction === 'S'
        ? Math.abs(gx - goalGx) * 0.22
        : Math.abs(gy - goalGy) * 0.22;
    return edgeDist + lateral;
  };

  // Encode direction in state (start uses 8 = none) so turn penalty stays exact
  const bestG = new Float32Array(nCells);
  bestG.fill(Infinity);
  const cameFrom = new Int32Array(nCells);
  cameFrom.fill(-1);
  const cameDir = new Int8Array(nCells);
  cameDir.fill(-1);
  const closed = new Uint8Array(nCells);

  const heap = new MinHeap();
  bestG[startIdx] = 0;
  heap.push({ idx: startIdx, gx: startGx, gy: startGy, dir: -1, g: 0, f: heuristic(startGx, startGy) });

  let foundIdx = -1;
  let expanded = 0;
  const maxExpanded = nCells * 2;

  // Bias first few steps outward in the compass direction so tracks leave the station cleanly
  const preferredDx = direction === 'E' ? 1 : direction === 'W' ? -1 : 0;
  const preferredDy = direction === 'S' ? 1 : direction === 'N' ? -1 : 0;

  while (heap.size > 0 && expanded < maxExpanded) {
    const cur = heap.pop();
    if (!cur) break;
    if (closed[cur.idx]) continue;
    closed[cur.idx] = 1;
    expanded += 1;

    if (isGoalCell(cur.gx, cur.gy)) {
      foundIdx = cur.idx;
      break;
    }

    for (let d = 0; d < 8; d += 1) {
      const dx = dirs[d][0];
      const dy = dirs[d][1];
      const baseStep = dirs[d][2];
      const nx = cur.gx + dx;
      const ny = cur.gy + dy;
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
      const nIdx = ny * cols + nx;
      if (closed[nIdx] || blocked[nIdx]) continue;

      // Prevent diagonal corner cutting through blocked orthogonal neighbors
      if (dx !== 0 && dy !== 0) {
        if (blocked[cur.gy * cols + nx] || blocked[ny * cols + cur.gx]) continue;
      }

      let stepCost = baseStep * (1 + softCost[nIdx]);
      if (cur.dir !== -1 && cur.dir !== d) {
        // Mild turn penalty produces long smooth railway stretches
        stepCost += 0.25;
      }
      if (cur.dir === -1) {
        const dot = dx * preferredDx + dy * preferredDy;
        if (dot <= 0) stepCost += 4.5;
      }

      const ng = cur.g + stepCost;
      if (ng < bestG[nIdx]) {
        bestG[nIdx] = ng;
        cameFrom[nIdx] = cur.idx;
        cameDir[nIdx] = d;
        heap.push({ idx: nIdx, gx: nx, gy: ny, dir: d, g: ng, f: ng + heuristic(nx, ny) });
      }
    }
  }

  if (foundIdx === -1) return null;

  const rawPts = [];
  let trace = foundIdx;
  while (trace !== -1) {
    const gx = trace % cols;
    const gy = Math.floor(trace / cols);
    rawPts.push({ x: gx * cellSize, y: gy * cellSize });
    trace = cameFrom[trace];
  }
  rawPts.reverse();

  // Snap exact start to the Railway Station and exact end to the true map edge
  rawPts[0] = { x: startWorld.x, y: startWorld.y };
  const last = rawPts[rawPts.length - 1];
  const W = cityLayout.viewBox.width;
  const H = cityLayout.viewBox.height;
  if (direction === 'N') rawPts[rawPts.length - 1] = { x: Math.max(20, Math.min(W - 20, last.x)), y: 0 };
  else if (direction === 'S') rawPts[rawPts.length - 1] = { x: Math.max(20, Math.min(W - 20, last.x)), y: H };
  else if (direction === 'W') rawPts[rawPts.length - 1] = { x: 0, y: Math.max(20, Math.min(H - 20, last.y)) };
  else rawPts[rawPts.length - 1] = { x: W, y: Math.max(20, Math.min(H - 20, last.y)) };

  return rawPts;
}

// Obstacle-safe string pulling removes redundant staircase A* points
function simplifyPath(rawPts, obstacles, existingTracks, avoidTracks) {
  if (rawPts.length <= 2) return rawPts.slice();
  const out = [rawPts[0]];
  let i = 0;
  while (i < rawPts.length - 1) {
    let best = i + 1;
    // Try farthest visible waypoint first
    for (let j = rawPts.length - 1; j > i + 1; j -= 1) {
      if (isSegmentClear(rawPts[i], rawPts[j], obstacles, existingTracks, { avoidTracks, pad: 2 })) {
        best = j;
        break;
      }
    }
    out.push(rawPts[best]);
    i = best;
  }
  return out;
}

// Smooth corners with quadratic Bézier fillets, shrinking radius automatically if any fillet clips an obstacle
function smoothPolyline(anchors, obstacles, existingTracks, avoidTracks) {
  if (anchors.length <= 2) {
    return anchors.map((p) => ({ x: round1(p.x), y: round1(p.y) }));
  }

  const out = [{ x: round1(anchors[0].x), y: round1(anchors[0].y) }];

  for (let i = 1; i < anchors.length - 1; i += 1) {
    const prev = anchors[i - 1];
    const cur = anchors[i];
    const next = anchors[i + 1];

    const v1x = cur.x - prev.x;
    const v1y = cur.y - prev.y;
    const v2x = next.x - cur.x;
    const v2y = next.y - cur.y;
    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);

    if (len1 < 8 || len2 < 8) {
      out.push({ x: round1(cur.x), y: round1(cur.y) });
      continue;
    }

    const maxFillet = Math.min(len1 * 0.42, len2 * 0.42, 130);
    let chosenArc = null;

    for (const frac of [1.0, 0.72, 0.5, 0.32, 0.16]) {
      const f = maxFillet * frac;
      const pStart = {
        x: cur.x - (v1x / len1) * f,
        y: cur.y - (v1y / len1) * f,
      };
      const pEnd = {
        x: cur.x + (v2x / len2) * f,
        y: cur.y + (v2y / len2) * f,
      };

      const steps = 10;
      const arc = [];
      let clear = true;
      for (let s = 0; s <= steps; s += 1) {
        const t = s / steps;
        const u = 1 - t;
        const pt = {
          x: round1(u * u * pStart.x + 2 * u * t * cur.x + t * t * pEnd.x),
          y: round1(u * u * pStart.y + 2 * u * t * cur.y + t * t * pEnd.y),
        };
        if (s > 0 && !isSegmentClear(arc[arc.length - 1], pt, obstacles, existingTracks, { avoidTracks, pad: 0.5 })) {
          clear = false;
          break;
        }
        arc.push(pt);
      }

      if (clear) {
        chosenArc = arc;
        break;
      }
    }

    if (chosenArc) {
      for (const pt of chosenArc) {
        const last = out[out.length - 1];
        if (Math.hypot(pt.x - last.x, pt.y - last.y) >= 1.5) out.push(pt);
      }
    } else {
      out.push({ x: round1(cur.x), y: round1(cur.y) });
    }
  }

  const endPt = anchors[anchors.length - 1];
  const last = out[out.length - 1];
  if (Math.hypot(endPt.x - last.x, endPt.y - last.y) >= 0.5) {
    out.push({ x: round1(endPt.x), y: round1(endPt.y) });
  }

  return out;
}

function validateTrackClearance(points, obstacles) {
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    if (!isSegmentClear(a, b, obstacles, null, { avoidTracks: false, pad: 0 })) {
      return false;
    }
  }
  return true;
}

// Compute exact crossing intervals where a track crosses the river or any road
function detectBridgesForTrack(trackPoints, cumLens, river, roadEdges) {
  const crossings = [];

  const checkAgainstPolyline = (polyPts, kind, width) => {
    const extraHalf = kind === 'river' ? river.halfWidth + 14 : Math.max(width * 0.5, 10) + 12;
    for (let i = 1; i < trackPoints.length; i += 1) {
      const a = trackPoints[i - 1];
      const b = trackPoints[i];
      const segLen = cumLens[i] - cumLens[i - 1];
      if (segLen < 0.01) continue;
      for (let j = 1; j < polyPts.length; j += 1) {
        const c = polyPts[j - 1];
        const d = polyPts[j];
        const hit = segmentIntersectionParams(a, b, c, d);
        if (!hit) continue;
        const sCenter = cumLens[i - 1] + hit.t * segLen;
        // Account for oblique crossings slightly inflating the span
        const rLen = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const sLen = Math.hypot(d.x - c.x, d.y - c.y) || 1;
        const crossSin = Math.max(
          0.4,
          Math.abs(((b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x)) / (rLen * sLen))
        );
        const halfSpan = Math.min(90, extraHalf / crossSin);
        crossings.push({
          kind,
          startS: Math.max(0, sCenter - halfSpan),
          endS: Math.min(cumLens[cumLens.length - 1], sCenter + halfSpan),
        });
      }
    }
  };

  if (river.points.length >= 2) {
    checkAgainstPolyline(river.points, 'river', river.halfWidth * 2);
  }
  for (const edge of roadEdges) {
    if (Array.isArray(edge.points) && edge.points.length >= 2) {
      checkAgainstPolyline(edge.points, 'road', edge.width || 16);
    }
  }

  if (crossings.length === 0) return [];

  // Merge overlapping spans (river takes visual priority over road inside merged span)
  crossings.sort((a, b) => a.startS - b.startS);
  const merged = [crossings[0]];
  for (let i = 1; i < crossings.length; i += 1) {
    const cur = crossings[i];
    const prev = merged[merged.length - 1];
    if (cur.startS <= prev.endS + 8) {
      prev.endS = Math.max(prev.endS, cur.endS);
      if (cur.kind === 'river') prev.kind = 'river';
    } else {
      merged.push({ ...cur });
    }
  }

  return merged.map((span) => {
    const pts = slicePolyline(trackPoints, cumLens, span.startS, span.endS);
    const pStart = pts[0];
    const pEnd = pts[pts.length - 1];
    const mid = samplePolylineAtS(trackPoints, cumLens, (span.startS + span.endS) / 2);
    const angle = Number(((Math.atan2(pEnd.y - pStart.y, pEnd.x - pStart.x) * 180) / Math.PI).toFixed(1));
    return {
      kind: span.kind,
      startS: round1(span.startS),
      endS: round1(span.endS),
      length: round1(span.endS - span.startS),
      midX: mid.x,
      midY: mid.y,
      angle,
      width: span.kind === 'river' ? 24 : 20,
      points: pts,
      path: pointsToSvgPath(pts),
    };
  });
}

function rectsOverlap(a, b, pad = 4) {
  return (
    a.left - pad < b.right &&
    a.right + pad > b.left &&
    a.top - pad < b.bottom &&
    a.bottom + pad > b.top
  );
}

function makeLabelBox(cx, cy, text) {
  const w = Math.max(108, Math.round(text.length * 8.2 + 28));
  const h = 26;
  return {
    left: cx - w / 2,
    right: cx + w / 2,
    top: cy - h / 2,
    bottom: cy + h / 2,
    w,
    h,
  };
}

function placeEndLabels(tracks, cityLayout) {
  const W = cityLayout.viewBox.width;
  const H = cityLayout.viewBox.height;

  // Avoid every landmark/outpost label, colony label, and already-placed rail label
  const occupiedBoxes = [];
  for (const d of cityLayout.downtown || []) {
    const offsetY = d.id === 'outpost-south' ? -38 : 38;
    occupiedBoxes.push(makeLabelBox(d.x, d.y + offsetY, d.name));
  }
  for (const col of cityLayout.colonies || []) {
    occupiedBoxes.push(makeLabelBox(col.labelX, col.labelY, col.name));
  }

  const labels = [];
  for (const tr of tracks) {
    const ex = tr.exitPoint;
    const text = `→ ${tr.town}`;
    const halfW = Math.max(54, Math.round(text.length * 4.1 + 14));
    const halfH = 14;

    const candidates = [];
    if (tr.direction === 'N') {
      const baseX = Math.max(halfW + 16, Math.min(W - halfW - 16, ex.x));
      for (const dy of [36, 70, 104, 138]) {
        for (const dx of [0, 90, -90, 180, -180, 270, -270]) {
          candidates.push({
            x: Math.max(halfW + 14, Math.min(W - halfW - 14, baseX + dx)),
            y: dy,
          });
        }
      }
    } else if (tr.direction === 'S') {
      const baseX = Math.max(halfW + 16, Math.min(W - halfW - 16, ex.x));
      for (const dy of [36, 70, 104, 138]) {
        for (const dx of [0, 90, -90, 180, -180, 270, -270]) {
          candidates.push({
            x: Math.max(halfW + 14, Math.min(W - halfW - 14, baseX + dx)),
            y: H - dy,
          });
        }
      }
    } else if (tr.direction === 'W') {
      const baseY = Math.max(halfH + 16, Math.min(H - halfH - 16, ex.y));
      for (const dy of [0, -38, 38, -76, 76, -114, 114, -152, 152]) {
        for (const dx of [halfW + 18, halfW + 58, halfW + 98]) {
          candidates.push({
            x: dx,
            y: Math.max(halfH + 14, Math.min(H - halfH - 14, baseY + dy)),
          });
        }
      }
    } else {
      const baseY = Math.max(halfH + 16, Math.min(H - halfH - 16, ex.y));
      for (const dy of [0, -38, 38, -76, 76, -114, 114, -152, 152]) {
        for (const dx of [halfW + 18, halfW + 58, halfW + 98]) {
          candidates.push({
            x: W - dx,
            y: Math.max(halfH + 14, Math.min(H - halfH - 14, baseY + dy)),
          });
        }
      }
    }

    let chosen = candidates[0];
    for (const cand of candidates) {
      const box = makeLabelBox(cand.x, cand.y, text);
      if (box.left < 6 || box.right > W - 6 || box.top < 6 || box.bottom > H - 6) continue;
      if (!occupiedBoxes.some((ob) => rectsOverlap(box, ob, 6))) {
        chosen = cand;
        break;
      }
    }

    const finalBox = makeLabelBox(chosen.x, chosen.y, text);
    occupiedBoxes.push(finalBox);
    const label = {
      direction: tr.direction,
      town: tr.town,
      text,
      x: round1(chosen.x),
      y: round1(chosen.y),
      chars: text.length,
    };
    tr.label = label;
    labels.push(label);
  }

  return labels;
}

/**
 * Pure railway builder for both Claude Town and procedural cities.
 * Routes 4 elevated tracks from the Railway Station to the N, E, S, and W edges
 * avoiding all house plots (occupied + empty), colony streets, turning circles,
 * landmarks, and outposts.
 */
function buildRailway(cityLayout, cityName = 'Claude Town', options = {}) {
  const cityId = String(cityName || (cityLayout && cityLayout.cityId) || 'Claude Town');
  const stationLoc = (cityLayout && cityLayout.downtown || []).find((d) => d.id === 'railway');
  if (!stationLoc) {
    return {
      ok: false,
      cityId,
      station: null,
      tracks: [],
      bridges: [],
      labels: [],
      issues: DIRECTIONS.map((direction) => ({ direction, reason: 'Railway station not found' })),
    };
  }

  const station = { x: stationLoc.x, y: stationLoc.y };
  const townNames = getNextTownNames(cityId);
  const obstacles = collectObstacles(cityLayout, station);
  const river = getRiverPolyline(cityLayout);
  const roadGraph = options && options.roadGraph ? options.roadGraph : buildRoadGraph(cityLayout);
  const roadEdges = roadGraph.edges || [];

  const cellSize = cityLayout.procedural ? 32 : 24;
  const tracks = [];
  const issues = [];

  for (const direction of DIRECTIONS) {
    const rng = createRng(hashSeed(`${cityId}:railway:${direction}`));
    const target = chooseExitTarget(direction, station, cityLayout, rng, obstacles);

    // Attempt 1: strict clearance + avoid previous tracks.
    // Attempt 2: tighter grid buffer + soft track separation (still strictly zero obstacle hits!).
    const attempts = [
      { size: cellSize, extraPad: 4, avoidTracks: true },
      { size: Math.max(18, cellSize - 6), extraPad: 2, avoidTracks: true },
      { size: Math.max(16, Math.round(cellSize * 0.65)), extraPad: 0, avoidTracks: false },
    ];

    let finalPts = null;
    for (const att of attempts) {
      const grid = buildBlockedGrid(cityLayout, obstacles, tracks, river, att.size, att.extraPad, att.avoidTracks);
      const rawPts = runAStar(grid, station, target, direction, cityLayout);
      if (!rawPts || rawPts.length < 2) continue;

      const simplified = simplifyPath(rawPts, obstacles, tracks, att.avoidTracks);
      const smoothed = smoothPolyline(simplified, obstacles, tracks, att.avoidTracks);
      if (validateTrackClearance(smoothed, obstacles)) {
        finalPts = smoothed;
        break;
      }
      // Fallback: if smoothing couldn't clear, check unsmoothed simplified polyline
      if (validateTrackClearance(simplified, obstacles)) {
        finalPts = simplified;
        break;
      }
    }

    if (!finalPts) {
      issues.push({
        direction,
        reason: `No obstacle-free rail route from station to ${direction} edge`,
      });
      continue;
    }

    const cumLens = buildCumLens(finalPts);
    const totalLen = Number(cumLens[cumLens.length - 1].toFixed(1));
    const bridges = detectBridgesForTrack(finalPts, cumLens, river, roadEdges);
    const exitPoint = finalPts[finalPts.length - 1];

    tracks.push({
      direction,
      town: townNames[direction],
      points: finalPts,
      path: pointsToSvgPath(finalPts),
      totalLen,
      bridges,
      exitPoint: { x: round1(exitPoint.x), y: round1(exitPoint.y) },
      label: null,
    });
  }

  const labels = placeEndLabels(tracks, cityLayout);
  const bridges = tracks.flatMap((t) =>
    t.bridges.map((b) => ({ ...b, direction: t.direction }))
  );

  return {
    ok: issues.length === 0 && tracks.length === 4,
    cityId,
    station,
    tracks,
    bridges,
    labels,
    issues,
  };
}

module.exports = {
  TOWNS,
  DIRECTIONS,
  TRACK_HALF_WIDTH,
  PLOT_RADIUS,
  PLOT_CLEAR_RADIUS,
  LANDMARK_RADIUS,
  LANDMARK_CLEAR_RADIUS,
  STREET_CLEAR_RADIUS,
  getNextTownNames,
  buildRailway,
  minDistToPolyline,
};
