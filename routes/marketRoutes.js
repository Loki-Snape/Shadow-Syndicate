const express = require('express');
const router = express.Router();
const marketController = require('../controllers/marketController');
const requireAuth = require('../middleware/requireAuth');

router.get('/market', requireAuth, marketController.getMarket);
router.post('/market/buy', requireAuth, marketController.postBuy);

module.exports = router;
