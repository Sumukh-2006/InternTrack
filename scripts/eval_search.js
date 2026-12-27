// scripts/eval_search.js   (npm run eval:search)
// Compares four ways of finding postings on the same searches. Needs a freshly seeded database; changes nothing.
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const { pool, query } = require('../lib/db');
const { generateEmbedding, postingText, cosineSimilarity } = require('../lib/embeddings');
const { keywordEmbedding } = require('../lib/keyword_embeddings');
const { nearestPostings, keywordPostings, searchPostings, MIN_SIMILARITY } = require('../lib/search');
const { searches, unrelated } = require('./data/search_eval');

async function main() {
  const { rows } = await query(`
    SELECT p.posting_id, p.title, p.description, COALESCE(json_agg(sk.name) FILTER (WHERE sk.name IS NOT NULL), '[]') AS skills
    FROM internship_posting p LEFT JOIN posting_skill ps USING (posting_id) LEFT JOIN skill sk USING (skill_id)
    GROUP BY p.posting_id`);
  const title = new Map(rows.map((r) => [r.posting_id, r.title]));
  const oldVectors = rows.map((r) => [r.posting_id, keywordEmbedding(postingText(r))]);
  const missing = searches.flatMap(([, , want]) => want).filter((t) => ![...title.values()].includes(t));
  if (missing.length) throw new Error(`Sample postings missing (run npm run db:seed): ${[...new Set(missing)].join(', ')}`);

  const ids = (list) => list.map((r) => r.posting_id);
  const methods = {
    'Exact words (full text)': async (q) => ids(await keywordPostings(q)),
    'Old keyword vectors': async (q) => {
      const v = keywordEmbedding(q);
      return oldVectors.map(([id, p]) => [id, cosineSimilarity(v, p)]).sort((a, b) => b[1] - a[1]).map(([id]) => id);
    },
    'MiniLM vectors': async (q) => ids(await nearestPostings(await generateEmbedding(q))),
    'MiniLM + exact words (used by the app)': async (q) => ids((await searchPostings(q)).matches),
  };

  const table = {};
  const misses = [];
  for (const [name, search] of Object.entries(methods)) {
    const row = {};
    for (const kind of ['keywords', 'plain']) {
      const set = searches.filter((s) => s[0] === kind);
      let first = 0, top5 = 0, mrr = 0;
      for (const [, text, want] of set) {
        const rank = (await search(text)).findIndex((id) => want.includes(title.get(id))) + 1;
        first += rank === 1;
        top5 += rank >= 1 && rank <= 5;
        mrr += rank ? 1 / rank : 0;
        if (name.includes('used by the app') && rank !== 1) misses.push(`  "${text}": first correct result at ${rank || 'none'}`);
      }
      row[`${kind}: 1st`] = `${first}/${set.length}`;
      row[`${kind}: top 5`] = `${top5}/${set.length}`;
      row[`${kind}: MRR`] = (mrr / set.length).toFixed(2);
    }
    table[name] = row;
  }
  console.table(table);
  if (misses.length) console.log(`App search, correct result not first:\n${misses.join('\n')}`);

  console.log(`\nSimilarity of the best correct posting (cut-off is ${MIN_SIMILARITY}):`);
  const best = [];
  for (const [, text, want] of searches) {
    const near = await nearestPostings(await generateEmbedding(text), { limit: rows.length });
    best.push([Number(near.find((r) => want.includes(title.get(r.posting_id)))?.similarity || 0), text]);
  }
  best.sort((a, b) => a[0] - b[0]).slice(0, 5).forEach(([s, t]) => console.log(`  ${s.toFixed(2)}  ${t}`));
  console.log('Unrelated searches, highest similarity to any posting:');
  for (const text of unrelated) {
    const [top] = await nearestPostings(await generateEmbedding(text), { limit: 1 });
    console.log(`  ${Number(top.similarity).toFixed(2)}  ${text}  (app says: ${(await searchPostings(text)).closeMatch ? 'match' : 'no close match'})`);
  }
}

main()
  .catch((err) => { console.error(err.message); process.exitCode = 1; })
  .finally(() => pool.end());
