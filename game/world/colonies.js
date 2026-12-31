const COLONY_NAMES = [
  'Cinder Hollow',
  'Marrow Ward',
  'Glassgate',
  'Copper Basin',
  'Silt Commons',
  'Ashford Row',
  'Vesper Croft',
  'Ironwell',
  'Brine Quarter',
  'Loomside',
  'Thornwick',
  'Rustmoor',
  'Belltower Rise',
  'Fogmarket',
  'Kestrel Yard',
  'Sable Terrace',
  'Coalbrook',
  'Tallow Fields',
  'Quarry Edge',
  'Driftwood Point',
  'Ochre Heights',
  'Lantern Bend',
  'Gantry Park',
  'Stillwater Fold',
];

const STREET_NAMES = [
  'Solder Lane',
  'Wickham Way',
  'Barge Road',
  'Cinder Street',
  'Tarn Avenue',
  'Relay Drive',
  'Flint Alley',
  'Kestrel Close',
  'Sluice Road',
  'Hearth Lane',
  'Bramwell Street',
  'Gable Row',
  'Cable Walk',
  'Anvil Court',
  'Dusk Crescent',
  'Rivet Street',
  'Alder Way',
  'Briar Loop',
  'Foundry Road',
  'Pebble Lane',
  'Wren Street',
  'Loom Avenue',
  'Rookery Lane',
  'Shale Drive',
  'Harbor Steps',
  'Tinsmith Row',
  'Quarry Road',
  'Oakhurst Lane',
  'Mica Street',
  'Spindle Way',
  'Fenwick Close',
  'Basin Road',
  'Timber Lane',
  'Copperfield Way',
  'Vesper Street',
  'Creekside Road',
  'Linden Court',
  'Barrow Lane',
  'Marrow Street',
  'Beacon Way',
  'Nettle Close',
  'Furnace Road',
  'Cairn Street',
  'Reed Walk',
  'Moorland Way',
  'Pillar Lane',
  'Shingle Road',
  'Latch Street',
];

const HOUSE_SHAPES = ['gable', 'hip', 'duplex', 'modern', 'lshape'];

function hashSeed(input) {
  const str = String(input || 'Claude Town');
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1;
}

// Mulberry32 deterministic PRNG — never uses Math.random
function createRng(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

function randRange(rng, min, max) {
  return min + rng() * (max - min);
}

function shuffle(items, rng) {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

/**
 * Generates deterministic colony block blueprints (main street + 1 or 2 cross lanes),
 * all plots facing their lane, and a prefix-stable round-robin slotOrder that spreads
 * early houses across all sides of the city.
 */
function generateColoniesAndSlotOrder(colonySpecs, cityName = 'Claude Town') {
  const seed = String(cityName || 'Claude Town');
  const rootRng = createRng(hashSeed(`${seed}:city-pools`));
  const namePool = shuffle(COLONY_NAMES, rootRng);
  const streetPool = shuffle(STREET_NAMES, rootRng);
  let streetCursor = 0;

  const colonies = colonySpecs.map((spec, colonyIndex) => {
    const rng = createRng(hashSeed(`${seed}:colony:${colonyIndex}`));
    const name = namePool[colonyIndex % namePool.length];
    const streetCount = 1 + spec.crossLanes.length;
    const streetNames = streetPool.slice(streetCursor, streetCursor + streetCount);
    streetCursor += streetCount;

    const bend = Number(
      ((rng() < 0.5 ? -1 : 1) * randRange(rng, 10, 20)).toFixed(1)
    );

    const plots = [];
    const addPlot = (localU, localV, baseFacingDeg, laneIndex) => {
      const jitterAlong = randRange(rng, -5, 5);
      const distJitter = randRange(rng, -3, 4);
      const rad = (baseFacingDeg * Math.PI) / 180;
      const alongX = -Math.sin(rad);
      const alongY = Math.cos(rad);
      const outX = -Math.cos(rad);
      const outY = -Math.sin(rad);
      const angleJitter = Number(randRange(rng, -4, 4).toFixed(1));
      const scale = Number(randRange(rng, 0.94, 1.08).toFixed(2));
      const shape = HOUSE_SHAPES[randInt(rng, 0, HOUSE_SHAPES.length - 1)];

      plots.push({
        localIdx: plots.length,
        u: Number((localU + alongX * jitterAlong + outX * distJitter).toFixed(1)),
        v: Number((localV + alongY * jitterAlong + outY * distJitter).toFixed(1)),
        localFacingDeg: Number((baseFacingDeg + angleJitter).toFixed(1)),
        laneIndex,
        scale,
        shape,
      });
    };

    // Spine plots (if any) facing the main street
    if (Array.isArray(spec.spinePlotUs)) {
      for (const u of spec.spinePlotUs) {
        addPlot(u, -58, 90, 0);
        addPlot(u, 58, -90, 0);
      }
    }

    // Cross-lane plots facing each cross lane (creating compact town blocks)
    spec.crossLanes.forEach((lane, laneIdx) => {
      const laneNumber = laneIdx + 1;
      for (const v of lane.plotVs) {
        if (lane.sides.includes(-1)) {
          addPlot(lane.u - 58, v, 0, laneNumber);
        }
        if (lane.sides.includes(1)) {
          addPlot(lane.u + 58, v, 180, laneNumber);
        }
      }
    });

    const plotOrder = shuffle(
      plots.map((p) => p.localIdx),
      rng
    );

    return {
      index: colonyIndex,
      id: spec.id,
      side: spec.side,
      name,
      streetNames,
      anchor: spec.anchor,
      angle: spec.angle,
      mainLen: spec.mainLen,
      crossLanes: spec.crossLanes,
      bend,
      capacity: plots.length,
      plots,
      plotOrder,
    };
  });

  // Prefix-stable round-robin across all colonies so early houses spread across all sides
  const maxCap = Math.max(...colonies.map((c) => c.capacity));
  const slotOrder = [];
  for (let round = 0; round < maxCap; round += 1) {
    const roundRng = createRng(hashSeed(`${seed}:round:${round}`));
    const colonyIndices = shuffle(
      colonies.map((c) => c.index),
      roundRng
    );
    for (const cIdx of colonyIndices) {
      const col = colonies[cIdx];
      if (round < col.plotOrder.length) {
        slotOrder.push({
          colonyIndex: cIdx,
          plotIndex: col.plotOrder[round],
        });
      }
    }
  }

  return {
    colonies,
    slotOrder,
  };
}

module.exports = {
  COLONY_NAMES,
  STREET_NAMES,
  HOUSE_SHAPES,
  hashSeed,
  createRng,
  randInt,
  randRange,
  generateColoniesAndSlotOrder,
};
