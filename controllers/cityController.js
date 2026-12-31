const db = require('../config/db');
const { CITY, LOCATIONS, getLocation, sceneFor } = require('../game/world/claudetown');
const {
  MAX_PLAYER_HOUSES,
  HOUSES_PER_ROW,
  buildResidentialLocations,
  getResidentialLocation,
  truncateMapLabel,
} = require('../game/world/residential');

exports.getCityPage = async (req, res) => {
  let playerRows = [];
  try {
    const result = await db.query(
      'SELECT id, username FROM users WHERE id <> $1 ORDER BY id ASC LIMIT $2',
      [req.session.userId, MAX_PLAYER_HOUSES]
    );
    playerRows = result.rows;
  } catch (err) {
    console.error('[City] Failed to load player houses:', err.message);
    playerRows = [];
  }

  const residential = buildResidentialLocations(playerRows, req.session.userId);

  return res.render('city-map', {
    city: CITY,
    locations: LOCATIONS,
    residential,
    housesPerRow: HOUSES_PER_ROW,
    truncateMapLabel,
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
