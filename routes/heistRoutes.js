const express = require('express');
const router = express.Router();
const heistController = require('../controllers/heistController');
const requireAuth = require('../middleware/requireAuth');

router.get('/heist', requireAuth, heistController.getHeistPage);
router.get('/heist/state', requireAuth, heistController.getState);
router.post('/heist/start', requireAuth, heistController.postStart);
router.post('/heist/move', requireAuth, heistController.postMove);
router.post('/heist/extract', requireAuth, heistController.postExtract);
router.post('/heist/challenge/guess', requireAuth, heistController.postChallengeGuess);
router.post('/heist/challenge/action', requireAuth, heistController.postChallengeAction);
router.post('/heist/challenge/abandon', requireAuth, heistController.postChallengeAbandon);

module.exports = router;
