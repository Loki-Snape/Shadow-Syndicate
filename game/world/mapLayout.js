const {
  hashSeed,
  createRng,
  randInt,
  randRange,
  generateColoniesAndSlotOrder,
} = require('./colonies');

const MAP_WIDTH = 4200;
const MAP_HEIGHT = 3200;
const CENTER_X = 2100;
const CENTER_Y = 1600;

// Offset that keeps Downtown in the middle with its exact relative positions
const DOWNTOWN_OFFSET_X = 1300;
const DOWNTOWN_OFFSET_Y = 1150;

const ROAD_STROKE = 22;
const SIDE_STREET_STROKE = 14;
const TURNING_CIRCLE_R = 26;

const RING_ROAD = {
  left: 1060,
  right: 3140,
  top: 920,
  bottom: 2280,
  r: 300,
};

function ringCornerPoint(corner, deg) {
  const rad = (deg * Math.PI) / 180;
  let cx = RING_ROAD.left + RING_ROAD.r;
  let cy = RING_ROAD.top + RING_ROAD.r;
  if (corner === 'ne') {
    cx = RING_ROAD.right - RING_ROAD.r;
    cy = RING_ROAD.top + RING_ROAD.r;
  } else if (corner === 'se') {
    cx = RING_ROAD.right - RING_ROAD.r;
    cy = RING_ROAD.bottom - RING_ROAD.r;
  } else if (corner === 'sw') {
    cx = RING_ROAD.left + RING_ROAD.r;
    cy = RING_ROAD.bottom - RING_ROAD.r;
  }
  return {
    x: Number((cx + RING_ROAD.r * Math.cos(rad)).toFixed(1)),
    y: Number((cy + RING_ROAD.r * Math.sin(rad)).toFixed(1)),
  };
}

// 10 colonies encircling Downtown (north, south, east, west, and all 4 corners)
// Total capacity: 128 plots (fits 10 fixed + 75 players + 35 future = 120 houses)
const COLONY_SPECS = [
  { id: 'c-north-w', side: 'north', anchor: { x: 1730, y: 920 }, angle: -98, length: 740, capacity: 12 },
  { id: 'c-east-n', side: 'east', anchor: { x: 3140, y: 1280 }, angle: -8, length: 740, capacity: 12 },
  { id: 'c-south-e', side: 'south', anchor: { x: 2470, y: 2280 }, angle: 82, length: 740, capacity: 12 },
  { id: 'c-west-s', side: 'west', anchor: { x: 1060, y: 1965 }, angle: 174, length: 740, capacity: 12 },
  { id: 'c-ne', side: 'ne', anchor: ringCornerPoint('ne', -45), angle: -42, length: 860, capacity: 14 },
  { id: 'c-sw', side: 'sw', anchor: ringCornerPoint('sw', 135), angle: 138, length: 860, capacity: 14 },
  { id: 'c-nw', side: 'nw', anchor: ringCornerPoint('nw', -135), angle: -138, length: 860, capacity: 14 },
  { id: 'c-se', side: 'se', anchor: ringCornerPoint('se', 45), angle: 42, length: 860, capacity: 14 },
  { id: 'c-north-e', side: 'north', anchor: { x: 2470, y: 920 }, angle: -82, length: 740, capacity: 12 },
  { id: 'c-south-w', side: 'south', anchor: { x: 1730, y: 2280 }, angle: 98, length: 740, capacity: 12 },
];

const OUTPOST_POSITIONS = {
  'outpost-north': { x: 2100, y: 100 },
  'outpost-south': { x: 2100, y: 3100 },
  'outpost-west': { x: 100, y: 1600 },
  'outpost-east': { x: 4100, y: 1600 },
};

// Conservative river band covering the full east-west river path + half stroke width
const RIVER_BOUNDS = {
  minY: 1680,
  maxY: 1815,
};

function streetLocalOffset(u, length, bend, bendCycles) {
  return bend * Math.sin((u / length) * Math.PI * bendCycles);
}

function streetLocalSlope(u, length, bend, bendCycles) {
  const k = (Math.PI * bendCycles) / length;
  return bend * k * Math.cos(u * k);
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

function sampleStreetPoints(spec, bend, bendCycles, steps = 16) {
  const pts = [];
  for (let i = 0; i <= steps; i += 1) {
    const u = (spec.length * i) / steps;
    const v = streetLocalOffset(u, spec.length, bend, bendCycles);
    pts.push(localToWorld(spec.anchor, spec.angle, u, v));
  }
  return pts;
}

function pointsToSvgPath(points) {
  if (!points.length) return '';
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length; i += 1) {
    d += ` L ${points[i].x} ${points[i].y}`;
  }
  return d;
}

function buildRingRoadPath() {
  const { left, right, top, bottom, r } = RING_ROAD;
  return [
    `M ${left + r} ${top}`,
    `L ${right - r} ${top}`,
    `A ${r} ${r} 0 0 1 ${right} ${top + r}`,
    `L ${right} ${bottom - r}`,
    `A ${r} ${r} 0 0 1 ${right - r} ${bottom}`,
    `L ${left + r} ${bottom}`,
    `A ${r} ${r} 0 0 1 ${left} ${bottom - r}`,
    `L ${left} ${top + r}`,
    `A ${r} ${r} 0 0 1 ${left + r} ${top}`,
    'Z',
  ].join(' ');
}

function buildRiverPath() {
  // Extends the exact Downtown river curve smoothly across the full 4200px width
  const dx = DOWNTOWN_OFFSET_X;
  const dy = DOWNTOWN_OFFSET_Y;
  return [
    `M -40 1755`,
    `C 460 1730, 880 1795, ${dx - 20} ${dy + 625}`,
    `C ${dx + 240} ${dy + 605}, ${dx + 420} ${dy + 645}, ${dx + 620} ${dy + 595}`,
    `C ${dx + 820} ${dy + 545}, ${dx + 1020} ${dy + 615}, ${dx + 1240} ${dy + 590}`,
    `C ${dx + 1410} ${dy + 572}, ${dx + 1510} ${dy + 605}, ${dx + 1620} ${dy + 595}`,
    `C 3320 1720, 3780 1775, 4240 1745`,
  ].join(' ');
}

function distanceToRingRoad(pt) {
  const { left, right, top, bottom, r } = RING_ROAD;
  const inX = pt.x >= left + r && pt.x <= right - r;
  const inY = pt.y >= top + r && pt.y <= bottom - r;

  if (inX && pt.y <= top + r) return Math.abs(pt.y - top);
  if (inX && pt.y >= bottom - r) return Math.abs(pt.y - bottom);
  if (inY && pt.x <= left + r) return Math.abs(pt.x - left);
  if (inY && pt.x >= right - r) return Math.abs(pt.x - right);

  const cx = pt.x < CENTER_X ? left + r : right - r;
  const cy = pt.y < CENTER_Y ? top + r : bottom - r;
  return Math.abs(Math.hypot(pt.x - cx, pt.y - cy) - r);
}

function distancePointToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function minDistanceToPolyline(pt, points) {
  let minDist = Infinity;
  for (let i = 1; i < points.length; i += 1) {
    const d = distancePointToSegment(
      pt.x,
      pt.y,
      points[i - 1].x,
      points[i - 1].y,
      points[i].x,
      points[i].y
    );
    if (d < minDist) minDist = d;
  }
  return minDist;
}

function generateScenery({ cityName, colonies, allPlotPoints, downtown }) {
  const rng = createRng(hashSeed(`${cityName}:scenery`));
  const parks = [];
  const trees = [];
  const fillerBuildings = [];

  const isClearOfAll = (pt, radius, extraHousePad = 24) => {
    if (pt.x - radius < 60 || pt.x + radius > MAP_WIDTH - 60) return false;
    if (pt.y - radius < 60 || pt.y + radius > MAP_HEIGHT - 60) return false;

    // River exclusion
    if (pt.y + radius > RIVER_BOUNDS.minY - 8 && pt.y - radius < RIVER_BOUNDS.maxY + 8) {
      return false;
    }

    // Main north-south and east-west highways
    if (Math.abs(pt.x - CENTER_X) < radius + 34) return false;
    if (Math.abs(pt.y - CENTER_Y) < radius + 34) return false;

    // Ring road
    if (distanceToRingRoad(pt) < radius + 30) return false;

    // Downtown core box (keeps downtown clean)
    const inDowntown =
      pt.x > DOWNTOWN_OFFSET_X + 200 &&
      pt.x < DOWNTOWN_OFFSET_X + 1400 &&
      pt.y > DOWNTOWN_OFFSET_Y + 120 &&
      pt.y < DOWNTOWN_OFFSET_Y + 810;
    if (inDowntown) return false;

    // Downtown markers & outposts
    for (const loc of downtown) {
      if (Math.hypot(pt.x - loc.x, pt.y - loc.y) < radius + 68) return false;
    }

    // Colony streets & turning circles
    for (const col of colonies) {
      if (minDistanceToPolyline(pt, col.streetPoints) < radius + 28) return false;
      if (Math.hypot(pt.x - col.turningCircle.x, pt.y - col.turningCircle.y) < radius + col.turningCircle.r + 22) {
        return false;
      }
      if (Math.hypot(pt.x - col.labelX, pt.y - col.labelY) < radius + 64) return false;
    }

    // Reserve all possible colony house plots so scenery never moves when players join
    for (const h of allPlotPoints) {
      if (Math.hypot(pt.x - h.x, pt.y - h.y) < radius + 34 + extraHousePad) return false;
    }

    return true;
  };

  // Curated small park candidates around open city pockets (verified with isClearOfAll)
  const parkSeeds = [
    { x: 640, y: 1410, rx: 115, ry: 72 },
    { x: 3560, y: 1960, rx: 115, ry: 72 },
    { x: 1460, y: 1220, rx: 76, ry: 52 },
    { x: 2760, y: 1210, rx: 72, ry: 50 },
    { x: 1350, y: 2040, rx: 84, ry: 56 },
    { x: 2880, y: 2020, rx: 80, ry: 54 },
    { x: 2100, y: 470, rx: 95, ry: 60 },
    { x: 640, y: 2680, rx: 105, ry: 72 },
    { x: 3560, y: 520, rx: 105, ry: 72 },
    { x: 3560, y: 2680, rx: 105, ry: 72 },
    { x: 640, y: 520, rx: 105, ry: 72 },
    { x: 2100, y: 2740, rx: 95, ry: 56 },
  ];

  for (const cand of parkSeeds) {
    const r = Math.max(cand.rx, cand.ry) * 0.72;
    if (!isClearOfAll(cand, r, 10)) continue;
    const rot = Number(randRange(rng, -18, 18).toFixed(1));
    parks.push({
      x: cand.x,
      y: cand.y,
      rx: cand.rx,
      ry: cand.ry,
      rotation: rot,
    });
    const parkTrees = randInt(rng, 4, 7);
    for (let t = 0; t < parkTrees; t += 1) {
      const tx = Number((cand.x + randRange(rng, -cand.rx * 0.55, cand.rx * 0.55)).toFixed(1));
      const ty = Number((cand.y + randRange(rng, -cand.ry * 0.5, cand.ry * 0.5)).toFixed(1));
      trees.push({
        x: tx,
        y: ty,
        r: Number(randRange(rng, 10, 17).toFixed(1)),
        shade: randInt(rng, 0, 2),
      });
    }
  }

  // Unlabelled filler buildings around outer districts and empty corners
  let attempts = 0;
  while (fillerBuildings.length < 78 && attempts < 700) {
    attempts += 1;
    const pt = {
      x: Math.round(randRange(rng, 140, MAP_WIDTH - 140)),
      y: Math.round(randRange(rng, 140, MAP_HEIGHT - 140)),
    };
    const w = Math.round(randRange(rng, 38, 86));
    const h = Math.round(randRange(rng, 28, 62));
    const rad = Math.hypot(w, h) * 0.52;
    if (!isClearOfAll(pt, rad, 18)) continue;

    let hitsOther = false;
    for (const p of parks) {
      if (Math.hypot(pt.x - p.x, pt.y - p.y) < rad + Math.max(p.rx, p.ry) + 12) {
        hitsOther = true;
        break;
      }
    }
    if (hitsOther) continue;
    for (const b of fillerBuildings) {
      if (Math.hypot(pt.x - b.x, pt.y - b.y) < rad + Math.hypot(b.w, b.h) * 0.5 + 16) {
        hitsOther = true;
        break;
      }
    }
    if (hitsOther) continue;

    fillerBuildings.push({
      x: pt.x,
      y: pt.y,
      w,
      h,
      rotation: Number(randRange(rng, -12, 12).toFixed(1)),
      hasWindow: rng() < 0.65,
      windowTone: rng() < 0.25 ? 'cyan' : rng() < 0.1 ? 'green' : 'slate',
    });
  }

  // Scattered trees around the city edges, yards, and between blocks
  let treeAttempts = 0;
  while (trees.length < 180 && treeAttempts < 900) {
    treeAttempts += 1;
    const pt = {
      x: Number(randRange(rng, 100, MAP_WIDTH - 100).toFixed(1)),
      y: Number(randRange(rng, 100, MAP_HEIGHT - 100).toFixed(1)),
    };
    const r = Number(randRange(rng, 8, 16).toFixed(1));
    if (!isClearOfAll(pt, r, 4)) continue;

    let hitsBuilding = false;
    for (const b of fillerBuildings) {
      if (Math.hypot(pt.x - b.x, pt.y - b.y) < r + Math.hypot(b.w, b.h) * 0.5 + 8) {
        hitsBuilding = true;
        break;
      }
    }
    if (hitsBuilding) continue;

    trees.push({
      x: pt.x,
      y: pt.y,
      r,
      shade: randInt(rng, 0, 2),
    });
  }

  return { parks, trees, fillerBuildings };
}

function computeCityLayout(downtownLocations, houseLocations, cityName = 'Claude Town') {
  const downtownInput = Array.isArray(downtownLocations) ? downtownLocations : [];
  const housesInput = Array.isArray(houseLocations) ? houseLocations : [];

  const { colonies: blueprints, slotOrder } = generateColoniesAndSlotOrder(
    COLONY_SPECS,
    cityName
  );

  // Move Downtown cleanly to the center and Outposts to the four outer edges
  const downtown = downtownInput.map((loc) => {
    if (loc && Object.prototype.hasOwnProperty.call(OUTPOST_POSITIONS, loc.id)) {
      const pos = OUTPOST_POSITIONS[loc.id];
      return { ...loc, x: pos.x, y: pos.y };
    }
    return {
      ...loc,
      x: loc.x + DOWNTOWN_OFFSET_X,
      y: loc.y + DOWNTOWN_OFFSET_Y,
    };
  });

  // Precompute street geometry for every colony
  const streetGeom = blueprints.map((col) => {
    const streetPoints = sampleStreetPoints(col, col.bend, col.bendCycles, 16);
    const startPt = streetPoints[0];
    const endPt = streetPoints[streetPoints.length - 1];
    const midIdx = Math.floor(streetPoints.length * 0.5);
    const midPt = streetPoints[midIdx];
    const nextPt = streetPoints[Math.min(streetPoints.length - 1, midIdx + 1)];
    const midAngleDeg = (Math.atan2(nextPt.y - midPt.y, nextPt.x - midPt.x) * 180) / Math.PI;
    const endAngleRad = (col.angle * Math.PI) / 180;
    const labelAnchor = {
      x: Number((endPt.x + Math.cos(endAngleRad) * 76).toFixed(1)),
      y: Number((endPt.y + Math.sin(endAngleRad) * 76).toFixed(1)),
    };

    return {
      streetPoints,
      streetPath: pointsToSvgPath(streetPoints),
      startPt,
      turningCircle: { x: endPt.x, y: endPt.y, r: TURNING_CIRCLE_R },
      streetLabel: {
        x: midPt.x,
        y: midPt.y,
        angle: normalizeReadableAngle(midAngleDeg),
      },
      labelX: labelAnchor.x,
      labelY: labelAnchor.y,
    };
  });

  // Assign houses deterministically to shuffled colony plots across all sides
  const assignedPerColony = blueprints.map(() => []);
  const placedHouses = housesInput.map((house, index) => {
    const slot = slotOrder[index];
    if (!slot) {
      throw new Error(`No available colony plot for house index ${index}`);
    }
    const col = blueprints[slot.colonyIndex];
    const plot = col.plots[slot.plotIndex];
    const curveV = streetLocalOffset(plot.u, col.length, col.bend, col.bendCycles);
    const slope = streetLocalSlope(plot.u, col.length, col.bend, col.bendCycles);
    const tangentDeg = (Math.atan(slope) * 180) / Math.PI;
    const pos = localToWorld(col.anchor, col.angle, plot.u, curveV + plot.vOffset);

    // Orient house so its front faces the street
    const facingDeg =
      col.angle + tangentDeg + (plot.side === -1 ? 180 : 0) + plot.angleJitter;

    const entry = {
      ...house,
      x: pos.x,
      y: pos.y,
      colonyIndex: col.index,
      colony: col.name,
      side: col.side,
      rotation: Number(facingDeg.toFixed(1)),
      scale: plot.scale,
      shape: plot.shape,
      street: null,
    };
    assignedPerColony[col.index].push(entry);
    return entry;
  });

  const colonies = blueprints.map((col, idx) => {
    const members = assignedPerColony[idx];
    const hasStreetName = members.length > 5;
    const geom = streetGeom[idx];

    if (hasStreetName) {
      for (const h of members) {
        h.street = col.streetName;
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
      length: col.length,
      anchor: { ...col.anchor },
      connectsTo: 'ring',
      streetPoints: geom.streetPoints,
      streetPath: geom.streetPath,
      turningCircle: geom.turningCircle,
      streetName: hasStreetName ? col.streetName : null,
      streetLabel: geom.streetLabel,
      labelX: geom.labelX,
      labelY: geom.labelY,
    };
  });

  const allPlotPoints = [];
  for (const col of blueprints) {
    for (const plot of col.plots) {
      const curveV = streetLocalOffset(plot.u, col.length, col.bend, col.bendCycles);
      allPlotPoints.push(localToWorld(col.anchor, col.angle, plot.u, curveV + plot.vOffset));
    }
  }

  const scenery = generateScenery({
    cityName,
    colonies,
    allPlotPoints,
    downtown,
  });

  return {
    viewBox: { width: MAP_WIDTH, height: MAP_HEIGHT },
    center: { x: CENTER_X, y: CENTER_Y },
    downtownOffset: { x: DOWNTOWN_OFFSET_X, y: DOWNTOWN_OFFSET_Y },
    ringRoad: { ...RING_ROAD, path: buildRingRoadPath() },
    riverPath: buildRiverPath(),
    riverBounds: { ...RIVER_BOUNDS },
    outposts: { ...OUTPOST_POSITIONS },
    downtown,
    houses: placedHouses,
    colonies,
    scenery,
    roadStroke: ROAD_STROKE,
    sideStreetStroke: SIDE_STREET_STROKE,
  };
}

module.exports = {
  MAP_WIDTH,
  MAP_HEIGHT,
  CENTER_X,
  CENTER_Y,
  DOWNTOWN_OFFSET_X,
  DOWNTOWN_OFFSET_Y,
  ROAD_STROKE,
  SIDE_STREET_STROKE,
  TURNING_CIRCLE_R,
  RING_ROAD,
  COLONY_SPECS,
  OUTPOST_POSITIONS,
  RIVER_BOUNDS,
  distanceToRingRoad,
  minDistanceToPolyline,
  computeCityLayout,
};
