const MAP_WIDTH = 1600;
const HOUSES_PER_ROW = 10;
const HOUSING_COL_CENTERS = [108, 250, 392, 534, 676, 924, 1066, 1208, 1350, 1492];
const HOUSING_COLLECTOR_Y = 840;
const HOUSING_START_Y = 930;
const HOUSING_ROW_HEIGHT = 152;
const HOUSING_STREET_OFFSET_Y = 76;
const HOUSING_STREET_STROKE = 14;
const HOUSING_STREET_X1 = 108;
const HOUSING_STREET_X2 = 1492;
const CENTRAL_ROAD_X = 800;
const ROAD_STROKE = 22;
const SOUTH_OUTPOST_GAP_Y = 184;
const BOTTOM_PADDING = 96;

const RIVER_BOUNDS = {
  minY: 530,
  maxY: 660,
};

function computeCityLayout(downtownLocations, houseLocations) {
  const downtownInput = Array.isArray(downtownLocations) ? downtownLocations : [];
  const housesInput = Array.isArray(houseLocations) ? houseLocations : [];

  const rowCount = Math.max(1, Math.ceil(housesInput.length / HOUSES_PER_ROW));
  const lastRowY = HOUSING_START_Y + (rowCount - 1) * HOUSING_ROW_HEIGHT;
  const southOutpostY = lastRowY + SOUTH_OUTPOST_GAP_Y;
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

  const houses = housesInput.map((house, index) => {
    const col = index % HOUSES_PER_ROW;
    const row = Math.floor(index / HOUSES_PER_ROW);
    return {
      ...house,
      x: HOUSING_COL_CENTERS[col],
      y: HOUSING_START_Y + row * HOUSING_ROW_HEIGHT,
      col,
      row,
    };
  });

  const streets = [];
  for (let row = 0; row < rowCount; row += 1) {
    streets.push({
      y: HOUSING_START_Y + row * HOUSING_ROW_HEIGHT + HOUSING_STREET_OFFSET_Y,
      x1: HOUSING_STREET_X1,
      x2: HOUSING_STREET_X2,
    });
  }

  return {
    viewBox,
    downtown,
    houses,
    streets,
    housingArea: {
      collectorY: HOUSING_COLLECTOR_Y,
      startY: HOUSING_START_Y,
      rowHeight: HOUSING_ROW_HEIGHT,
      rowCount,
      streetOffsetY: HOUSING_STREET_OFFSET_Y,
      streetStroke: HOUSING_STREET_STROKE,
      streetX1: HOUSING_STREET_X1,
      streetX2: HOUSING_STREET_X2,
      centralRoadX: CENTRAL_ROAD_X,
      roadStroke: ROAD_STROKE,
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
  HOUSES_PER_ROW,
  HOUSING_COL_CENTERS,
  HOUSING_COLLECTOR_Y,
  HOUSING_START_Y,
  HOUSING_ROW_HEIGHT,
  HOUSING_STREET_OFFSET_Y,
  HOUSING_STREET_STROKE,
  HOUSING_STREET_X1,
  HOUSING_STREET_X2,
  CENTRAL_ROAD_X,
  ROAD_STROKE,
  SOUTH_OUTPOST_GAP_Y,
  BOTTOM_PADDING,
  RIVER_BOUNDS,
  computeCityLayout,
};
