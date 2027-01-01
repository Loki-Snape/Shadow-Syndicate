const db = require('../config/db');
const { CITY, LOCATIONS, getLocation, sceneFor } = require('../game/world/claudetown');
const {
  MAX_PLAYER_HOUSES,
  buildResidentialLocations,
  getResidentialLocation,
  houseMapLabel,
} = require('../game/world/residential');
const { computeCityLayout } = require('../game/world/mapLayout');
const { buildRoadGraph } = require('../game/world/roadGraph');
const { buildRailway } = require('../game/world/railway');

const PREVIEW_ID_RE = /^[a-z0-9-]{1,30}$/;

exports.getCityPage = async (req, res) => {
  let playerRows = [];
  const currentUserId = Number(req.session.userId);

  try {
    const result = await db.query(
      'SELECT id, username FROM users ORDER BY id ASC LIMIT $1',
      [MAX_PLAYER_HOUSES]
    );
    playerRows = Array.isArray(result.rows) ? result.rows : [];

    const hasCurrentUser = playerRows.some((row) => Number(row.id) === currentUserId);
    if (!hasCurrentUser && Number.isInteger(currentUserId) && currentUserId > 0) {
      const selfResult = await db.query(
        'SELECT id, username FROM users WHERE id = $1',
        [currentUserId]
      );
      if (selfResult.rows && selfResult.rows[0]) {
        playerRows = [...playerRows, selfResult.rows[0]];
      }
    }
  } catch (err) {
    console.error('[City] Failed to load player houses:', err.message);
    playerRows = [];
  }

  const rawPreview = req.query && req.query.preview;
  const isLocalhost = req.hostname === 'localhost';
  const isValidPreview =
    isLocalhost &&
    typeof rawPreview === 'string' &&
    PREVIEW_ID_RE.test(rawPreview);
  const layoutSeed = isValidPreview ? rawPreview : CITY.name;
  const cityMeta = isValidPreview ? { ...CITY, name: rawPreview } : CITY;

  const residential = buildResidentialLocations(playerRows, req.session.userId);
  const cityLayout = computeCityLayout(LOCATIONS, residential, layoutSeed);
  const roadGraph = buildRoadGraph(cityLayout);
  const railway = buildRailway(cityLayout, layoutSeed, { roadGraph });

  return res.render('city-map', {
    city: cityMeta,
    cityLayout,
    roadGraph,
    railway,
    houseMapLabel,
  });
};

exports.getLocationPage = (req, res) => {
  const id = req.params.id;
  const location = getLocation(id) || getResidentialLocation(id);

  if (!location) {
    return res.status(404).send('Location not found');
  }

  if (location.id === 'omnidata') {
    return res.redirect('/heist');
  }

  return res.render('location', {
    city: CITY,
    location,
    scene: sceneFor(location.id),
  });
};
