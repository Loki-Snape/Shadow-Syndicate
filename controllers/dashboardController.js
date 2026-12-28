const db = require('../config/db');
const { recruitPrice } = require('../game/economy');

function getRandomStat(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

exports.getDashboard = async (req, res) => {
  try {
    const userId = req.session.userId;

    const userResult = await db.query(
      'SELECT id, username, email, credits, reputation, role FROM users WHERE id = $1',
      [userId]
    );

    if (userResult.rows.length === 0) {
      return res.redirect('/login');
    }

    const user = userResult.rows[0];

    const agentsResult = await db.query(
      'SELECT *, hack_stat AS hacking_power FROM agents WHERE user_id = $1 ORDER BY created_at DESC',
      [userId]
    );

    const usableAgents = agentsResult.rows.filter((a) => a.status !== 'CAPTURED').length;
    const recruitCost = recruitPrice({ usableAgents, credits: user.credits });

    res.render('dashboard', {
      user,
      agents: agentsResult.rows,
      recruitCost,
      error: req.query.error || null,
      success: req.query.success || null,
    });
  } catch (err) {
    console.error('Error loading dashboard:', err);
    res.status(500).send('Server Error loading dashboard');
  }
};

exports.postRecruit = async (req, res) => {
  const userId = req.session.userId;
  const { name, agentClass } = req.body;

  if (typeof name !== 'string' || typeof agentClass !== 'string' || !agentClass) {
    return res.redirect('/dashboard?error=Agent+codename+and+class+are+required');
  }

  const trimmedName = name.trim();
  if (trimmedName.length < 2 || trimmedName.length > 20) {
    return res.redirect('/dashboard?error=Agent+codename+must+be+between+2+and+20+characters');
  }

  if (!/^[A-Za-z0-9_ ]+$/.test(trimmedName)) {
    return res.redirect('/dashboard?error=Agent+codename+may+only+contain+letters,+numbers,+spaces,+and+underscores');
  }

  let hackStat = 10;
  switch (agentClass) {
    case 'Netrunner':
      hackStat = getRandomStat(15, 25);
      break;
    case 'Enforcer':
      hackStat = getRandomStat(20, 30);
      break;
    case 'Decryptor':
      hackStat = getRandomStat(10, 20);
      break;
    default:
      return res.redirect('/dashboard?error=Invalid+agent+class+selected');
  }

  let client;
  let discardClient = false;
  try {
    client = await db.pool.connect();
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '5s'");

    // Lock user row to compute recruit price safely against concurrent requests
    const userResult = await client.query(
      'SELECT credits FROM users WHERE id = $1 FOR UPDATE',
      [userId]
    );

    if (userResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.redirect('/login');
    }

    const countResult = await client.query(
      "SELECT COUNT(*)::int AS usable_count FROM agents WHERE user_id = $1 AND status <> 'CAPTURED'",
      [userId]
    );

    const cost = recruitPrice({
      usableAgents: countResult.rows[0].usable_count,
      credits: userResult.rows[0].credits,
    });

    if (cost > 0) {
      const deductResult = await client.query(
        'UPDATE users SET credits = credits - $1 WHERE id = $2 AND credits >= $1 RETURNING credits',
        [cost, userId]
      );

      if (deductResult.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.redirect(`/dashboard?error=Insufficient+credits.+${cost}+CR+required.`);
      }
    }

    // Insert agent record
    await client.query(
      'INSERT INTO agents (user_id, name, class, hack_stat, status) VALUES ($1, $2, $3, $4, $5)',
      [userId, trimmedName, agentClass, hackStat, 'IDLE']
    );

    await client.query('COMMIT');
    res.redirect(`/dashboard?success=Agent+${encodeURIComponent(trimmedName)}+recruited+successfully!`);
  } catch (err) {
    discardClient = true;
    if (client) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackErr) {
        console.error('Rollback error recruiting agent:', rollbackErr);
      }
    }
    console.error('Error recruiting agent:', err);
    res.redirect('/dashboard?error=Recruitment+failed.+Transaction+rolled+back.');
  } finally {
    if (client) {
      client.release(discardClient);
      client = null;
    }
  }
};
