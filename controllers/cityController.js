const { CITY, LOCATIONS, getLocation, sceneFor } = require('../game/world/claudetown');

exports.getCityPage = (req, res) => {
  return res.render('city-map', {
    city: CITY,
    locations: LOCATIONS,
  });
};

exports.getLocationPage = (req, res) => {
  const id = req.params.id;
  const location = getLocation(id);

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
