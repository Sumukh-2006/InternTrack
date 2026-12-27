// scripts/refresh_demo.js
// Resets the online demo to fresh sample data. ERASES everything added since the last refresh,
// after saving a backup to ~/InternTrack-backups.
//
//   npm run demo:refresh                        asks for confirmation first
//   npm run demo:refresh -- --restore=<file>    puts a backup back
//
// Reads DATABASE_URL and MONGODB_URI from .env.live (or --env=<file>), never from .env.
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline/promises');
const { spawnSync } = require('child_process');
const { EJSON } = require('mongodb').BSON;

const ROOT = path.resolve(__dirname, '..');
const BACKUP_DIR = path.join(os.homedir(), 'InternTrack-backups');
const COLLECTIONS = ['resumes', 'posting_documents', 'interview_feedback', 'experience_reviews', 'notifications', 'activity_logs'];
// Parents before children, so foreign keys hold while restoring
const TABLES = [
  'app_user', 'department', 'student', 'company', 'recruiter', 'skill', 'student_skill', 'internship_posting',
  'posting_skill', 'posting_eligible_dept', 'application', 'application_stage_history', 'interview',
  'interview_panelist', 'offer', 'policy_config', 'audit_log',
];

function option(name) {
  const arg = process.argv.find((a) => a.startsWith(`--${name}=`));
  return arg && arg.slice(name.length + 3);
}

function loadTargets() {
  const file = path.resolve(ROOT, option('env') || '.env.live');
  if (!fs.existsSync(file)) throw new Error(`${file} not found. It must set DATABASE_URL and MONGODB_URI.`);
  const env = require('dotenv').parse(fs.readFileSync(file));
  for (const key of ['DATABASE_URL', 'MONGODB_URI']) {
    if (!env[key]) throw new Error(`${key} is missing from ${file}`);
    process.env[key] = env[key];
  }
}

async function backup(db, mongo) {
  const data = { tables: {}, collections: {} };
  for (const table of TABLES) {
    data.tables[table] = (await db.query(`SELECT to_json(t)::text AS row FROM ${table} t`)).rows.map((r) => r.row);
  }
  for (const name of COLLECTIONS) data.collections[name] = await mongo.collection(name).find().toArray();

  fs.mkdirSync(BACKUP_DIR, { recursive: true, mode: 0o700 });
  const file = path.join(BACKUP_DIR, `demo-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, EJSON.stringify(data, { relaxed: false }), { mode: 0o600, flag: 'wx' });
  return file;
}

async function restore(db, mongo, file) {
  const data = EJSON.parse(fs.readFileSync(file, 'utf8'));
  for (const table of TABLES) if (!data.tables?.[table]) throw new Error(`${file} is not a complete backup`);

  await db.withTransaction(async (client) => {
    await client.query(`TRUNCATE ${TABLES.join(', ')} RESTART IDENTITY CASCADE`);
    for (const table of TABLES) {
      // Rules such as "no applications after the deadline" must not reject past rows
      await client.query(`ALTER TABLE ${table} DISABLE TRIGGER USER`);
      const rows = data.tables[table];
      if (rows.length > 0) {
        // Name the columns, so a backup made before a column was added still restores
        const columns = Object.keys(JSON.parse(rows[0])).map((c) => `"${c}"`).join(', ');
        await client.query(`INSERT INTO ${table} (${columns}) SELECT ${columns} FROM json_populate_recordset(NULL::${table}, $1::json)`, [`[${rows.join(',')}]`]);
      }
      await client.query(`ALTER TABLE ${table} ENABLE TRIGGER USER`);
    }
    // Backups from before the current model hold vectors it cannot be compared with; the app rebuilds them
    if (!data.tables.internship_posting.some((row) => 'embedding_stale' in JSON.parse(row))) {
      await client.query('UPDATE student SET profile_embedding = NULL, embedding_stale = TRUE');
      await client.query('UPDATE internship_posting SET embedding = NULL, embedding_stale = TRUE');
    }
    const serials = await client.query(`
      SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = ANY($1) AND column_default LIKE 'nextval(%'`, [TABLES]);
    for (const { table_name: t, column_name: c } of serials.rows) {
      await client.query(`SELECT setval(pg_get_serial_sequence('${t}', '${c}'), COALESCE(max(${c}), 1), max(${c}) IS NOT NULL) FROM ${t}`);
    }
    await client.query('SELECT sp_refresh_skill_demand_mv()');
  });
  for (const name of COLLECTIONS) {
    await mongo.collection(name).deleteMany({});
    if (data.collections[name].length > 0) await mongo.collection(name).insertMany(data.collections[name]);
  }
}

async function confirm(message) {
  if (process.argv.includes('--yes')) return;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`${message}\nType RESET to continue: `);
  rl.close();
  if (answer.trim() !== 'RESET') throw new Error('Cancelled. Nothing was changed.');
}

async function main() {
  loadTargets();
  const db = require('../lib/db');
  const { getMongoDb, closeMongoConnection } = require('../lib/mongo');
  const restoreFile = option('restore');
  try {
    const mongo = await getMongoDb();
    await db.query('SELECT 1');
    console.log(`PostgreSQL: ${new URL(process.env.DATABASE_URL).host}\nMongoDB:    ${new URL(process.env.MONGODB_URI).host}`);
    await confirm('This ERASES everything currently in both databases (a backup is saved first).');

    const file = await backup(db, mongo);
    console.log(`Backup saved: ${file}`);

    if (restoreFile) {
      await restore(db, mongo, path.resolve(restoreFile));
      console.log('Backup restored.');
      return;
    }
    const seed = spawnSync(process.execPath, [path.join(__dirname, 'seed.js')], {
      stdio: 'inherit',
      env: { ...process.env, ALLOW_DESTRUCTIVE_SEED: 'true', JWT_SECRET: process.env.JWT_SECRET || 'not-used-by-seeding' },
    });
    if (seed.status !== 0) throw new Error(`Refresh failed. To undo it: npm run demo:refresh -- --restore="${file}"`);
    console.log('Demo data is fresh.');
  } finally {
    await closeMongoConnection().catch(() => {});
    await db.pool.end();
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
