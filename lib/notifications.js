// lib/notifications.js
const { getMongoDb } = require('./mongo');

const THIRTY_DAYS_MS = 30 * 86400000;

/**
 * Stores a notification that MongoDB's TTL index removes after 30 days.
 * Call it after the PostgreSQL work has committed: a failure here is logged and returned as
 * false, because it must not make a saved interview or offer look like it failed.
 */
async function notifyUser(userId, { type, title, message }) {
  try {
    const db = await getMongoDb();
    await db.collection('notifications').insertOne({
      user_id: userId,
      type,
      title,
      message,
      read: false,
      created_at: new Date(),
      expireAt: new Date(Date.now() + THIRTY_DAYS_MS),
    });
    return true;
  } catch (err) {
    console.error('Notification not saved:', err.message);
    return false;
  }
}

module.exports = { notifyUser };
