// scripts/bench_vectors.js   (npm run bench:vectors)
// Measures what the HNSW index gains and costs: finds the 10 nearest of 20,000 vectors with and without it.
// Uses a temporary table of synthetic vectors (real posting vectors plus noise), so no real data is touched.
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const { pool, isRemoteDb } = require('../lib/db');

const ROWS = 20000, QUERIES = 50, K = 10;
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

async function main() {
  if (isRemoteDb) throw new Error('Run this against a local database only.');
  const client = await pool.connect();
  try {
    const base = (await client.query('SELECT embedding::text FROM internship_posting WHERE embedding IS NOT NULL')).rows.map((r) => JSON.parse(r.embedding));
    if (base.length === 0) throw new Error('No posting vectors found. Run npm run db:seed first.');
    const sample = () => {
      const v = base[Math.floor(Math.random() * base.length)];
      return `[${v.map((x) => (x + (Math.random() - 0.5) * 0.12).toFixed(5)).join(',')}]`;
    };
    await client.query('CREATE TEMP TABLE bench (id serial, embedding vector(384))');
    for (let i = 0; i < ROWS; i += 1000) {
      await client.query('INSERT INTO bench (embedding) SELECT unnest($1::text[])::vector', [Array.from({ length: 1000 }, sample)]);
    }
    await client.query('ANALYZE bench');
    const queries = Array.from({ length: QUERIES }, sample);
    const run = async () => {
      const times = [], results = [];
      for (const q of queries) {
        const start = process.hrtime.bigint();
        const res = await client.query(`SELECT id FROM bench ORDER BY embedding <=> $1::vector LIMIT ${K}`, [q]);
        times.push(Number(process.hrtime.bigint() - start) / 1e6);
        results.push(res.rows.map((r) => r.id));
      }
      return { ms: median(times), results };
    };
    await run(); // warm up
    const exact = await run();
    const start = Date.now();
    await client.query("SET maintenance_work_mem = '256MB'");
    await client.query('SET max_parallel_maintenance_workers = 0');
    await client.query('CREATE INDEX ON bench USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64)');
    const buildSeconds = (Date.now() - start) / 1000;
    const table = { 'No index (checks every row)': { 'median ms': exact.ms.toFixed(1), 'correct results': '100%' } };
    for (const ef of [40, 100, 200]) {
      await client.query(`SET hnsw.ef_search = ${ef}`);
      const plan = (await client.query(`EXPLAIN SELECT id FROM bench ORDER BY embedding <=> $1::vector LIMIT ${K}`, [queries[0]])).rows.map((r) => r['QUERY PLAN']).join();
      if (!plan.includes('Index Scan')) throw new Error('The planner did not use the index');
      const hnsw = await run();
      const found = hnsw.results.reduce((n, ids, i) => n + ids.filter((id) => exact.results[i].includes(id)).length, 0);
      table[`HNSW, ef_search = ${ef}`] = { 'median ms': hnsw.ms.toFixed(1), 'correct results': `${((found / (QUERIES * K)) * 100).toFixed(0)}%` };
    }
    console.log(`${ROWS} vectors, ${QUERIES} searches, index built in ${buildSeconds.toFixed(0)} s`);
    console.table(table);
  } finally {
    client.release();
  }
}

main().catch((err) => { console.error(err.message); process.exitCode = 1; }).finally(() => pool.end());
