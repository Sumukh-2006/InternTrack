// lib/mongo.js
// MongoDB connection pooling and collection accessors
const { MongoClient } = require('mongodb');

const DB_NAME = 'interntrack_mongo';

/**
 * Connects on first use and shares one client. A failed attempt is not cached, so the next call retries.
 * Kept on `global` so hot reloads in development reuse the same connection.
 */
function connect() {
  if (!global._mongoClientPromise) {
    const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/interntrack_mongo';
    global._mongoClientPromise = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 })
      .connect()
      .catch((err) => {
        global._mongoClientPromise = null;
        throw err;
      });
  }
  return global._mongoClientPromise;
}

/**
 * Returns the database handle. Throws a 503 error if MongoDB is unreachable, so callers never
 * report a write as saved when it was not.
 */
async function getMongoDb() {
  try {
    return (await connect()).db(DB_NAME);
  } catch (cause) {
    console.error('[MongoDB] Connection failed:', cause.message);
    const err = new Error('The document database is unavailable. Please try again shortly.', { cause });
    err.status = 503;
    throw err;
  }
}

/**
 * Helper to get a collection by name
 */
async function getCollection(name) {
  const db = await getMongoDb();
  return db.collection(name);
}

/**
 * Initializes MongoDB indexes and validation rules according to Section 11 of the specification
 */
async function initMongoIndexes() {
  const db = await getMongoDb();

  // 1. Resumes: unique student_id, multikey extracted_skills
  await db.collection('resumes').createIndex({ student_id: 1 }, { unique: true });
  await db.collection('resumes').createIndex({ extracted_skills: 1 });

  // 2. Experience reviews: compound company_id + created_at, text search on review content
  await db.collection('experience_reviews').createIndex({ company_id: 1, created_at: -1 });
  await db.collection('experience_reviews').createIndex({ text: 'text' });

  // 3. Interview feedback: compound interview_id + panelist_id
  await db.collection('interview_feedback').createIndex({ interview_id: 1, panelist_id: 1 });

  // 4. Notifications: TTL index on expireAt, compound user_id + read + created_at
  await db.collection('notifications').createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 });
  await db.collection('notifications').createIndex({ user_id: 1, read: 1, created_at: -1 });

  // 5. Activity logs: user_id + ts
  await db.collection('activity_logs').createIndex({ user_id: 1, ts: -1 });
  await db.collection('activity_logs').createIndex({ ts: -1 });

  // 6. Posting documents: posting_id unique
  await db.collection('posting_documents').createIndex({ posting_id: 1 }, { unique: true });

  console.log('MongoDB indexes and collections successfully initialized.');
}

/**
 * Closes the active MongoDB connection. Used by automated test suites and shutdown handlers.
 */
async function closeMongoConnection() {
  const pending = global._mongoClientPromise;
  if (!pending) return;
  global._mongoClientPromise = null;
  await (await pending).close();
}

module.exports = {
  getMongoDb,
  getCollection,
  initMongoIndexes,
  closeMongoConnection,
};
