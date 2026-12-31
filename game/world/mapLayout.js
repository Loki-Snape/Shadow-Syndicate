const {
  hashSeed,
  createRng,
  randInt,
  randRange,
  generateColoniesAndSlotOrder,
} = require('./colonies');
const { computeProceduralCityLayout } = require('./cityProcedural');

// Compact world (~25% smaller each way than 4200x3200)
const MAP_WIDTH = 3200;
const MAP_HEIGHT = 2400;
const CENTER_X = 1600;
const CENTER_Y = 1200;

// Offset that keeps Downtown centered with its exact relative positions
const DOWNTOWN_OFFSET_X = 800;
const DOWNTOWN_OFFSET_Y = 750;

const ROAD_STROKE = 20;
const SIDE_STREET_STROKE = 12;
const TURNING_CIRCLE_R = 18;

const RING_ROAD = {
  left: 940,
  right: 2260,
  top: 810,
  bottom: 1590,
  r: 200,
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

// Reusable compact block presets (main street + 1 or 2 cross lanes = 12 or 14 plots)
function sideBlock() {
  // Compact 10-plot block with 2 cross lanes that clears the EW highway & corner lobes
  return {
    mainLen: 560,
    spinePlotUs: [350],
    crossLanes: [
      { u: 236, halfSpan: 138, sides: [-1, 1], plotVs: [-92, 92] },
      { u: 464, halfSpan: 138, sides: [-1, 1], plotVs: [-92, 92] },
    ],
  };
}

function twoLaneLargeBlock() {
  // 16-plot corner block with 2 cross lanes
  return {
    mainLen: 486,
    spinePlotUs: [],
    crossLanes: [
      { u: 214, halfSpan: 196, sides: [-1, 1], plotVs: [-164, -90, 90, 164] },
      { u: 416, halfSpan: 192, sides: [-1, 1], plotVs: [-160, -88, 88, 160] },
    ],
  };
}

function oneLaneBlock() {
  // 12-plot block with 1 cross lane
  return {
    mainLen: 410,
    spinePlotUs: [108, 366],
    crossLanes: [
      { u: 236, halfSpan: 206, sides: [-1, 1], plotVs: [-174, -96, 96, 174] },
    ],
  };
}

// 10 compact colony blocks encircling Downtown on all sides and corners
// Total capacity: 132 plots (fits 10 fixed + 75 players + 35 future = 120 houses)
const COLONY_SPECS = [
  { id: 'c-north-w', side: 'north', anchor: { x: 1350, y: 810 }, angle: -90, ...oneLaneBlock() },
  { id: 'c-east-n', side: 'east', anchor: { x: 2260, y: 1030 }, angle: 0, ...sideBlock() },
  { id: 'c-south-e', side: 'south', anchor: { x: 1850, y: 1590 }, angle: 90, ...oneLaneBlock() },
  { id: 'c-west-n', side: 'west', anchor: { x: 940, y: 1030 }, angle: 180, ...sideBlock() },
  { id: 'c-ne', side: 'ne', anchor: ringCornerPoint('ne', -45), angle: -48, ...twoLaneLargeBlock() },
  { id: 'c-sw', side: 'sw', anchor: ringCornerPoint('sw', 135), angle: 140, ...twoLaneLargeBlock() },
  { id: 'c-nw', side: 'nw', anchor: ringCornerPoint('nw', -135), angle: -132, ...twoLaneLargeBlock() },
  { id: 'c-se', side: 'se', anchor: ringCornerPoint('se', 45), angle: 40, ...twoLaneLargeBlock() },
  { id: 'c-north-e', side: 'north', anchor: { x: 1850, y: 810 }, angle: -90, ...oneLaneBlock() },
  { id: 'c-south-w', side: 'south', anchor: { x: 1350, y: 1590 }, angle: 90, ...oneLaneBlock() },
];

const OUTPOST_POSITIONS = {
  'outpost-north': { x: 1600, y: 90 },
  'outpost-south': { x: 1600, y: 2310 },
  'outpost-west': { x: 90, y: 1200 },
  'outpost-east': { x: 3110, y: 1200 },
};

// Conservative river band covering the full east-west river path + half stroke width
const RIVER_BOUNDS = {
  minY: 1290,
  maxY: 1412,
};

function streetLocalOffset(u, length, bend) {
  return bend * Math.sin((u / length) * Math.PI);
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
  const dx = DOWNTOWN_OFFSET_X;
  const dy = DOWNTOWN_OFFSET_Y;
  return [
    `M -40 1358`,
    `C 280 1338, 560 1390, ${dx - 20} ${dy + 625}`,
    `C ${dx + 240} ${dy + 605}, ${dx + 420} ${dy + 645}, ${dx + 620} ${dy + 595}`,
    `C ${dx + 820} ${dy + 545}, ${dx + 1020} ${dy + 615}, ${dx + 1240} ${dy + 590}`,
    `C ${dx + 1410} ${dy + 572}, ${dx + 1510} ${dy + 605}, ${dx + 1620} ${dy + 595}`,
    `C 2680 1325, 2940 1372, 3240 1350`,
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

  const isClearOfAll = (pt, radius, extraHousePad = 14) => {
    if (pt.x - radius < 50 || pt.x + radius > MAP_WIDTH - 50) return false;
    if (pt.y - radius < 50 || pt.y + radius > MAP_HEIGHT - 50) return false;

    if (pt.y + radius > RIVER_BOUNDS.minY - 6 && pt.y - radius < RIVER_BOUNDS.maxY + 6) {
      return false;
    }

    if (Math.abs(pt.x - CENTER_X) < radius + 28) return false;
    if (Math.abs(pt.y - CENTER_Y) < radius + 28) return false;
    if (distanceToRingRoad(pt) < radius + 24) return false;

    const inDowntown =
      pt.x > DOWNTOWN_OFFSET_X + 200 &&
      pt.x < DOWNTOWN_OFFSET_X + 1400 &&
      pt.y > DOWNTOWN_OFFSET_Y + 120 &&
      pt.y < DOWNTOWN_OFFSET_Y + 810;
    if (inDowntown) return false;

    for (const loc of downtown) {
      if (Math.hypot(pt.x - loc.x, pt.y - loc.y) < radius + 58) return false;
    }

    for (const col of colonies) {
      for (const lane of col.lanes) {
        if (minDistanceToPolyline(pt, lane.points) < radius + 22) return false;
        for (const tc of lane.turningCircles) {
          if (Math.hypot(pt.x - tc.x, pt.y - tc.y) < radius + tc.r + 16) return false;
        }
      }
      if (Math.hypot(pt.x - col.labelX, pt.y - col.labelY) < radius + 52) return false;
    }

    for (const h of allPlotPoints) {
      if (Math.hypot(pt.x - h.x, pt.y - h.y) < radius + 28 + extraHousePad) return false;
    }

    return true;
  };

  const parkSeeds = [
    { x: 520, y: 1520, rx: 92, ry: 56 },
    { x: 2680, y: 1520, rx: 92, ry: 56 },
    { x: 1600, y: 420, rx: 72, ry: 50 },
    { x: 1600, y: 1980, rx: 72, ry: 50 },
    { x: 380, y: 1120, rx: 72, ry: 48 },
    { x: 2820, y: 1120, rx: 72, ry: 48 },
    { x: 1080, y: 1680, rx: 66, ry: 46 },
    { x: 2120, y: 1680, rx: 66, ry: 46 },
    { x: 420, y: 2050, rx: 86, ry: 58 },
    { x: 2780, y: 2050, rx: 86, ry: 58 },
    { x: 420, y: 340, rx: 86, ry: 58 },
    { x: 2780, y: 340, rx: 86, ry: 58 },
  ];

  for (const cand of parkSeeds) {
    const r = Math.max(cand.rx, cand.ry) * 0.7;
    if (!isClearOfAll(cand, r, 6)) continue;
    parks.push({
      x: cand.x,
      y: cand.y,
      rx: cand.rx,
      ry: cand.ry,
      rotation: Number(randRange(rng, -16, 16).toFixed(1)),
    });
    const parkTrees = randInt(rng, 4, 6);
    for (let t = 0; t < parkTrees; t += 1) {
      trees.push({
        x: Number((cand.x + randRange(rng, -cand.rx * 0.52, cand.rx * 0.52)).toFixed(1)),
        y: Number((cand.y + randRange(rng, -cand.ry * 0.48, cand.ry * 0.48)).toFixed(1)),
        r: Number(randRange(rng, 8, 14).toFixed(1)),
        shade: randInt(rng, 0, 2),
      });
    }
  }

  let attempts = 0;
  while (fillerBuildings.length < 64 && attempts < 700) {
    attempts += 1;
    const pt = {
      x: Math.round(randRange(rng, 110, MAP_WIDTH - 110)),
      y: Math.round(randRange(rng, 110, MAP_HEIGHT - 110)),
    };
    const w = Math.round(randRange(rng, 32, 68));
    const h = Math.round(randRange(rng, 24, 48));
    const rad = Math.hypot(w, h) * 0.52;
    if (!isClearOfAll(pt, rad, 12)) continue;

    let hits = false;
    for (const p of parks) {
      if (Math.hypot(pt.x - p.x, pt.y - p.y) < rad + Math.max(p.rx, p.ry) + 10) {
        hits = true;
        break;
      }
    }
    if (hits) continue;
    for (const b of fillerBuildings) {
      if (Math.hypot(pt.x - b.x, pt.y - b.y) < rad + Math.hypot(b.w, b.h) * 0.5 + 12) {
        hits = true;
        break;
      }
    }
    if (hits) continue;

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

  let treeAttempts = 0;
  while (trees.length < 150 && treeAttempts < 900) {
    treeAttempts += 1;
    const pt = {
      x: Number(randRange(rng, 80, MAP_WIDTH - 80).toFixed(1)),
      y: Number(randRange(rng, 80, MAP_HEIGHT - 80).toFixed(1)),
    };
    const r = Number(randRange(rng, 7, 13).toFixed(1));
    if (!isClearOfAll(pt, r, 4)) continue;

    let hitsBuilding = false;
    for (const b of fillerBuildings) {
      if (Math.hypot(pt.x - b.x, pt.y - b.y) < r + Math.hypot(b.w, b.h) * 0.5 + 6) {
        hitsBuilding = true;
        break;
      }
    }
    if (hitsBuilding) continue;

    trees.push({ x: pt.x, y: pt.y, r, shade: randInt(rng, 0, 2) });
  }

  return { parks, trees, fillerBuildings };
}

function computeCityLayout(downtownLocations, houseLocations, cityName = 'Claude Town') {
  const cityId = typeof cityName === 'string' && cityName.trim() ? cityName : 'Claude Town';
  const normalizedCity = cityId.trim().toLowerCase();
  if (normalizedCity !== 'claude town' && normalizedCity !== 'claude-town') {
    return computeProceduralCityLayout(downtownLocations, houseLocations, cityId);
  }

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

  // Precompute geometry for every colony (main street + 1 or 2 cross lanes, turning circles)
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
      path: pointsToSvgPath(mainPoints),
      turningCircles: [{ x: mainEnd.x, y: mainEnd.y, r: TURNING_CIRCLE_R }],
      labelAnchor: {
        x: mainPoints[Math.floor(mainSteps * 0.5)].x,
        y: mainPoints[Math.floor(mainSteps * 0.5)].y,
        angle: normalizeReadableAngle(col.angle),
      },
    });

    // Cross lanes attach directly to the main street point at u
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
        path: pointsToSvgPath(pts),
        turningCircles: [
          { x: pStart.x, y: pStart.y, r: TURNING_CIRCLE_R - 2 },
          { x: pEnd.x, y: pEnd.y, r: TURNING_CIRCLE_R - 2 },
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

  // Compute every plot's world coordinates & default shape/rotation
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

  // Track occupied slots deterministically using prefix-stable slotOrder
  const occupiedKeys = new Set();
  const assignedPerColony = blueprints.map(() => []);
  const placedHouses = housesInput.map((house, index) => {
    const slot = slotOrder[index];
    if (!slot) {
      throw new Error(`No available colony plot for house index ${index}`);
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

  // Collect ALL unoccupied plots (dim, unlabelled, non-clickable houses)
  const emptyPlots = [];
  for (const colPlots of plotWorldByColony) {
    for (const p of colPlots) {
      if (!occupiedKeys.has(p.plotKey)) {
        emptyPlots.push(p);
      }
    }
  }

  // Reveal street names ONLY for colonies with > 5 occupied houses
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
    emptyPlots,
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
