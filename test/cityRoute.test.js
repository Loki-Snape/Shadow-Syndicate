const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const express = require('express');
const expressLayouts = require('express-ejs-layouts');

function createAppWithStubbedDb(currentUserId, dbQueryStub) {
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
      query: dbQueryStub,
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
    req.session = { userId: currentUserId, username: 'Tester' };
    res.locals.csrfToken = 'test-csrf-token';
    next();
  });
  app.use('/', cityRoutes);

  let lastError = null;
  app.use((err, req, res, next) => {
    lastError = err;
    res.status(500).send(err.code || err.message);
  });

  return {
    app,
    getLastError: () => lastError,
    restore: () => {
      if (savedDb) require.cache[dbPath] = savedDb;
      else delete require.cache[dbPath];
      if (savedController) require.cache[controllerPath] = savedController;
      else delete require.cache[controllerPath];
      if (savedRoutes) require.cache[routesPath] = savedRoutes;
      else delete require.cache[routesPath];
    },
  };
}

test('GET /city renders with express-ejs-layouts and stubbed db query', async () => {
  const { app, getLastError, restore } = createAppWithStubbedDb(1, async (sql, params) => {
    assert.match(sql, /SELECT id, username FROM users ORDER BY id ASC LIMIT \$1/);
    assert.deepEqual(params, [75]);
    return {
      rows: [
        { id: 1, username: 'Tester' },
        { id: 42, username: 'StubRunner' },
      ],
    };
  });

  const server = await new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });

  try {
    const { port } = server.address();
    const res = await fetch(`http://127.0.0.1:${port}/city`);
    const body = await res.text();

    const lastError = getLastError();
    assert.equal(lastError, null, lastError ? `${lastError.code}: ${lastError.message}` : '');
    assert.equal(res.status, 200);
    assert.ok(body.includes('id="city-map-svg"'), 'response should contain the city map SVG');
    assert.ok(body.includes('id="city-colony-streets"'), 'response should contain colony streets');
    assert.ok(body.includes('id="city-parks"'), 'response should contain parks');
    assert.ok(body.includes('id="city-filler-buildings"'), 'response should contain filler buildings');
    assert.ok(body.includes('id="city-trees"'), 'response should contain trees');
    assert.ok(body.includes('id="empty-house-plots"'), 'response should contain empty plots');
    assert.ok(body.includes('id="city-dynamic-labels"'), 'response should contain dynamic label layer');
    assert.ok(body.includes('id="city-legend"'), 'response should contain collapsible legend');
    assert.equal(
      /<details[^>]*id="city-legend"[^>]*\bopen\b/.test(body),
      false,
      'legend must be collapsed by default'
    );
    const emptyBlock = body.match(/<g id="empty-house-plots"[\s\S]*?<\/g>\s*<!-- Downtown/);
    assert.ok(emptyBlock, 'empty plots group should be present');
    assert.equal(emptyBlock[0].includes('role="button"'), false, 'empty plots must not be clickable');
    assert.equal(emptyBlock[0].includes('tabindex='), false, 'empty plots must not be focusable');
    assert.equal(emptyBlock[0].includes('<text'), false, 'empty plots must be unlabelled');
    assert.ok(body.includes('id="city-zoom-in"'), 'response should contain zoom in control');
    assert.ok(body.includes('id="city-zoom-out"'), 'response should contain zoom out control');
    assert.ok(body.includes('id="city-zoom-reset"'), 'response should contain zoom reset control');
    assert.ok(body.includes('Your House'), 'response should contain the signed-in user house');
    assert.ok(body.includes('StubRunner'), 'response should contain the stubbed player name');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    restore();
  }
});

test('GET /city includes signed-in user beyond first 75 players without dropping anyone', async () => {
  const first75 = [];
  for (let i = 1; i <= 75; i += 1) {
    first75.push({ id: i, username: `Player${i}` });
  }

  let callCount = 0;
  const { app, getLastError, restore } = createAppWithStubbedDb(120, async (sql, params) => {
    callCount += 1;
    if (callCount === 1) {
      assert.deepEqual(params, [75]);
      return { rows: first75 };
    }
    assert.match(sql, /WHERE id = \$1/);
    assert.deepEqual(params, [120]);
    return { rows: [{ id: 120, username: 'LateJoiner' }] };
  });

  const server = await new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });

  try {
    const { port } = server.address();
    const res = await fetch(`http://127.0.0.1:${port}/city`);
    const body = await res.text();

    const lastError = getLastError();
    assert.equal(lastError, null, lastError ? `${lastError.code}: ${lastError.message}` : '');
    assert.equal(res.status, 200);
    assert.equal(callCount, 2);
    assert.ok(body.includes('Player1'), 'first player should remain on map');
    assert.ok(body.includes('Player75'), '75th player should remain on map');
    assert.ok(body.includes('Your House'), 'signed-in user beyond 75 should see Your House');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    restore();
  }
});
