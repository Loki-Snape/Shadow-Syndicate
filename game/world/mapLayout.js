const { generateColoniesAndSlotOrder } = require('./colonies');

const MAP_WIDTH = 1600;
const CENTRAL_ROAD_X = 800;
const ROAD_STROKE = 22;
const HOUSING_COLLECTOR_Y = 836;
const HOUSING_START_Y = 884;
const COLONY_WIDTH = 708;
const COLONY_HEIGHT = 556;
const COLONY_ROW_GAP = 48;
const COLONY_ROW_PITCH = COLONY_HEIGHT + COLONY_ROW_GAP;
const COLONY_WEST_X = 46;
const COLONY_EAST_X = 846;
const HOUSING_STREET_STROKE = 14;
const SOUTH_OUTPOST_GAP_Y = 128;
const BOTTOM_PADDING = 96;

// Base band centers relative to colony origin (top-left)
const BAND_BASE_X = [
  [112, 272, 434, 594],
  [116, 276, 438, 594],
  [112, 272, 434, 594],
];
const BAND_BASE_Y = [112, 274, 436];
const STREET_BASE_Y = [200, 362, 524];

const RIVER_BOUNDS = {
  minY: 530,
  maxY: 660,
};

function buildColonyPerimeterPath(originX, originY, cornerJitter) {
  const [j0, j1, j2, j3] = cornerJitter;
  const x0 = originX;
  const y0 = originY;
  const x1 = originX + COLONY_WIDTH;
  const y1 = originY + COLONY_HEIGHT;

  return [
    `M ${x0 + 26} ${y0 + j0 * 0.4}`,
    `Q ${originX + COLONY_WIDTH * 0.5} ${y0 + j1 * 0.7} ${x1 - 26} ${y0 + j2 * 0.4}`,
    `Q ${x1} ${y0 + 18} ${x1 - 4} ${y0 + 46}`,
    `Q ${x1 + j3 * 0.5} ${originY + COLONY_HEIGHT * 0.5} ${x1 - 4} ${y1 - 36}`,
    `Q ${x1} ${y1} ${x1 - 30} ${y1 - j0 * 0.4}`,
    `Q ${originX + COLONY_WIDTH * 0.5} ${y1 + j2 * 0.5} ${x0 + 30} ${y1 - j1 * 0.4}`,
    `Q ${x0} ${y1} ${x0 + 4} ${y1 - 38}`,
    `Q ${x0 - j2 * 0.5} ${originY + COLONY_HEIGHT * 0.5} ${x0 + 4} ${y0 + 46}`,
    `Q ${x0} ${y0 + 16} ${x0 + 26} ${y0 + j0 * 0.4}`,
    'Z',
  ].join(' ');
}

function buildCurvedStreetPath(originX, streetY, wave, isWest) {
  const xStart = isWest ? originX + 16 : CENTRAL_ROAD_X;
  const xEnd = isWest ? CENTRAL_ROAD_X : originX + COLONY_WIDTH - 16;
  const span = xEnd - xStart;
  const cp1x = Math.round(xStart + span * 0.25);
  const cp2x = Math.round(xStart + span * 0.5);
  const cp3x = Math.round(xStart + span * 0.75);
  return `M ${xStart} ${streetY} Q ${cp1x} ${streetY + wave} ${cp2x} ${streetY} Q ${cp3x} ${streetY - wave} ${xEnd} ${streetY}`;
}

function buildPlotPath(x, y, plotSkew) {
  const hw = 54;
  const ht = 36;
  const hb = 48;
  const [s0, s1, s2, s3] = plotSkew;
  return [
    `M ${Math.round(x - hw + s0)} ${Math.round(y - ht + s1 * 0.4)}`,
    `L ${Math.round(x + hw + s2)} ${Math.round(y - ht + s3 * 0.4)}`,
    `L ${Math.round(x + hw + s1)} ${Math.round(y + hb + s0 * 0.4)}`,
    `L ${Math.round(x - hw + s3)} ${Math.round(y + hb + s2 * 0.4)}`,
    'Z',
  ].join(' ');
}

function streetIndexForBand(band, streetCount) {
  if (streetCount <= 1) return 0;
  if (streetCount === 2) return band === 0 ? 0 : 1;
  return Math.min(2, band);
}

function computeCityLayout(downtownLocations, houseLocations, cityName = 'Claude Town') {
  const downtownInput = Array.isArray(downtownLocations) ? downtownLocations : [];
  const housesInput = Array.isArray(houseLocations) ? houseLocations : [];

  const { colonies: blueprints, slotOrder } = generateColoniesAndSlotOrder(
    housesInput.length,
    cityName
  );

  // Assign houses deterministically to shuffled colony plots
  const assignedPerColony = blueprints.map(() => []);
  const placedHouses = housesInput.map((house, index) => {
    const slot = slotOrder[index];
    const col = blueprints[slot.colonyIndex];
    const plot = col.plots[slot.plotIndex];
    const isWest = col.index % 2 === 0;
    const colRow = Math.floor(col.index / 2);
    const originX = isWest ? COLONY_WEST_X : COLONY_EAST_X;
    const originY = HOUSING_START_Y + colRow * COLONY_ROW_PITCH;

    const x = Number((originX + BAND_BASE_X[plot.band][plot.bandCol] + plot.dx).toFixed(1));
    const y = Number((originY + BAND_BASE_Y[plot.band] + plot.dy).toFixed(1));

    const entry = {
      ...house,
      x,
      y,
      colonyIndex: col.index,
      colony: col.name,
      band: plot.band,
      rotation: plot.rotation,
      scale: plot.scale,
      shape: plot.shape,
      plotPath: buildPlotPath(x, y, plot.plotSkew),
      street: null,
    };
    assignedPerColony[col.index].push(entry);
    return entry;
  });

  // Finalize colony objects; reveal 1..3 street names ONLY when a colony has > 5 houses
  const colonies = blueprints.map((col, idx) => {
    const isWest = idx % 2 === 0;
    const colRow = Math.floor(idx / 2);
    const originX = isWest ? COLONY_WEST_X : COLONY_EAST_X;
    const originY = HOUSING_START_Y + colRow * COLONY_ROW_PITCH;
    const members = assignedPerColony[idx];
    const hasStreets = members.length > 5;
    const streetCount = hasStreets ? col.streetCandidates.length : 0;

    const streets = [];
    for (let s = 0; s < 3; s += 1) {
      const streetY = originY + STREET_BASE_Y[s];
      const name = hasStreets && s < streetCount ? col.streetCandidates[s] : null;
      const labelCenterX = isWest ? originX + COLONY_WIDTH * 0.5 : originX + COLONY_WIDTH * 0.5;
      streets.push({
        index: s,
        y: streetY,
        wave: col.streetWaves[s],
        path: buildCurvedStreetPath(originX, streetY, col.streetWaves[s], isWest),
        name,
        labelX: Math.round(labelCenterX),
        labelY: streetY,
      });
    }

    if (hasStreets) {
      for (const h of members) {
        const sIdx = streetIndexForBand(h.band, streetCount);
        h.street = col.streetCandidates[sIdx];
      }
    }

    return {
      index: col.index,
      name: col.name,
      capacity: col.capacity,
      houseCount: members.length,
      isWest,
      row: colRow,
      originX,
      originY,
      width: COLONY_WIDTH,
      height: COLONY_HEIGHT,
      perimeterPath: buildColonyPerimeterPath(originX, originY, col.cornerJitter),
      labelX: Math.round(originX + COLONY_WIDTH * 0.5),
      labelY: originY + 28,
      streets,
      namedStreets: hasStreets ? col.streetCandidates.slice() : [],
    };
  });

  const colonyRowCount = Math.max(1, Math.ceil(colonies.length / 2));
  const lastColonyBottom =
    HOUSING_START_Y + (colonyRowCount - 1) * COLONY_ROW_PITCH + COLONY_HEIGHT;
  const southOutpostY = lastColonyBottom + SOUTH_OUTPOST_GAP_Y;
  const viewBox = {
    width: MAP_WIDTH,
    height: southOutpostY + BOTTOM_PADDING,
  };

  const downtown = downtownInput.map((loc) => {
    if (loc && loc.id === 'outpost-south') {
      return {
        ...loc,
        x: CENTRAL_ROAD_X,
        y: southOutpostY,
      };
    }
    return { ...loc };
  });

  return {
    viewBox,
    downtown,
    houses: placedHouses,
    colonies,
    housingArea: {
      collectorY: HOUSING_COLLECTOR_Y,
      startY: HOUSING_START_Y,
      colonyRowCount,
      colonyRowPitch: COLONY_ROW_PITCH,
      streetStroke: HOUSING_STREET_STROKE,
      centralRoadX: CENTRAL_ROAD_X,
      roadStroke: ROAD_STROKE,
      collectorX1: COLONY_WEST_X + 60,
      collectorX2: COLONY_EAST_X + COLONY_WIDTH - 60,
    },
    southOutpost: {
      x: CENTRAL_ROAD_X,
      y: southOutpostY,
    },
    riverBounds: { ...RIVER_BOUNDS },
  };
}

module.exports = {
  MAP_WIDTH,
  CENTRAL_ROAD_X,
  ROAD_STROKE,
  HOUSING_COLLECTOR_Y,
  HOUSING_START_Y,
  COLONY_WIDTH,
  COLONY_HEIGHT,
  COLONY_ROW_GAP,
  COLONY_ROW_PITCH,
  COLONY_WEST_X,
  COLONY_EAST_X,
  HOUSING_STREET_STROKE,
  SOUTH_OUTPOST_GAP_Y,
  BOTTOM_PADDING,
  BAND_BASE_X,
  BAND_BASE_Y,
  STREET_BASE_Y,
  RIVER_BOUNDS,
  computeCityLayout,
};
