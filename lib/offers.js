// lib/offers.js
const { query } = require('./db');

/**
 * Expires overdue offers before stages or offers are read, so no scheduled job is needed.
 * A failure is logged, not thrown: sp_accept_offer still refuses expired offers.
 */
async function expireStaleOffers() {
  try {
    const stale = await query(
      `SELECT 1 FROM offer WHERE status = 'pending' AND expires_at < CURRENT_TIMESTAMP LIMIT 1`
    );
    if (stale.rows.length > 0) await query('CALL sp_expire_offers();');
  } catch (err) {
    console.error('Offer expiry failed:', err.message);
  }
}

module.exports = { expireStaleOffers };
