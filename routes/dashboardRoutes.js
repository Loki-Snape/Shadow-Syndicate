const express = require('express');
const router = express.Router();
const dashboardController = require('../controllers/dashboardController');
const requireAuth = require('../middleware/requireAuth');

router.get('/dashboard', requireAuth, dashboardController.getDashboard);
router.post('/dashboard/recruit', requireAuth, dashboardController.postRecruit);

module.exports = router;
