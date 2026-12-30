require('./config/env');
const express = require('express');
const session = require('express-session');
const PgSession = require('connect-pg-simple')(session);
const path = require('path');
const expressLayouts = require('express-ejs-layouts');

const db = require('./config/db');
const { getRank } = require('./config/ranks');
const csrfProtection = require('./middleware/csrf');
const authRoutes = require('./routes/authRoutes');
const dashboardRoutes = require('./routes/dashboardRoutes');
const cityRoutes = require('./routes/cityRoutes');
const heistRoutes = require('./routes/heistRoutes');
const marketRoutes = require('./routes/marketRoutes');
const leaderboardRoutes = require('./routes/leaderboardRoutes');

const app = express();
const PORT = process.env.PORT || 3000;

// View engine setup
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(expressLayouts);
app.set('layout', 'layout');
app.locals.getRank = getRank;

// Middleware
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.set('trust proxy', 1);

// Request timing for heist endpoints
app.use((req, res, next) => {
  if (req.path.startsWith('/heist')) {
    const reqPath = req.path;
    const start = Date.now();
    res.on('finish', () => {
      console.log(`[Request] ${req.method} ${reqPath} total ${Date.now() - start}ms`);
    });
  }
  next();
});

// Express Session Configuration
app.use(
  session({
    store: new PgSession({
      pool: db.pool,
      tableName: 'session',
      disableTouch: true,
    }),
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      maxAge: 24 * 60 * 60 * 1000, // 24 hours
      secure: process.env.NODE_ENV === 'production',
      httpOnly: true,
      sameSite: 'lax',
    },
  })
);

// CSRF Protection
app.use(csrfProtection);

// Mount Routes
app.use('/', authRoutes);
app.use('/', dashboardRoutes);
app.use('/', cityRoutes);
app.use('/', heistRoutes);
app.use('/', marketRoutes);
app.use('/', leaderboardRoutes);

// Redirect retired raids route to heist
app.get('/raids', (req, res) => {
  return res.redirect('/heist');
});

// Root route
app.get('/', (req, res) => {
  if (req.session && req.session.userId) {
    return res.redirect('/dashboard');
  }
  res.redirect('/login');
});

app.listen(PORT, () => {
  console.log(`[Shadow Syndicate] Server listening on port ${PORT}`);
});
