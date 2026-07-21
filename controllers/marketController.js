const db = require('../config/db');

exports.getMarket = async (req, res) => {
  try {
    const userId = req.session.userId;

    const userResult = await db.query(
      'SELECT id, username, credits, reputation FROM users WHERE id = $1',
      [userId]
    );
    const user = userResult.rows[0];

    // Check if stock_available column exists, add if missing
    await db.query(`
      ALTER TABLE market_items ADD COLUMN IF NOT EXISTS stock_available INT NOT NULL DEFAULT 100;
    `);

    // Auto-seed market items if table is empty
    let marketResult = await db.query('SELECT * FROM market_items ORDER BY price ASC');

    if (marketResult.rows.length === 0) {
      await db.query(`
        INSERT INTO market_items (name, description, type, price, stat_bonus_hack, stat_bonus_stealth, stat_bonus_combat, stock_available)
        VALUES 
          ('Quantum Decryptor Node', 'High-frequency decryption module (+15 Hacking Power).', 'GADGET', 1200, 15, 0, 0, 50),
          ('Aegis Shield Bypass Key', 'Single-use override key for corporate perimeter ICE (+10 Stealth).', 'CYBERWARE', 850, 5, 10, 0, 30),
          ('Encrypted Corporate Data Chip', 'Black-market data ledger containing high-value corporate intel.', 'CONSUMABLE', 450, 0, 0, 0, 100),
          ('Neural Interface Overclock', 'Stimulant upgrade pushing agent response times to the limit (+20 Hacking Power).', 'CYBERWARE', 2500, 20, 5, 0, 15)
      `);
      marketResult = await db.query('SELECT * FROM market_items ORDER BY price ASC');
    }

    const inventoryResult = await db.query(
      `SELECT ui.id, ui.item_id, ui.quantity, ui.acquired_at,
              mi.name AS item_name, mi.type AS item_type, mi.price,
              mi.stat_bonus_hack, mi.stat_bonus_stealth, mi.stat_bonus_combat
       FROM user_inventory ui
       JOIN market_items mi ON ui.item_id = mi.id
       WHERE ui.user_id = $1
       ORDER BY mi.name ASC`,
      [userId]
    );

    res.render('market', {
      user,
      marketItems: marketResult.rows,
      inventory: inventoryResult.rows,
      error: req.query.error || null,
      success: req.query.success || null,
    });
  } catch (err) {
    console.error('Error loading market page:', err);
    res.status(500).send('Server Error loading Black Market');
  }
};

exports.postBuy = async (req, res) => {
  const userId = req.session.userId;
  const { itemId, quantity } = req.body;

  const buyQty = parseInt(quantity, 10);
  if (!itemId || isNaN(buyQty) || buyQty <= 0) {
    return res.redirect('/market?error=Invalid+item+or+quantity');
  }

  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');

    // 1. SELECT market item FOR UPDATE
    const itemResult = await client.query(
      'SELECT id, name, price, COALESCE(stock_available, 999) AS stock_available FROM market_items WHERE id = $1 FOR UPDATE',
      [itemId]
    );

    if (itemResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.redirect('/market?error=Item+not+found+in+market+catalog');
    }

    const item = itemResult.rows[0];

    // 2. Validate stock
    if (item.stock_available < buyQty) {
      await client.query('ROLLBACK');
      return res.redirect(`/market?error=Insufficient+stock.+Only+${item.stock_available}+unit(s)+available.`);
    }

    const totalCost = Number(item.price) * buyQty;

    // 3. SELECT user credits FOR UPDATE
    const userResult = await client.query(
      'SELECT credits FROM users WHERE id = $1 FOR UPDATE',
      [userId]
    );

    if (userResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.redirect('/market?error=User+account+not+found');
    }

    const userCredits = Number(userResult.rows[0].credits);

    // 4. Validate credits
    if (userCredits < totalCost) {
      await client.query('ROLLBACK');
      return res.redirect(`/market?error=Insufficient+credits.+Cost:+${totalCost}+CR,+Balance:+${userCredits}+CR.`);
    }

    // 5. Deduct credits
    await client.query(
      'UPDATE users SET credits = credits - $1 WHERE id = $2',
      [totalCost, userId]
    );

    // 6. Deduct stock
    await client.query(
      'UPDATE market_items SET stock_available = stock_available - $1 WHERE id = $2',
      [buyQty, itemId]
    );

    // 7. Upsert into user_inventory
    const existingInventory = await client.query(
      'SELECT id, quantity FROM user_inventory WHERE user_id = $1 AND item_id = $2 FOR UPDATE',
      [userId, itemId]
    );

    if (existingInventory.rows.length > 0) {
      await client.query(
        'UPDATE user_inventory SET quantity = quantity + $1 WHERE id = $2',
        [buyQty, existingInventory.rows[0].id]
      );
    } else {
      await client.query(
        'INSERT INTO user_inventory (user_id, item_id, quantity) VALUES ($1, $2, $3)',
        [userId, itemId, buyQty]
      );
    }

    // 8. Record transaction
    await client.query(
      "INSERT INTO transactions (user_id, amount, type, description) VALUES ($1, $2, 'MARKET_PURCHASE', $3)",
      [userId, -totalCost, `Purchased ${buyQty}x ${item.name}`]
    );

    await client.query('COMMIT');
    res.redirect(`/market?success=Purchased+${buyQty}x+${encodeURIComponent(item.name)}+for+${totalCost}+CR!`);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error during market purchase transaction:', err);
    res.redirect('/market?error=Transaction+failed.+Purchase+rolled+back.');
  } finally {
    client.release();
  }
};
