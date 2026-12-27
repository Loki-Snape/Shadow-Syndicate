const express = require('express');
const rateLimit = require('express-rate-limit');
const router = express.Router();
const authController = require('../controllers/authController');
const hints = require('../config/hints');

function createAuthLimiter(view) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      return res.status(429).render(view, {
        layout: 'auth-layout',
        hints,
        error: 'Too many attempts. Try again in 15 minutes.',
      });
    },
  });
}

const registerLimiter = createAuthLimiter('register');
const loginLimiter = createAuthLimiter('login');

router.get('/register', authController.getRegister);
router.post('/register', registerLimiter, authController.postRegister);

router.get('/login', authController.getLogin);
router.post('/login', loginLimiter, authController.postLogin);

router.post('/logout', authController.logout);

module.exports = router;
