const test = require('node:test');
const assert = require('node:assert/strict');
const { FILL_ORDER, pickHomeCity } = require('../game/world/assignCity');
const { CITY_CAPACITY } = require('../game/world/worldMap');

test('FILL_ORDER matches the exact city fill order', () => {
  assert.deepEqual(FILL_ORDER, [
    'claude-town',
    'gemini-town',
    'anti-gravity-land',
    'darbhanga',
    'omchester',
    'kernel-harbour',
  ]);
});

test('pickHomeCity handles empty world, missing counts, and invalid objects', () => {
  assert.equal(pickHomeCity({}), 'claude-town');
  assert.equal(pickHomeCity(null), 'claude-town');
  assert.equal(pickHomeCity(undefined), 'claude-town');
  assert.equal(pickHomeCity({ 'gemini-town': 50 }), 'claude-town');
});

test('pickHomeCity respects 74 and 75 boundary and string counts from Postgres', () => {
  assert.equal(pickHomeCity({ 'claude-town': CITY_CAPACITY - 1 }), 'claude-town');
  assert.equal(pickHomeCity({ 'claude-town': String(CITY_CAPACITY - 1) }), 'claude-town');
  assert.equal(pickHomeCity({ 'claude-town': CITY_CAPACITY }), 'gemini-town');
  assert.equal(pickHomeCity({ 'claude-town': String(CITY_CAPACITY) }), 'gemini-town');
});

test('pickHomeCity skips full cities in fill order', () => {
  assert.equal(
    pickHomeCity({
      'claude-town': '75',
      'gemini-town': 75,
      'anti-gravity-land': 76,
    }),
    'darbhanga'
  );
  assert.equal(
    pickHomeCity({
      'claude-town': '75',
      'gemini-town': '75',
      'anti-gravity-land': '75',
      darbhanga: '75',
      omchester: '75',
    }),
    'kernel-harbour'
  );
  // First open slot wins even if a later city has fewer users
  assert.equal(
    pickHomeCity({
      'claude-town': 75,
      'gemini-town': 75,
      'anti-gravity-land': 40,
      darbhanga: 0,
    }),
    'anti-gravity-land'
  );
});

test('pickHomeCity picks fewest users when all cities are full, breaking ties by fill order', () => {
  assert.equal(
    pickHomeCity({
      'claude-town': 80,
      'gemini-town': 78,
      'anti-gravity-land': 79,
      darbhanga: '76',
      omchester: 77,
      'kernel-harbour': 82,
    }),
    'darbhanga'
  );
  // Tie between gemini-town and omchester -> gemini-town comes first in FILL_ORDER
  assert.equal(
    pickHomeCity({
      'claude-town': '80',
      'gemini-town': '78',
      'anti-gravity-land': '79',
      darbhanga: '80',
      omchester: '78',
      'kernel-harbour': '79',
    }),
    'gemini-town'
  );
});

function loadAuthControllerWithStub(dbStub) {
  const dbPath = require.resolve('../config/db');
  const controllerPath = require.resolve('../controllers/authController');
  const savedDb = require.cache[dbPath];
  const savedController = require.cache[controllerPath];

  require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: dbStub,
  };
  delete require.cache[controllerPath];

  const authController = require('../controllers/authController');
  return {
    authController,
    restore: () => {
      if (savedDb) require.cache[dbPath] = savedDb;
      else delete require.cache[dbPath];
      if (savedController) require.cache[controllerPath] = savedController;
      else delete require.cache[controllerPath];
    },
  };
}

function makeReqRes(body) {
  let redirectedTo = null;
  let rendered = null;
  const req = {
    body,
    session: {
      regenerate(cb) {
        cb(null);
      },
    },
  };
  const res = {
    redirect(target) {
      redirectedTo = target;
      return this;
    },
    render(view, locals) {
      rendered = { view, locals };
      return this;
    },
  };
  return {
    req,
    res,
    getRedirect: () => redirectedTo,
    getRendered: () => rendered,
  };
}

test('postRegister assigns home_city inside a locked transaction and releases the client', async () => {
  const clientCalls = [];
  let released = 0;

  const stubClient = {
    query: async (sql, params) => {
      clientCalls.push({ sql, params });
      if (sql.includes('COUNT(*)')) {
        return {
          rows: [{ home_city: 'claude-town', count: '75' }],
        };
      }
      if (sql.startsWith('INSERT INTO users')) {
        return {
          rows: [{ id: 10, username: 'NewRunner', home_city: params[4] }],
        };
      }
      return { rows: [] };
    },
    release: () => {
      released += 1;
    },
  };

  const { authController, restore } = loadAuthControllerWithStub({
    query: async () => ({ rows: [] }),
    pool: {
      connect: async () => stubClient,
      on: () => {},
    },
  });

  try {
    const { req, res, getRedirect, getRendered } = makeReqRes({
      username: 'NewRunner',
      email: 'newrunner@example.com',
      password: 'password123',
    });

    await authController.postRegister(req, res);

    assert.equal(getRendered(), null);
    assert.equal(getRedirect(), '/dashboard');
    assert.equal(released, 1);
    assert.equal(clientCalls[0].sql, 'BEGIN');
    assert.match(clientCalls[1].sql, /pg_advisory_xact_lock/);
    assert.match(clientCalls[2].sql, /SELECT home_city, COUNT\(\*\) AS count FROM users GROUP BY home_city/);
    assert.match(clientCalls[3].sql, /INSERT INTO users \(username, email, password_hash, credits, home_city\)/);
    assert.equal(clientCalls[3].params[4], 'gemini-town');
    assert.equal(clientCalls[4].sql, 'COMMIT');
    assert.equal(req.session.userId, 10);
    assert.equal(req.session.username, 'NewRunner');
  } finally {
    restore();
  }
});

test('postRegister rolls back, releases client, and keeps duplicate error on 23505', async () => {
  const clientCalls = [];
  let released = 0;

  const stubClient = {
    query: async (sql) => {
      clientCalls.push(sql);
      if (sql.includes('COUNT(*)')) {
        return { rows: [] };
      }
      if (sql.startsWith('INSERT INTO users')) {
        const dupErr = new Error('duplicate key');
        dupErr.code = '23505';
        throw dupErr;
      }
      return { rows: [] };
    },
    release: () => {
      released += 1;
    },
  };

  const { authController, restore } = loadAuthControllerWithStub({
    query: async () => ({ rows: [] }),
    pool: {
      connect: async () => stubClient,
      on: () => {},
    },
  });

  try {
    const { req, res, getRedirect, getRendered } = makeReqRes({
      username: 'DupRunner',
      email: 'dup@example.com',
      password: 'password123',
    });

    await authController.postRegister(req, res);

    assert.equal(getRedirect(), null);
    assert.equal(getRendered().view, 'register');
    assert.equal(getRendered().locals.error, 'Username or email already registered.');
    assert.equal(released, 1);
    assert.ok(clientCalls.includes('BEGIN'));
    assert.ok(clientCalls.includes('ROLLBACK'));
    assert.equal(clientCalls.includes('COMMIT'), false);
  } finally {
    restore();
  }
});

test('postRegister rolls back and releases client on unexpected insert error', async () => {
  const clientCalls = [];
  let released = 0;
  const origConsoleError = console.error;
  console.error = () => {};

  const stubClient = {
    query: async (sql) => {
      clientCalls.push(sql);
      if (sql.includes('COUNT(*)')) {
        return { rows: [] };
      }
      if (sql.startsWith('INSERT INTO users')) {
        throw new Error('boom');
      }
      return { rows: [] };
    },
    release: () => {
      released += 1;
    },
  };

  const { authController, restore } = loadAuthControllerWithStub({
    query: async () => ({ rows: [] }),
    pool: {
      connect: async () => stubClient,
      on: () => {},
    },
  });

  try {
    const { req, res, getRedirect, getRendered } = makeReqRes({
      username: 'FailRunner',
      email: 'fail@example.com',
      password: 'password123',
    });

    await authController.postRegister(req, res);

    assert.equal(getRedirect(), null);
    assert.equal(getRendered().view, 'register');
    assert.equal(getRendered().locals.error, 'An error occurred during registration.');
    assert.equal(released, 1);
    assert.ok(clientCalls.includes('BEGIN'));
    assert.ok(clientCalls.includes('ROLLBACK'));
    assert.equal(clientCalls.includes('COMMIT'), false);
  } finally {
    console.error = origConsoleError;
    restore();
  }
});
