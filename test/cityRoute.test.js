const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const express = require('express');
const expressLayouts = require('express-ejs-layouts');

test('GET /city renders with express-ejs-layouts and stubbed db query', async () => {
  const dbPath = require.resolve('../config/db');
  const controllerPath = require.resolve('../controllers/cityController');
  const routesPath = require.resolve('../routes/cityRoutes');
  const savedDb = require.cache[dbPath];
  const savedController = require.cache[controllerPath];
  const savedRoutes = require.cache[routesPath];

  require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: {
      query: async (sql, params) => {
        assert.match(sql, /SELECT id, username FROM users/);
        assert.deepEqual(params, [1, 74]);
        return {
          rows: [{ id: 42, username: 'StubRunner' }],
        };
      },
      pool: { on: () => {} },
    },
  };
  delete require.cache[controllerPath];
  delete require.cache[routesPath];

  const cityRoutes = require('../routes/cityRoutes');
  const app = express();
  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, '..', 'views'));
  app.use(expressLayouts);
  app.set('layout', 'layout');

  app.use((req, res, next) => {
    req.session = { userId: 1, username: 'Tester' };
    res.locals.csrfToken = 'test-csrf-token';
    next();
  });
  app.use('/', cityRoutes);

  let lastError = null;
  app.use((err, req, res, next) => {
    lastError = err;
    res.status(500).send(err.code || err.message);
  });

  const server = await new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });

  try {
    const { port } = server.address();
    const res = await fetch(`http://127.0.0.1:${port}/city`);
    const body = await res.text();

    assert.equal(lastError, null, lastError ? `${lastError.code}: ${lastError.message}` : '');
    assert.equal(res.status, 200);
    assert.ok(body.includes('id="city-map-svg"'), 'response should contain the city map SVG');
    assert.ok(body.includes('StubRunner'), 'response should contain the stubbed player name');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (savedDb) require.cache[dbPath] = savedDb;
    else delete require.cache[dbPath];
    if (savedController) require.cache[controllerPath] = savedController;
    else delete require.cache[controllerPath];
    if (savedRoutes) require.cache[routesPath] = savedRoutes;
    else delete require.cache[routesPath];
  }
});
