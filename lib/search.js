// lib/search.js
// Finds postings by meaning (vectors) and by exact words (full text), and merges the two lists
const { withTransaction, query } = require('./db');
const { generateEmbedding, vectorToSql } = require('./embeddings');

const CANDIDATES = 50;       // taken from each list before merging
const RRF_K = 60;            // usual constant for reciprocal rank fusion
const MIN_SIMILARITY = 0.2;  // below this a posting is rarely related; see scripts/eval_search.js
const MAX_RESULTS = 10;
const NEAREST_SHOWN = 3;     // shown, with a notice, when nothing is clearly related

/**
 * Nearest postings to a vector, closest first.
 * @param {string[]} conditions SQL conditions on internship_posting p, using $1..$n for params
 */
function nearestPostings(vector, { conditions = [], params = [], limit = CANDIDATES } = {}) {
  const v = `$${params.length + 1}::vector`;
  return withTransaction(async (client) => {
    // Without this, filters run after the index returns its first 40 rows and can leave too few results
    await client.query('SET LOCAL hnsw.iterative_scan = strict_order');
    const res = await client.query(
      `SELECT p.posting_id, 1 - (p.embedding <=> ${v}) AS similarity
       FROM internship_posting p
       WHERE ${['p.embedding IS NOT NULL', ...conditions].join(' AND ')}
       ORDER BY p.embedding <=> ${v}
       LIMIT ${Number(limit)}`,
      [...params, vectorToSql(vector)]
    );
    return res.rows;
  });
}

/** Postings containing every word of the text, best first. */
async function keywordPostings(text, { conditions = [], params = [], limit = CANDIDATES } = {}) {
  const q = `plainto_tsquery('english', $${params.length + 1})`;
  const res = await query(
    `SELECT p.posting_id
     FROM internship_posting p
     WHERE ${[`p.search_tsv @@ ${q}`, ...conditions].join(' AND ')}
     ORDER BY ts_rank(p.search_tsv, ${q}) DESC, p.posting_id
     LIMIT ${Number(limit)}`,
    [...params, text]
  );
  return res.rows;
}

/** Reciprocal rank fusion: rewards items near the top of either list without comparing their raw scores. */
function fuseRankings(...lists) {
  const scores = new Map();
  for (const list of lists) {
    list.forEach((id, i) => scores.set(id, (scores.get(id) || 0) + 1 / (RRF_K + i + 1)));
  }
  return [...scores.keys()].sort((a, b) => scores.get(b) - scores.get(a));
}

/**
 * Searches by meaning and exact words together.
 * Returns { matches: [{ posting_id, similarity }], closeMatch }, best first. When nothing is clearly
 * related, closeMatch is false and matches holds the few nearest postings.
 */
async function searchPostings(text, options) {
  const vector = await generateEmbedding(text);
  if (!vector) return { matches: [], closeMatch: false };
  const [near, exact] = await Promise.all([nearestPostings(vector, options), keywordPostings(text, options)]);
  const related = near.filter((r) => r.similarity >= MIN_SIMILARITY);
  if (related.length === 0 && exact.length === 0) {
    return { matches: near.slice(0, NEAREST_SHOWN), closeMatch: false };
  }
  const similarity = new Map(near.map((r) => [r.posting_id, r.similarity]));
  const ids = fuseRankings(related.map((r) => r.posting_id), exact.map((r) => r.posting_id)).slice(0, MAX_RESULTS);
  return { matches: ids.map((id) => ({ posting_id: id, similarity: similarity.get(id) ?? null })), closeMatch: true };
}

module.exports = { nearestPostings, keywordPostings, fuseRankings, searchPostings, MIN_SIMILARITY };
