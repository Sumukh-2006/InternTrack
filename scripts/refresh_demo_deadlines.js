// scripts/refresh_demo_deadlines.js
// Moves expired deadlines on open postings into the future so the demo keeps showing recommendations.
//
//   node scripts/refresh_demo_deadlines.js                 preview only (rolled back)
//   node scripts/refresh_demo_deadlines.js --apply         save the change
//   node scripts/refresh_demo_deadlines.js --days=90       choose how far ahead (default 180)

const path = require('path');

// Each posting's start_date moves by the same amount as its deadline, which keeps
// the original gap and satisfies chk_posting_deadline_start (deadline < start_date).
// Deadlines are staggered by a day so they don't all land together.
const REFRESH_SQL = `
  WITH expired AS (
    SELECT posting_id,
           deadline AS old_deadline,
           CURRENT_TIMESTAMP
             + make_interval(days => $1::int + (ROW_NUMBER() OVER (ORDER BY deadline, posting_id))::int - 1)
             - deadline AS shift
    FROM internship_posting
    WHERE status = 'open' AND deadline <= CURRENT_TIMESTAMP
  )
  UPDATE internship_posting p
  SET deadline = p.deadline + e.shift,
      start_date = p.start_date + e.shift
  FROM expired e
  WHERE p.posting_id = e.posting_id
  RETURNING p.posting_id, p.title, e.old_deadline, p.deadline, p.start_date
`;

function parseArgs(argv) {
  const opts = { apply: false, days: 180 };
  for (const arg of argv) {
    if (arg === '--apply') opts.apply = true;
    else if (/^--days=\d+$/.test(arg)) opts.days = Number(arg.slice(7));
    else throw new Error(`Unknown option: ${arg}`);
  }
  if (opts.days < 1 || opts.days > 365) throw new Error('--days must be between 1 and 365');
  return opts;
}

async function main() {
  const { apply, days } = parseArgs(process.argv.slice(2));
  require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set, so there is no database to update.');

  const { getClient, pool } = require('../lib/db');
  const client = await getClient();
  try {
    console.log(`Database host: ${new URL(process.env.DATABASE_URL).hostname}`);
    await client.query('BEGIN');
    const { rows } = await client.query(REFRESH_SQL, [days]);
    const day = (d) => new Date(d).toISOString().slice(0, 10);
    console.table(rows.map((r) => ({
      id: r.posting_id, title: r.title, 'old deadline': day(r.old_deadline), 'new deadline': day(r.deadline), 'new start': day(r.start_date),
    })));
    await client.query(apply ? 'COMMIT' : 'ROLLBACK');
    console.log(apply ? `Updated ${rows.length} posting(s).` : `Preview: ${rows.length} posting(s) would change. Nothing was saved. Add --apply to save.`);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((err) => { console.error(err.message); process.exitCode = 1; });
}

module.exports = { REFRESH_SQL, parseArgs };
