const express = require('express');
const router = express.Router();
const raidController = require('../controllers/raidController');
const requireAuth = require('../middleware/requireAuth');

router.get('/raids', requireAuth, raidController.getRaids);
router.post('/raids/launch', requireAuth, raidController.postLaunchRaid);

module.exports = router;
