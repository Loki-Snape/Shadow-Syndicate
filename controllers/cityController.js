const { CITY, LOCATIONS } = require('../game/world/claudetown');

exports.getCityPage = (req, res) => {
  return res.render('city-map', {
    city: CITY,
    locations: LOCATIONS,
  });
};
