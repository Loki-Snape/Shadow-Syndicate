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
 * Generates deterministic plot blueprints for the given colony definitions
 * and a prefix-stable slotOrder that spreads early houses across different
 * sides of the city (round-robin across colonies in shuffled per-round order).
 */
function generateColoniesAndSlotOrder(colonySpecs, cityName = 'Claude Town') {
  const seed = String(cityName || 'Claude Town');
  const rootRng = createRng(hashSeed(`${seed}:city-pools`));
  const namePool = shuffle(COLONY_NAMES, rootRng);
  const streetPool = shuffle(STREET_NAMES, rootRng);

  const colonies = colonySpecs.map((spec, colonyIndex) => {
    const rng = createRng(hashSeed(`${seed}:colony:${colonyIndex}`));
    const name = namePool[colonyIndex % namePool.length];
    const streetName = streetPool[colonyIndex % streetPool.length];
    const bend = Number(
      ((rng() < 0.5 ? -1 : 1) * randRange(rng, 18, 34)).toFixed(1)
    );
    const bendCycles = rng() < 0.55 ? 1 : 1.35;

    const perSide = Math.ceil(spec.capacity / 2);
    const plots = [];

    for (let sideIdx = 0; sideIdx < 2; sideIdx += 1) {
      const side = sideIdx === 0 ? -1 : 1;
      const sideCount =
        sideIdx === 0 ? perSide : spec.capacity - perSide;
      const uMin = 132;
      const uMax = spec.length - 82;
      const baseStep = sideCount > 1 ? (uMax - uMin) / (sideCount - 1) : 0;

      for (let i = 0; i < sideCount; i += 1) {
        // Small uneven gaps along the street while guaranteeing non-overlap
        const jitterU = sideCount > 1 && i > 0 && i < sideCount - 1
          ? randRange(rng, -9, 9)
          : 0;
        const u = Number((uMin + i * baseStep + jitterU).toFixed(1));
        const distJitter = randRange(rng, -4, 7);
        const vOffset = side * (66 + distJitter);
        const angleJitter = Number(randRange(rng, -4, 4).toFixed(1));
        const scale = Number(randRange(rng, 0.9, 1.08).toFixed(2));
        const shape = HOUSE_SHAPES[randInt(rng, 0, HOUSE_SHAPES.length - 1)];

        plots.push({
          localIdx: plots.length,
          u,
          side,
          vOffset: Number(vOffset.toFixed(1)),
          angleJitter,
          scale,
          shape,
        });
      }
    }

    const plotOrder = shuffle(
      plots.map((p) => p.localIdx),
      rng
    );

    return {
      index: colonyIndex,
      id: spec.id,
      side: spec.side,
      name,
      streetName,
      anchor: spec.anchor,
      angle: spec.angle,
      length: spec.length,
      capacity: spec.capacity,
      bend,
      bendCycles,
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
