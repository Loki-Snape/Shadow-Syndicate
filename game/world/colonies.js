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

const COLONY_MIN_CAPACITY = 8;
const COLONY_MAX_CAPACITY = 12;
const INITIAL_OPEN_COLONIES = 2;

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

function buildColonyBlueprint(colonyIndex, seed, namePool, streetPool, streetCursor) {
  const rng = createRng(hashSeed(`${seed}:colony:${colonyIndex}`));
  const capacity = randInt(rng, COLONY_MIN_CAPACITY, COLONY_MAX_CAPACITY);
  const name = namePool[colonyIndex % namePool.length];
  const potentialStreetCount = randInt(rng, 1, 3);
  const streetCandidates = streetPool.slice(streetCursor, streetCursor + potentialStreetCount);
  const nextStreetCursor = streetCursor + potentialStreetCount;

  // Pick which plot slots across the 3 curved bands exist (always spread organically)
  const slotIndices = shuffle([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], rng)
    .slice(0, capacity)
    .sort((a, b) => a - b);

  // Subtle wavy offsets for each colony's 3 internal street curves
  const streetWaves = [
    randRange(rng, -7, 7),
    randRange(rng, -7, 7),
    randRange(rng, -6, 6),
  ];

  // Subtle organic corner shifts for the colony block silhouette
  const cornerJitter = [
    randRange(rng, -8, 8),
    randRange(rng, -8, 8),
    randRange(rng, -8, 8),
    randRange(rng, -8, 8),
  ];

  const plots = slotIndices.map((slotIdx, localIdx) => {
    const band = Math.floor(slotIdx / 4);
    const bandCol = slotIdx % 4;
    const dx = randRange(rng, -10, 10);
    const dy = randRange(rng, -9, 9);
    const rotation = Number(randRange(rng, -9, 9).toFixed(1));
    const scale = Number(randRange(rng, 0.9, 1.07).toFixed(2));
    const shape = HOUSE_SHAPES[randInt(rng, 0, HOUSE_SHAPES.length - 1)];
    const plotSkew = [
      randRange(rng, -5, 5),
      randRange(rng, -5, 5),
      randRange(rng, -5, 5),
      randRange(rng, -5, 5),
    ];

    return {
      localIdx,
      slotIdx,
      band,
      bandCol,
      dx: Number(dx.toFixed(1)),
      dy: Number(dy.toFixed(1)),
      rotation,
      scale,
      shape,
      plotSkew: plotSkew.map((v) => Number(v.toFixed(1))),
    };
  });

  return {
    index: colonyIndex,
    name,
    capacity,
    potentialStreetCount,
    streetCandidates,
    nextStreetCursor,
    streetWaves: streetWaves.map((v) => Number(v.toFixed(1))),
    cornerJitter: cornerJitter.map((v) => Number(v.toFixed(1))),
    plots,
  };
}

function generateColoniesAndSlotOrder(houseCount, cityName = 'Claude Town') {
  const seed = String(cityName || 'Claude Town');
  const rootRng = createRng(hashSeed(`${seed}:pools`));
  const namePool = shuffle(COLONY_NAMES, rootRng);
  const streetPool = shuffle(STREET_NAMES, rootRng);

  const colonies = [];
  const slotOrder = [];
  let streetCursor = 0;

  const ensureColony = () => {
    const col = buildColonyBlueprint(
      colonies.length,
      seed,
      namePool,
      streetPool,
      streetCursor
    );
    streetCursor = col.nextStreetCursor;
    colonies.push(col);
    return col;
  };

  // Wave 0 opens the initial 2 colonies and mixes all their plots together
  const wave0Cols = [];
  for (let i = 0; i < INITIAL_OPEN_COLONIES; i += 1) {
    wave0Cols.push(ensureColony());
  }
  const wave0Slots = [];
  for (const col of wave0Cols) {
    for (const plot of col.plots) {
      wave0Slots.push({ colonyIndex: col.index, plotIndex: plot.localIdx });
    }
  }
  const wave0Rng = createRng(hashSeed(`${seed}:wave:0`));
  for (const slot of shuffle(wave0Slots, wave0Rng)) {
    slotOrder.push(slot);
  }

  // Open a new colony only when all currently open colonies are full
  let waveIndex = 1;
  while (slotOrder.length < houseCount) {
    const col = ensureColony();
    const waveSlots = col.plots.map((plot) => ({
      colonyIndex: col.index,
      plotIndex: plot.localIdx,
    }));
    const waveRng = createRng(hashSeed(`${seed}:wave:${waveIndex}`));
    for (const slot of shuffle(waveSlots, waveRng)) {
      slotOrder.push(slot);
    }
    waveIndex += 1;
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
  COLONY_MIN_CAPACITY,
  COLONY_MAX_CAPACITY,
  INITIAL_OPEN_COLONIES,
  hashSeed,
  createRng,
  generateColoniesAndSlotOrder,
};
