// scripts/migrate.js
//
//   node scripts/migrate.js                                  full rebuild: DROPS all tables first
//   node scripts/migrate.js --only=007_integrity_fixes.sql   apply one migration, keeping existing data
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const { pool, isRemoteDb } = require('../lib/db');

const FILES = [
  '001_init.sql',
  '002_indexes.sql',
  '003_views.sql',
  '004_functions_triggers.sql',
  '005_alter_demo.sql',
  '007_integrity_fixes.sql', // 006_seed.sql is an alternative to `npm run db:seed`
  '008_embedding_fallback.sql',
];

async function migrate() {
  const onlyArg = process.argv.find((a) => a.startsWith('--only='));
  const only = onlyArg && onlyArg.slice('--only='.length);
  if (only && !FILES.includes(only)) {
    throw new Error(`Unknown migration: ${only}. Choose one of: ${FILES.join(', ')}`);
  }

  const dropsTables = !only || only === '001_init.sql';
  if (dropsTables && isRemoteDb && process.env.ALLOW_DESTRUCTIVE_SEED !== 'true') {
    throw new Error('Refusing to drop all tables on a remote database. Use --only=<file>, or set ALLOW_DESTRUCTIVE_SEED=true.');
  }

  const client = await pool.connect();
  try {
    for (const file of only ? [only] : FILES) {
      console.log(`Executing migration: ${file}...`);
      await client.query(fs.readFileSync(path.resolve(__dirname, '../db/migrations', file), 'utf-8'));
      console.log(`✓ ${file} applied successfully.`);
    }
  } finally {
    client.release();
  }
}

migrate()
  .catch((err) => {
    console.error('Migration failed:', err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
