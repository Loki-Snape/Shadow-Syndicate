const {
  hashSeed,
  createRng,
  randInt,
  randRange,
  generateColoniesAndSlotOrder,
} = require('./colonies');

const PROC_MAP_WIDTH = 4800;
const PROC_MAP_HEIGHT = 3650;
const PROC_ROAD_STROKE = 20;
const PROC_SIDE_STREET_STROKE = 12;
const PROC_TURNING_CIRCLE_R = 18;
const PROC_PLOT_R = 26;
const PROC_LANDMARK_R = 36;
const PROC_LANDMARK_MIN_DIST = 92;

function orient2d(ax, ay, bx, by, cx, cy) {
  return (by - ay) * (cx - bx) - (bx - ax) * (cy - by);
}

function pointOnSeg(ax, ay, bx, by, px, py) {
  return (
    px <= Math.max(ax, bx) + 1e-6 &&
    px + 1e-6 >= Math.min(ax, bx) &&
    py <= Math.max(ay, by) + 1e-6 &&
    py + 1e-6 >= Math.min(ay, by)
  );
}

function segmentsIntersect(a, b, c, d) {
  const o1 = orient2d(a.x, a.y, b.x, b.y, c.x, c.y);
  const o2 = orient2d(a.x, a.y, b.x, b.y, d.x, d.y);
  const o3 = orient2d(c.x, c.y, d.x, d.y, a.x, a.y);
  const o4 = orient2d(c.x, c.y, d.x, d.y, b.x, b.y);
  if (((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))) {
    return true;
  }
  if (Math.abs(o1) < 1e-6 && pointOnSeg(a.x, a.y, b.x, b.y, c.x, c.y)) return true;
  if (Math.abs(o2) < 1e-6 && pointOnSeg(a.x, a.y, b.x, b.y, d.x, d.y)) return true;
  if (Math.abs(o3) < 1e-6 && pointOnSeg(c.x, c.y, d.x, d.y, a.x, a.y)) return true;
  if (Math.abs(o4) < 1e-6 && pointOnSeg(c.x, c.y, d.x, d.y, b.x, b.y)) return true;
  return false;
}

function segToSegDist(a, b, c, d) {
  if (segmentsIntersect(a, b, c, d)) return 0;
  return Math.min(
    distPointToSeg(a.x, a.y, c.x, c.y, d.x, d.y),
    distPointToSeg(b.x, b.y, c.x, c.y, d.x, d.y),
    distPointToSeg(c.x, c.y, a.x, a.y, b.x, b.y),
    distPointToSeg(d.x, d.y, a.x, a.y, b.x, b.y)
  );
}

function polyToPolyDist(polyA, closedA, polyB, closedB) {
  const nA = closedA ? polyA.length : polyA.length - 1;
  const nB = closedB ? polyB.length : polyB.length - 1;
  let min = Infinity;
  for (let i = 0; i < nA; i += 1) {
    const a = polyA[i];
    const b = polyA[(i + 1) % polyA.length];
    for (let j = 0; j < nB; j += 1) {
      const c = polyB[j];
      const d = polyB[(j + 1) % polyB.length];
      const dist = segToSegDist(a, b, c, d);
      if (dist === 0) return 0;
      if (dist < min) min = dist;
    }
  }
  return min;
}

function distPointToSeg(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function minDistToPolyline(pt, points, closed = false) {
  let min = Infinity;
  for (let i = 1; i < points.length; i += 1) {
    const d = distPointToSeg(pt.x, pt.y, points[i - 1].x, points[i - 1].y, points[i].x, points[i].y);
    if (d < min) min = d;
  }
  if (closed && points.length > 2) {
    const last = points[points.length - 1];
    const first = points[0];
    const d = distPointToSeg(pt.x, pt.y, last.x, last.y, first.x, first.y);
    if (d < min) min = d;
  }
  return min;
}

function pointsToPath(points, closed = false) {
  if (!points.length) return '';
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length; i += 1) {
    d += ` L ${points[i].x} ${points[i].y}`;
  }
  if (closed) d += ' Z';
  return d;
}

function localToWorld(anchor, angleDeg, u, v) {
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: Number((anchor.x + u * cos - v * sin).toFixed(1)),
    y: Number((anchor.y + u * sin + v * cos).toFixed(1)),
  };
}

function normalizeReadableAngle(deg) {
  let a = deg % 360;
  if (a > 180) a -= 360;
  if (a < -180) a += 360;
  if (a > 90) a -= 180;
  if (a < -90) a += 180;
  return Number(a.toFixed(1));
}

function streetLocalOffset(u, length, bend) {
  return bend * Math.sin((u / length) * Math.PI);
}

// Closed smooth organic ring road polygon with harmonic wobble & varied aspect/rotation
function buildProceduralRing(rng) {
  const cx = Math.round(PROC_MAP_WIDTH / 2 + randRange(rng, -90, 90));
  const cy = Math.round(PROC_MAP_HEIGHT / 2 + randRange(rng, -70, 70));
  const rx = Math.round(randRange(rng, 780, 900));
  const ry = Math.round(randRange(rng, 590, 680));
  const rot = randRange(rng, -0.22, 0.22);
  const a2 = randRange(rng, -0.07, 0.07);
  const p2 = randRange(rng, 0, Math.PI * 2);
  const a3 = randRange(rng, -0.05, 0.05);
  const p3 = randRange(rng, 0, Math.PI * 2);

  const cosR = Math.cos(rot);
  const sinR = Math.sin(rot);

  function evalAt(theta) {
    const mod = 1 + a2 * Math.cos(2 * theta + p2) + a3 * Math.cos(3 * theta + p3);
    const lx = rx * mod * Math.cos(theta);
    const ly = ry * mod * Math.sin(theta);
    return {
      x: Number((cx + lx * cosR - ly * sinR).toFixed(1)),
      y: Number((cy + lx * sinR + ly * cosR).toFixed(1)),
    };
  }

  function outwardNormalDeg(theta) {
    const eps = 0.01;
    const pA = evalAt(theta - eps);
    const pB = evalAt(theta + eps);
    const tx = pB.x - pA.x;
    const ty = pB.y - pA.y;
    // CCW theta has outward normal (ty, -tx)
    return (Math.atan2(-tx, ty) * 180) / Math.PI;
  }

  const samples = 72;
  const points = [];
  for (let i = 0; i < samples; i += 1) {
    points.push(evalAt((i / samples) * Math.PI * 2));
  }

  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  for (const p of points) {
    if (p.x < left) left = p.x;
    if (p.x > right) right = p.x;
    if (p.y < top) top = p.y;
    if (p.y > bottom) bottom = p.y;
  }

  return {
    cx,
    cy,
    rx,
    ry,
    left: Number(left.toFixed(1)),
    right: Number(right.toFixed(1)),
    top: Number(top.toFixed(1)),
    bottom: Number(bottom.toFixed(1)),
    points,
    path: pointsToPath(points, true),
    evalAt,
    outwardNormalDeg,
  };
}

function pointInsideRing(pt, ring) {
  // Ray-casting point-in-polygon
  let inside = false;
  const pts = ring.points;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
    const xi = pts[i].x;
    const yi = pts[i].y;
    const xj = pts[j].x;
    const yj = pts[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

// Seeded winding river running west-to-east with varied height, slope, wave, and width
function buildProceduralRiver(rng, ring) {
  const halfWidth = randInt(rng, 22, 30);
  const startY = Math.round(ring.cy + randRange(rng, -190, 210));
  const endY = Math.round(ring.cy + randRange(rng, -190, 210));
  const amp1 = randRange(rng, 35, 95) * (rng() < 0.5 ? -1 : 1);
  const amp2 = randRange(rng, 18, 45) * (rng() < 0.5 ? -1 : 1);
  const freq1 = randRange(rng, 1.0, 2.0);
  const freq2 = randRange(rng, 2.1, 3.3);
  const phase1 = randRange(rng, 0, Math.PI * 2);
  const phase2 = randRange(rng, 0, Math.PI * 2);

  const steps = 40;
  const points = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const x = Number((-40 + (PROC_MAP_WIDTH + 80) * t).toFixed(1));
    const baseY = startY + (endY - startY) * t;
    const wave =
      amp1 * Math.sin(t * Math.PI * freq1 + phase1) +
      amp2 * Math.sin(t * Math.PI * freq2 + phase2);
    const y = Number(Math.max(420, Math.min(PROC_MAP_HEIGHT - 420, baseY + wave)).toFixed(1));
    points.push({ x, y });
  }

  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.y - halfWidth < minY) minY = p.y - halfWidth;
    if (p.y + halfWidth > maxY) maxY = p.y + halfWidth;
  }

  return {
    points,
    path: pointsToPath(points, false),
    halfWidth,
    minY: Number(minY.toFixed(1)),
    maxY: Number(maxY.toFixed(1)),
  };
}

function closestRingPoint(ring, target) {
  let best = ring.points[0];
  let bestDist = Infinity;
  for (const p of ring.points) {
    const d = Math.hypot(p.x - target.x, p.y - target.y);
    if (d < bestDist) {
      bestDist = d;
      best = p;
    }
  }
  return best;
}

function buildSpokesAndOutposts(rng, ring, river) {
  const jitter = (range) => Math.round(randRange(rng, -range, range));

  function safeOutpostPos(basePos, axis) {
    for (let attempt = 0; attempt < 16; attempt += 1) {
      const cand = {
        x: axis === 'x' ? Math.max(360, Math.min(PROC_MAP_WIDTH - 360, basePos.x + jitter(280))) : basePos.x,
        y: axis === 'y' ? Math.max(320, Math.min(PROC_MAP_HEIGHT - 320, basePos.y + jitter(240))) : basePos.y,
      };
      if (minDistToPolyline(cand, river.points) >= river.halfWidth + 75) {
        return cand;
      }
    }
    return basePos;
  }

  const outposts = {
    'outpost-north': safeOutpostPos({ x: ring.cx, y: 100 }, 'x'),
    'outpost-south': safeOutpostPos({ x: ring.cx, y: PROC_MAP_HEIGHT - 100 }, 'x'),
    'outpost-west': safeOutpostPos({ x: 100, y: ring.cy }, 'y'),
    'outpost-east': safeOutpostPos({ x: PROC_MAP_WIDTH - 100, y: ring.cy }, 'y'),
  };

  const spokes = Object.entries(outposts).map(([id, outpost]) => {
    const ringPt = closestRingPoint(ring, outpost);
    const midX = (outpost.x + ringPt.x) / 2;
    const midY = (outpost.y + ringPt.y) / 2;
    const dx = ringPt.x - outpost.x;
    const dy = ringPt.y - outpost.y;
    const len = Math.hypot(dx, dy) || 1;
    const bend = randRange(rng, -32, 32);
    const mid = {
      x: Number((midX + (-dy / len) * bend).toFixed(1)),
      y: Number((midY + (dx / len) * bend).toFixed(1)),
    };
    const pts = [
      { x: outpost.x, y: outpost.y },
      mid,
      { x: ringPt.x, y: ringPt.y },
    ];
    return {
      id: `spoke-${id}`,
      outpostId: id,
      from: { x: outpost.x, y: outpost.y },
      to: { x: ringPt.x, y: ringPt.y },
      points: pts,
      path: pointsToPath(pts, false),
    };
  });

  return { outposts, spokes };
}

function buildDowntownLandmarksAndRoads(rng, ring, river, downtownInput) {
  const nonOutposts = downtownInput.filter((loc) => loc && loc.kind !== 'outpost');
  const placed = [];

  // Keep town-hall near center first, then place remaining landmarks inside ring road
  const ordered = nonOutposts.slice().sort((a, b) => {
    if (a.id === 'town-hall') return -1;
    if (b.id === 'town-hall') return 1;
    return 0;
  });

  for (const loc of ordered) {
    let chosen = null;
    const isHub = loc.id === 'town-hall';
    const riverClear = river.halfWidth + PROC_LANDMARK_R + 6;
    for (let attempt = 0; attempt < 400; attempt += 1) {
      const distFactor = isHub ? randRange(rng, 0, 0.22) : randRange(rng, 0.22, 0.78);
      const angle = randRange(rng, 0, Math.PI * 2);
      const cand = {
        x: Math.round(ring.cx + Math.cos(angle) * ring.rx * distFactor),
        y: Math.round(ring.cy + Math.sin(angle) * ring.ry * distFactor),
      };
      if (!pointInsideRing(cand, ring)) continue;
      if (minDistToPolyline(cand, ring.points, true) < 88) continue;
      if (minDistToPolyline(cand, river.points) < riverClear) continue;
      const minSpacing = attempt < 250 ? 128 : PROC_LANDMARK_MIN_DIST;
      if (placed.some((p) => Math.hypot(p.x - cand.x, p.y - cand.y) < minSpacing)) continue;
      chosen = cand;
      break;
    }

    if (!chosen) {
      // Deterministic spiral fallback enforcing ring, river, and landmark clearance
      for (let r = 0; r < ring.ry; r += 24) {
        let found = false;
        for (let a = 0; a < 24; a += 1) {
          const theta = (a / 24) * Math.PI * 2;
          const cand = {
            x: Math.round(ring.cx + Math.cos(theta) * r * 1.2),
            y: Math.round(ring.cy + Math.sin(theta) * r),
          };
          if (!pointInsideRing(cand, ring)) continue;
          if (minDistToPolyline(cand, ring.points, true) < 62) continue;
          if (minDistToPolyline(cand, river.points) < riverClear) continue;
          if (placed.some((p) => Math.hypot(p.x - cand.x, p.y - cand.y) < PROC_LANDMARK_MIN_DIST)) {
            continue;
          }
          chosen = cand;
          found = true;
          break;
        }
        if (found) break;
      }
    }

    if (!chosen) {
      // Full fine-grid fallback inside the ring road, still enforcing river & landmark separation
      const step = 20;
      for (let y = Math.floor(ring.top + 56); y <= Math.ceil(ring.bottom - 56) && !chosen; y += step) {
        for (let x = Math.floor(ring.left + 56); x <= Math.ceil(ring.right - 56); x += step) {
          const cand = { x, y };
          if (!pointInsideRing(cand, ring)) continue;
          if (minDistToPolyline(cand, ring.points, true) < 52) continue;
          if (minDistToPolyline(cand, river.points) < riverClear) continue;
          if (placed.some((p) => Math.hypot(p.x - cand.x, p.y - cand.y) < PROC_LANDMARK_MIN_DIST)) {
            continue;
          }
          chosen = cand;
          break;
        }
      }
    }

    if (!chosen) {
      throw new Error(`Could not place landmark ${loc.id} without overlapping river or landmarks`);
    }

    placed.push({
      ...loc,
      x: chosen.x,
      y: chosen.y,
    });
  }

  // Helper: verify a road polyline never passes over any non-endpoint landmark
  const dtClearDist = PROC_LANDMARK_R + PROC_ROAD_STROKE / 2 + 2;
  const polylineClearOfLandmarks = (pts, startLoc, endLoc) => {
    for (const lm of placed) {
      if (startLoc && lm.x === startLoc.x && lm.y === startLoc.y) continue;
      if (endLoc && lm.x === endLoc.x && lm.y === endLoc.y) continue;
      if (minDistToPolyline(lm, pts, false) < dtClearDist) return false;
    }
    return true;
  };

  // Helper: try direct segment first, else route around blocking landmark with a perpendicular dogleg
  const routeEdge = (pA, pB, startLoc, endLoc) => {
    const direct = [
      { x: pA.x, y: pA.y },
      { x: pB.x, y: pB.y },
    ];
    if (polylineClearOfLandmarks(direct, startLoc, endLoc)) return direct;

    const midX = (pA.x + pB.x) / 2;
    const midY = (pA.y + pB.y) / 2;
    const dx = pB.x - pA.x;
    const dy = pB.y - pA.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    for (const offset of [70, -70, 110, -110, 155, -155, 200, -200]) {
      const wp = {
        x: Number((midX + nx * offset).toFixed(1)),
        y: Number((midY + ny * offset).toFixed(1)),
      };
      const bent = [
        { x: pA.x, y: pA.y },
        wp,
        { x: pB.x, y: pB.y },
      ];
      if (polylineClearOfLandmarks(bent, startLoc, endLoc)) return bent;
    }
    return null;
  };

  // Build connected downtown road graph: MST over landmarks (preferring unobstructed edges) + 4 ring links
  const downtownRoads = [];
  if (placed.length > 0) {
    const inTree = new Set([0]);
    const roadPolylines = [];
    while (inTree.size < placed.length) {
      let bestClear = null;
      let bestFallback = null;
      for (const a of inTree) {
        for (let b = 0; b < placed.length; b += 1) {
          if (inTree.has(b)) continue;
          const pA = placed[a];
          const pB = placed[b];
          const d = Math.hypot(pA.x - pB.x, pA.y - pB.y);
          const direct = [
            { x: pA.x, y: pA.y },
            { x: pB.x, y: pB.y },
          ];
          if (polylineClearOfLandmarks(direct, pA, pB)) {
            if (!bestClear || d < bestClear.d) {
              bestClear = { b, d, pts: direct };
            }
          } else if (!bestFallback || d < bestFallback.d) {
            bestFallback = { a, b, d };
          }
        }
      }
      if (bestClear) {
        inTree.add(bestClear.b);
        roadPolylines.push(bestClear.pts);
      } else if (bestFallback) {
        const pA = placed[bestFallback.a];
        const pB = placed[bestFallback.b];
        const routed = routeEdge(pA, pB, pA, pB) || [
          { x: pA.x, y: pA.y },
          { x: pB.x, y: pB.y },
        ];
        inTree.add(bestFallback.b);
        roadPolylines.push(routed);
      } else {
        break;
      }
    }

    // Connect 4 outer landmarks (one per quadrant) to the ring road without passing through another landmark
    const quadrants = [
      (p) => p.x < ring.cx && p.y < ring.cy,
      (p) => p.x >= ring.cx && p.y < ring.cy,
      (p) => p.x >= ring.cx && p.y >= ring.cy,
      (p) => p.x < ring.cx && p.y >= ring.cy,
    ];
    for (const testFn of quadrants) {
      const candidates = placed.filter(testFn);
      const pool = (candidates.length ? candidates : placed)
        .slice()
        .sort((a, b) => Math.hypot(b.x - ring.cx, b.y - ring.cy) - Math.hypot(a.x - ring.cx, a.y - ring.cy));
      let chosenPts = null;
      for (const lm of pool) {
        const ringByDist = ring.points
          .slice()
          .sort((a, b) => Math.hypot(a.x - lm.x, a.y - lm.y) - Math.hypot(b.x - lm.x, b.y - lm.y));
        for (const rPt of ringByDist.slice(0, 12)) {
          const routed = routeEdge(lm, rPt, lm, null);
          if (routed) {
            chosenPts = routed;
            break;
          }
        }
        if (chosenPts) break;
      }
      if (chosenPts) {
        roadPolylines.push(chosenPts);
      }
    }

    for (let i = 0; i < roadPolylines.length; i += 1) {
      const pts = roadPolylines[i];
      downtownRoads.push({
        id: `dt-road-${i}`,
        points: pts,
        path: pointsToPath(pts, false),
      });
    }
  }

  // Seeded decorative filler blocks inside the ring road
  const downtownBlocks = [];
  for (let attempt = 0; attempt < 220 && downtownBlocks.length < 22; attempt += 1) {
    const cand = {
      x: Math.round(randRange(rng, ring.left + 80, ring.right - 80)),
      y: Math.round(randRange(rng, ring.top + 80, ring.bottom - 80)),
    };
    if (!pointInsideRing(cand, ring)) continue;
    if (minDistToPolyline(cand, ring.points, true) < 52) continue;
    if (minDistToPolyline(cand, river.points) < river.halfWidth + 32) continue;
    const w = Math.round(randRange(rng, 44, 88));
    const h = Math.round(randRange(rng, 32, 62));
    const rad = Math.hypot(w, h) * 0.52;
    if (placed.some((p) => Math.hypot(p.x - cand.x, p.y - cand.y) < rad + 48)) continue;
    if (downtownRoads.some((r) => minDistToPolyline(cand, r.points) < rad + 18)) continue;
    if (downtownBlocks.some((b) => pDist(b, cand) < rad + Math.hypot(b.w, b.h) * 0.52 + 12)) {
      continue;
    }
    downtownBlocks.push({
      x: cand.x,
      y: cand.y,
      w,
      h,
      hasWindow: rng() < 0.7,
      windowTone: rng() < 0.25 ? 'cyan' : rng() < 0.1 ? 'green' : 'slate',
    });
  }

  return { landmarks: placed, downtownRoads, downtownBlocks };
}

function pDist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function makePreset(variant) {
  if (variant === 'tight') {
    return {
      mainLen: 468,
      spinePlotUs: [262],
      crossLanes: [
        { u: 146, halfSpan: 146, sides: [-1, 1], plotVs: [-100, 100] },
        { u: 378, halfSpan: 146, sides: [-1, 1], plotVs: [-100, 100] },
      ],
    };
  }
  if (variant === 'large') {
    return {
      mainLen: 484,
      spinePlotUs: [],
      crossLanes: [
        { u: 192, halfSpan: 204, sides: [-1, 1], plotVs: [-168, -86, 86, 168] },
        { u: 406, halfSpan: 204, sides: [-1, 1], plotVs: [-168, -86, 86, 168] },
      ],
    };
  }
  if (variant === 'long') {
    return {
      mainLen: 616,
      spinePlotUs: [110, 526],
      crossLanes: [
        { u: 222, halfSpan: 162, sides: [-1, 1], plotVs: [-116, 116] },
        { u: 414, halfSpan: 162, sides: [-1, 1], plotVs: [-116, 116] },
      ],
    };
  }
  if (variant === 'compact') {
    return {
      mainLen: 368,
      spinePlotUs: [108],
      crossLanes: [
        { u: 248, halfSpan: 194, sides: [-1, 1], plotVs: [-156, -82, 82, 156] },
      ],
    };
  }
  if (variant === 'mini') {
    return {
      mainLen: 468,
      spinePlotUs: [108, 198],
      crossLanes: [
        { u: 332, halfSpan: 124, sides: [-1, 1], plotVs: [-86, 86] },
      ],
    };
  }
  return {
    mainLen: 454,
    spinePlotUs: [108, 370],
    crossLanes: [
      { u: 238, halfSpan: 208, sides: [-1, 1], plotVs: [-174, -90, 90, 174] },
    ],
  };
}

function sideLabelForAngle(deg) {
  const norm = ((deg % 360) + 360) % 360;
  if (norm >= 337.5 || norm < 22.5) return 'east';
  if (norm >= 22.5 && norm < 67.5) return 'se';
  if (norm >= 67.5 && norm < 112.5) return 'south';
  if (norm >= 112.5 && norm < 157.5) return 'sw';
  if (norm >= 157.5 && norm < 202.5) return 'west';
  if (norm >= 202.5 && norm < 247.5) return 'nw';
  if (norm >= 247.5 && norm < 292.5) return 'north';
  return 'ne';
}

function estimatePlotPointsForCandidate(anchor, angle, preset) {
  const pts = [];
  const lanes = [];

  // Envelope across both extreme bends (-20, +20) from colonies.js so inter-colony,
  // river, spoke, ring, and landmark clearance holds regardless of the chosen bend.
  // Use the same step counts (12 / 8) as the emitted geometry.
  const bends = [-20, 20];
  let endCenter = anchor;
  for (const bend of bends) {
    const mainPts = [];
    const mainSteps = 12;
    for (let i = 0; i <= mainSteps; i += 1) {
      const u = (preset.mainLen * i) / mainSteps;
      mainPts.push(localToWorld(anchor, angle, u, streetLocalOffset(u, preset.mainLen, bend)));
    }
    lanes.push({
      kind: 'main',
      points: mainPts,
      turningCircles: [{ x: mainPts[mainPts.length - 1].x, y: mainPts[mainPts.length - 1].y, r: PROC_TURNING_CIRCLE_R }],
    });
    if (bend === 20) endCenter = localToWorld(anchor, angle, preset.mainLen, 0);

    for (const lane of preset.crossLanes) {
      const jv = streetLocalOffset(lane.u, preset.mainLen, bend);
      const lPts = [];
      const steps = 8;
      for (let i = 0; i <= steps; i += 1) {
        const v = -lane.halfSpan + (lane.halfSpan * 2 * i) / steps;
        lPts.push(localToWorld(anchor, angle, lane.u, jv + v));
      }
      lanes.push({
        kind: 'cross',
        points: lPts,
        turningCircles: [
          { x: lPts[0].x, y: lPts[0].y, r: PROC_TURNING_CIRCLE_R - 2 },
          { x: lPts[lPts.length - 1].x, y: lPts[lPts.length - 1].y, r: PROC_TURNING_CIRCLE_R - 2 },
        ],
      });
    }
  }

  for (const u of preset.spinePlotUs || []) {
    pts.push(localToWorld(anchor, angle, u, -58));
    pts.push(localToWorld(anchor, angle, u, 58));
  }
  for (const lane of preset.crossLanes) {
    for (const v of lane.plotVs) {
      if (lane.sides.includes(-1)) pts.push(localToWorld(anchor, angle, lane.u - 58, v));
      if (lane.sides.includes(1)) pts.push(localToWorld(anchor, angle, lane.u + 58, v));
    }
  }

  const rad = (angle * Math.PI) / 180;
  const labelPt = {
    x: endCenter.x + Math.cos(rad) * 58,
    y: endCenter.y + Math.sin(rad) * 58,
  };

  return { pts, lanes, labelPt };
}

function isCandidateClear(cand, { ring, river, spokes, downtown, acceptedPlots, acceptedLanes, acceptedLabels }) {
  const roadHalf = PROC_ROAD_STROKE / 2;
  const streetHalf = PROC_SIDE_STREET_STROKE / 2;

  if (cand.labelPt.x < 96 || cand.labelPt.x > PROC_MAP_WIDTH - 96) return false;
  if (cand.labelPt.y < 36 || cand.labelPt.y > PROC_MAP_HEIGHT - 36) return false;
  if (downtown.some((d) => Math.hypot(cand.labelPt.x - d.x, cand.labelPt.y - d.y) < 78)) {
    return false;
  }
  if (acceptedLabels.some((l) => Math.hypot(cand.labelPt.x - l.x, cand.labelPt.y - l.y) < 88)) {
    return false;
  }

  // Buffer covers max plot jitter (hypot(5, 4) = 6.4px) so final jittered plots always stay clear
  const padR = PROC_PLOT_R + 7;

  for (const p of cand.pts) {
    if (p.x - padR < 24 || p.x + padR > PROC_MAP_WIDTH - 24) return false;
    if (p.y - padR < 24 || p.y + padR > PROC_MAP_HEIGHT - 24) return false;
    if (pointInsideRing(p, ring)) return false;
    if (minDistToPolyline(p, ring.points, true) < padR + roadHalf + 2) return false;
    if (minDistToPolyline(p, river.points) < river.halfWidth + padR + 2) return false;
    for (const s of spokes) {
      if (minDistToPolyline(p, s.points) < padR + roadHalf + 2) return false;
    }
    for (const d of downtown) {
      if (Math.hypot(p.x - d.x, p.y - d.y) < padR + 42) return false;
    }
    for (const other of acceptedPlots) {
      if (Math.hypot(p.x - other.x, p.y - other.y) < 72) return false;
    }
    for (const lane of acceptedLanes) {
      if (minDistToPolyline(p, lane.points) < padR + streetHalf + 1) return false;
      for (const tc of lane.turningCircles) {
        if (Math.hypot(p.x - tc.x, p.y - tc.y) < padR + tc.r + 1) return false;
      }
    }
  }

  // Strictly validate EVERY colony lane and turning circle against map bounds, river, spokes,
  // ring road (excluding the main street's start at the ring anchor), landmarks, and other colonies.
  for (const lane of cand.lanes) {
    for (const pt of lane.points) {
      if (pt.x - streetHalf < 8 || pt.x + streetHalf > PROC_MAP_WIDTH - 8) return false;
      if (pt.y - streetHalf < 8 || pt.y + streetHalf > PROC_MAP_HEIGHT - 8) return false;
    }

    if (polyToPolyDist(lane.points, false, river.points, false) < river.halfWidth + streetHalf + 2) {
      return false;
    }
    for (const s of spokes) {
      if (polyToPolyDist(lane.points, false, s.points, false) < roadHalf + streetHalf + 2) {
        return false;
      }
    }

    const ringCheckPts = lane.kind === 'main' ? lane.points.slice(1) : lane.points;
    for (const pt of ringCheckPts) {
      if (pointInsideRing(pt, ring)) return false;
    }
    if (
      ringCheckPts.length >= 2 &&
      polyToPolyDist(ringCheckPts, false, ring.points, true) < roadHalf + streetHalf + 2
    ) {
      return false;
    }

    for (const d of downtown) {
      if (minDistToPolyline(d, lane.points, false) < PROC_LANDMARK_R + streetHalf + 2) {
        return false;
      }
    }

    for (const tc of lane.turningCircles) {
      if (tc.x - tc.r < 8 || tc.x + tc.r > PROC_MAP_WIDTH - 8) return false;
      if (tc.y - tc.r < 8 || tc.y + tc.r > PROC_MAP_HEIGHT - 8) return false;
      if (pointInsideRing(tc, ring)) return false;
      if (minDistToPolyline(tc, river.points, false) < river.halfWidth + tc.r + 2) return false;
      if (minDistToPolyline(tc, ring.points, true) < roadHalf + tc.r + 2) return false;
      for (const s of spokes) {
        if (minDistToPolyline(tc, s.points, false) < roadHalf + tc.r + 2) return false;
      }
      for (const d of downtown) {
        if (Math.hypot(tc.x - d.x, tc.y - d.y) < PROC_LANDMARK_R + tc.r + 2) return false;
      }
    }

    for (const other of acceptedPlots) {
      if (minDistToPolyline(other, lane.points) < padR + streetHalf + 1) return false;
      for (const tc of lane.turningCircles) {
        if (Math.hypot(other.x - tc.x, other.y - tc.y) < padR + tc.r + 1) return false;
      }
    }

    for (const otherLane of acceptedLanes) {
      if (polyToPolyDist(lane.points, false, otherLane.points, false) < PROC_SIDE_STREET_STROKE + 2) {
        return false;
      }
      for (const tc of lane.turningCircles) {
        if (minDistToPolyline(tc, otherLane.points, false) < tc.r + streetHalf + 2) return false;
        for (const otc of otherLane.turningCircles) {
          if (Math.hypot(tc.x - otc.x, tc.y - otc.y) < tc.r + otc.r + 2) return false;
        }
      }
      for (const otc of otherLane.turningCircles) {
        if (minDistToPolyline(otc, lane.points, false) < otc.r + streetHalf + 2) return false;
      }
    }
  }

  return true;
}

function buildProceduralColonySpecs(rng, ring, river, spokes, downtown) {
  const targetCount = 10;
  const presets = ['large', 'large', 'large', 'large', 'large', 'large', 'long', 'one', 'one', 'one'];
  // Deterministic shuffle of preset order per city
  for (let i = presets.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = presets[i];
    presets[i] = presets[j];
    presets[j] = tmp;
  }

  const baseShift = randRange(rng, 0, Math.PI * 2);
  const chosenSpecs = [];
  const acceptedPlots = [];
  const acceptedLanes = [];
  const acceptedLabels = [];

  const tryPlace = (presetOrder, targetSlots, angleWobble = 7, steps = 72) => {
    for (let slot = 0; slot < presetOrder.length && chosenSpecs.length < targetSlots; slot += 1) {
      const preferredTheta = baseShift + (slot / presetOrder.length) * Math.PI * 2;
      const tryVariants = [presetOrder[slot], 'large', 'long', 'one', 'tight', 'compact', 'mini'];
      let placed = false;

      const angleOffsets = [0];
      for (let step = 1; step <= steps; step += 1) {
        const delta = (step / steps) * Math.PI;
        angleOffsets.push(delta, -delta);
      }

      for (const variant of tryVariants) {
        if (placed) break;
        const preset = makePreset(variant);
        for (const delta of angleOffsets) {
          const theta = preferredTheta + delta;
          const anchor = ring.evalAt(theta);
          const normal = ring.outwardNormalDeg(theta);
          const angle = Number((normal + (angleWobble > 0 ? randRange(rng, -angleWobble, angleWobble) : 0)).toFixed(1));
          const cand = estimatePlotPointsForCandidate(anchor, angle, preset);
          if (
            isCandidateClear(cand, {
              ring,
              river,
              spokes,
              downtown,
              acceptedPlots,
              acceptedLanes,
              acceptedLabels,
            })
          ) {
            chosenSpecs.push({
              id: `c-${chosenSpecs.length}`,
              side: sideLabelForAngle(angle),
              anchor,
              angle,
              ...preset,
            });
            acceptedPlots.push(...cand.pts);
            acceptedLanes.push(...cand.lanes);
            acceptedLabels.push(cand.labelPt);
            placed = true;
            break;
          }
        }
      }
    }
  };

  tryPlace(presets, targetCount);

  const capacityOf = (specs) =>
    specs.reduce(
      (sum, s) =>
        sum +
        (s.spinePlotUs ? s.spinePlotUs.length * 2 : 0) +
        s.crossLanes.reduce((ls, l) => ls + l.plotVs.length * l.sides.length, 0),
      0
    );

  let extraAttempts = 0;
  while (capacityOf(chosenSpecs) < 122 && extraAttempts < 6) {
    extraAttempts += 1;
    const beforeCap = capacityOf(chosenSpecs);
    tryPlace(['large', 'long', 'one', 'tight', 'compact', 'mini'], chosenSpecs.length + 5, 0, 144);
    if (capacityOf(chosenSpecs) === beforeCap) break;
  }

  return chosenSpecs;
}

function generateProceduralScenery({ cityId, ring, river, spokes, downtownRoads, colonies, allPlotPoints, downtown }) {
  const rng = createRng(hashSeed(`${cityId}:scenery`));
  const parks = [];
  const trees = [];
  const fillerBuildings = [];

  const isClear = (pt, radius, extraHousePad = 14) => {
    if (pt.x - radius < 50 || pt.x + radius > PROC_MAP_WIDTH - 50) return false;
    if (pt.y - radius < 50 || pt.y + radius > PROC_MAP_HEIGHT - 50) return false;
    if (pointInsideRing(pt, ring)) return false;
    if (minDistToPolyline(pt, river.points) < river.halfWidth + radius + 12) return false;
    if (minDistToPolyline(pt, ring.points, true) < radius + 28) return false;
    for (const s of spokes) {
      if (minDistToPolyline(pt, s.points) < radius + 30) return false;
    }
    for (const r of downtownRoads) {
      if (minDistToPolyline(pt, r.points) < radius + 24) return false;
    }
    for (const loc of downtown) {
      if (Math.hypot(pt.x - loc.x, pt.y - loc.y) < radius + 62) return false;
    }
    for (const col of colonies) {
      for (const lane of col.lanes) {
        if (minDistToPolyline(pt, lane.points) < radius + 22) return false;
        for (const tc of lane.turningCircles) {
          if (Math.hypot(pt.x - tc.x, pt.y - tc.y) < radius + tc.r + 16) return false;
        }
      }
      if (Math.hypot(pt.x - col.labelX, pt.y - col.labelY) < radius + 54) return false;
    }
    for (const h of allPlotPoints) {
      if (Math.hypot(pt.x - h.x, pt.y - h.y) < radius + 30 + extraHousePad) return false;
    }
    return true;
  };

  // Fully seeded parks (no hardcoded park positions)
  for (let attempt = 0; attempt < 420 && parks.length < 9; attempt += 1) {
    const rx = Math.round(randRange(rng, 64, 100));
    const ry = Math.round(randRange(rng, 44, 68));
    const cand = {
      x: Math.round(randRange(rng, 160, PROC_MAP_WIDTH - 160)),
      y: Math.round(randRange(rng, 160, PROC_MAP_HEIGHT - 160)),
    };
    const r = Math.max(rx, ry) * 0.72;
    if (!isClear(cand, r, 8)) continue;
    if (parks.some((p) => Math.hypot(cand.x - p.x, cand.y - p.y) < r + Math.max(p.rx, p.ry) + 50)) {
      continue;
    }
    parks.push({
      x: cand.x,
      y: cand.y,
      rx,
      ry,
      rotation: Number(randRange(rng, -22, 22).toFixed(1)),
    });
    const parkTrees = randInt(rng, 4, 6);
    for (let t = 0; t < parkTrees; t += 1) {
      trees.push({
        x: Number((cand.x + randRange(rng, -rx * 0.52, rx * 0.52)).toFixed(1)),
        y: Number((cand.y + randRange(rng, -ry * 0.48, ry * 0.48)).toFixed(1)),
        r: Number(randRange(rng, 8, 14).toFixed(1)),
        shade: randInt(rng, 0, 2),
      });
    }
  }

  for (let attempt = 0; attempt < 750 && fillerBuildings.length < 68; attempt += 1) {
    const pt = {
      x: Math.round(randRange(rng, 110, PROC_MAP_WIDTH - 110)),
      y: Math.round(randRange(rng, 110, PROC_MAP_HEIGHT - 110)),
    };
    const w = Math.round(randRange(rng, 32, 70));
    const h = Math.round(randRange(rng, 24, 50));
    const rad = Math.hypot(w, h) * 0.52;
    if (!isClear(pt, rad, 12)) continue;
    if (parks.some((p) => Math.hypot(pt.x - p.x, pt.y - p.y) < rad + Math.max(p.rx, p.ry) + 10)) {
      continue;
    }
    if (fillerBuildings.some((b) => Math.hypot(pt.x - b.x, pt.y - b.y) < rad + Math.hypot(b.w, b.h) * 0.5 + 12)) {
      continue;
    }
    fillerBuildings.push({
      x: pt.x,
      y: pt.y,
      w,
      h,
      rotation: Number(randRange(rng, -15, 15).toFixed(1)),
      hasWindow: rng() < 0.65,
      windowTone: rng() < 0.25 ? 'cyan' : rng() < 0.1 ? 'green' : 'slate',
    });
  }

  for (let attempt = 0; attempt < 950 && trees.length < 165; attempt += 1) {
    const pt = {
      x: Number(randRange(rng, 80, PROC_MAP_WIDTH - 80).toFixed(1)),
      y: Number(randRange(rng, 80, PROC_MAP_HEIGHT - 80).toFixed(1)),
    };
    const r = Number(randRange(rng, 7, 13).toFixed(1));
    if (!isClear(pt, r, 4)) continue;
    if (fillerBuildings.some((b) => Math.hypot(pt.x - b.x, pt.y - b.y) < r + Math.hypot(b.w, b.h) * 0.5 + 6)) {
      continue;
    }
    trees.push({ x: pt.x, y: pt.y, r, shade: randInt(rng, 0, 2) });
  }

  return { parks, trees, fillerBuildings };
}

function computeProceduralCityLayout(downtownLocations, houseLocations, cityId) {
  const downtownInput = Array.isArray(downtownLocations) ? downtownLocations : [];
  const housesInput = Array.isArray(houseLocations) ? houseLocations : [];
  const rng = createRng(hashSeed(`${cityId}:layout`));

  const ring = buildProceduralRing(rng);
  const river = buildProceduralRiver(rng, ring);
  const { outposts, spokes } = buildSpokesAndOutposts(rng, ring, river);
  const { landmarks, downtownRoads, downtownBlocks } = buildDowntownLandmarksAndRoads(
    rng,
    ring,
    river,
    downtownInput
  );

  const outpostEntries = downtownInput
    .filter((loc) => loc && Object.prototype.hasOwnProperty.call(outposts, loc.id))
    .map((loc) => ({ ...loc, x: outposts[loc.id].x, y: outposts[loc.id].y }));

  const downtown = [...landmarks, ...outpostEntries];

  const colonySpecs = buildProceduralColonySpecs(rng, ring, river, spokes, downtown);
  const { colonies: blueprints, slotOrder } = generateColoniesAndSlotOrder(colonySpecs, cityId);

  const colonyGeoms = blueprints.map((col) => {
    const lanes = [];
    const mainSteps = 12;
    const mainPoints = [];
    for (let i = 0; i <= mainSteps; i += 1) {
      const u = (col.mainLen * i) / mainSteps;
      const v = streetLocalOffset(u, col.mainLen, col.bend);
      mainPoints.push(localToWorld(col.anchor, col.angle, u, v));
    }
    const mainEnd = mainPoints[mainPoints.length - 1];
    lanes.push({
      index: 0,
      kind: 'main',
      connectsTo: 'ring',
      points: mainPoints,
      path: pointsToPath(mainPoints, false),
      turningCircles: [{ x: mainEnd.x, y: mainEnd.y, r: PROC_TURNING_CIRCLE_R }],
      labelAnchor: {
        x: mainPoints[Math.floor(mainSteps * 0.5)].x,
        y: mainPoints[Math.floor(mainSteps * 0.5)].y,
        angle: normalizeReadableAngle(col.angle),
      },
    });

    col.crossLanes.forEach((laneSpec, idx) => {
      const junctionV = streetLocalOffset(laneSpec.u, col.mainLen, col.bend);
      const pts = [];
      const steps = 8;
      for (let i = 0; i <= steps; i += 1) {
        const v = -laneSpec.halfSpan + (laneSpec.halfSpan * 2 * i) / steps;
        pts.push(localToWorld(col.anchor, col.angle, laneSpec.u, junctionV + v));
      }
      const pStart = pts[0];
      const pEnd = pts[pts.length - 1];
      const midPt = pts[Math.floor(steps * 0.5)];
      lanes.push({
        index: idx + 1,
        kind: 'cross',
        connectsTo: 0,
        junction: localToWorld(col.anchor, col.angle, laneSpec.u, junctionV),
        points: pts,
        path: pointsToPath(pts, false),
        turningCircles: [
          { x: pStart.x, y: pStart.y, r: PROC_TURNING_CIRCLE_R - 2 },
          { x: pEnd.x, y: pEnd.y, r: PROC_TURNING_CIRCLE_R - 2 },
        ],
        labelAnchor: {
          x: midPt.x,
          y: midPt.y,
          angle: normalizeReadableAngle(col.angle + 90),
        },
      });
    });

    const endRad = (col.angle * Math.PI) / 180;
    const labelX = Number((mainEnd.x + Math.cos(endRad) * 58).toFixed(1));
    const labelY = Number((mainEnd.y + Math.sin(endRad) * 58).toFixed(1));
    return { lanes, labelX, labelY };
  });

  const plotWorldByColony = blueprints.map((col) =>
    col.plots.map((plot) => {
      const pos = localToWorld(col.anchor, col.angle, plot.u, plot.v);
      return {
        plotKey: `${col.id}-p${plot.localIdx}`,
        colonyIndex: col.index,
        colony: col.name,
        side: col.side,
        localIdx: plot.localIdx,
        laneIndex: plot.laneIndex,
        x: pos.x,
        y: pos.y,
        rotation: Number((col.angle + plot.localFacingDeg).toFixed(1)),
        scale: plot.scale,
        shape: plot.shape,
      };
    })
  );

  const occupiedKeys = new Set();
  const assignedPerColony = blueprints.map(() => []);
  const placedHouses = housesInput.map((house, index) => {
    const slot = slotOrder[index];
    if (!slot) {
      throw new Error(`No available colony plot for house index ${index} in city ${cityId}`);
    }
    const worldPlot = plotWorldByColony[slot.colonyIndex][slot.plotIndex];
    occupiedKeys.add(worldPlot.plotKey);

    const entry = {
      ...house,
      x: worldPlot.x,
      y: worldPlot.y,
      colonyIndex: worldPlot.colonyIndex,
      colony: worldPlot.colony,
      side: worldPlot.side,
      laneIndex: worldPlot.laneIndex,
      rotation: worldPlot.rotation,
      scale: worldPlot.scale,
      shape: worldPlot.shape,
      plotKey: worldPlot.plotKey,
      street: null,
    };
    assignedPerColony[slot.colonyIndex].push(entry);
    return entry;
  });

  const emptyPlots = [];
  for (const colPlots of plotWorldByColony) {
    for (const p of colPlots) {
      if (!occupiedKeys.has(p.plotKey)) {
        emptyPlots.push(p);
      }
    }
  }

  const colonies = blueprints.map((col, idx) => {
    const members = assignedPerColony[idx];
    const hasStreetNames = members.length > 5;
    const geom = colonyGeoms[idx];

    const lanes = geom.lanes.map((lane, lIdx) => ({
      ...lane,
      name: hasStreetNames ? col.streetNames[lIdx] || col.streetNames[0] : null,
    }));

    if (hasStreetNames) {
      for (const h of members) {
        const lane = lanes[h.laneIndex] || lanes[0];
        h.street = lane.name;
      }
    }

    return {
      index: col.index,
      id: col.id,
      side: col.side,
      name: col.name,
      capacity: col.capacity,
      houseCount: members.length,
      angle: col.angle,
      anchor: { ...col.anchor },
      connectsTo: 'ring',
      lanes,
      streetName: hasStreetNames ? col.streetNames[0] : null,
      streetLabel: lanes[0].labelAnchor,
      namedStreets: hasStreetNames ? lanes.map((l) => l.name) : [],
      labelX: geom.labelX,
      labelY: geom.labelY,
    };
  });

  const allPlotPoints = plotWorldByColony.flat();
  const scenery = generateProceduralScenery({
    cityId,
    ring,
    river,
    spokes,
    downtownRoads,
    colonies,
    allPlotPoints,
    downtown,
  });

  return {
    cityId,
    procedural: true,
    viewBox: { width: PROC_MAP_WIDTH, height: PROC_MAP_HEIGHT },
    center: { x: ring.cx, y: ring.cy },
    downtownOffset: { x: 0, y: 0 },
    ringRoad: {
      left: ring.left,
      right: ring.right,
      top: ring.top,
      bottom: ring.bottom,
      points: ring.points,
      path: ring.path,
    },
    spokes,
    downtownRoads,
    downtownBlocks,
    riverPath: river.path,
    riverPoints: river.points,
    riverBounds: { minY: river.minY, maxY: river.maxY, halfWidth: river.halfWidth },
    outposts,
    downtown,
    houses: placedHouses,
    emptyPlots,
    colonies,
    scenery,
    roadStroke: PROC_ROAD_STROKE,
    sideStreetStroke: PROC_SIDE_STREET_STROKE,
  };
}

module.exports = {
  PROC_MAP_WIDTH,
  PROC_MAP_HEIGHT,
  PROC_ROAD_STROKE,
  PROC_SIDE_STREET_STROKE,
  PROC_TURNING_CIRCLE_R,
  PROC_PLOT_R,
  PROC_LANDMARK_R,
  minDistToPolyline,
  polyToPolyDist,
  segmentsIntersect,
  pointInsideRing,
  computeProceduralCityLayout,
};
