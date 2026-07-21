const express = require('express');
const router = express.Router();
const leaderboardController = require('../controllers/leaderboardController');
const requireAuth = require('../middleware/requireAuth');

router.get('/leaderboard', requireAuth, leaderboardController.getLeaderboard);

module.exports = router;
