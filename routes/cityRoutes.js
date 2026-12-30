const express = require('express');
const router = express.Router();
const cityController = require('../controllers/cityController');
const requireAuth = require('../middleware/requireAuth');

router.get('/city', requireAuth, cityController.getCityPage);
router.get('/city/:id', requireAuth, cityController.getLocationPage);

module.exports = router;
