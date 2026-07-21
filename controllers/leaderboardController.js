const db = require('../config/db');

exports.getLeaderboard = async (req, res) => {
  try {
    const userId = req.session.userId;

    const userResult = await db.query(
      'SELECT id, username, credits, reputation FROM users WHERE id = $1',
      [userId]
    );
    const user = userResult.rows[0];

    // Query top 50 users by Net Worth (Credits + Inventory Valuation)
    const leaderboardResult = await db.query(`
      SELECT 
        u.id,
        u.username,
        u.reputation,
        u.credits,
        COALESCE(SUM(ui.quantity * mi.price), 0) AS inventory_value,
        (u.credits + COALESCE(SUM(ui.quantity * mi.price), 0)) AS net_worth
      FROM users u
      LEFT JOIN user_inventory ui ON u.id = ui.user_id
      LEFT JOIN market_items mi ON ui.item_id = mi.id
      GROUP BY u.id, u.username, u.reputation, u.credits
      ORDER BY net_worth DESC, u.reputation DESC
      LIMIT 50
    `);

    res.render('leaderboard', {
      user,
      leaderboard: leaderboardResult.rows,
      currentUserId: userId,
    });
  } catch (err) {
    console.error('Error fetching leaderboard:', err);
    res.status(500).send('Server Error loading Leaderboard');
  }
};
