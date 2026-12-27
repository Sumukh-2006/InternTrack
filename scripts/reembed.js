// scripts/reembed.js
// Recalculates every student and posting vector. Run it after changing the model or lib/embeddings.js,
// because vectors made by different versions cannot be compared.
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const { pool, withTransaction } = require('../lib/db');
const { saveStudentEmbedding, savePostingEmbedding } = require('../lib/embedding_store');

async function reembed() {
  await withTransaction(async (client) => {
    const students = (await client.query('SELECT student_id FROM student')).rows;
    const postings = (await client.query('SELECT posting_id FROM internship_posting')).rows;
    const must = (saved) => { if (!saved) throw new Error('the model is unavailable, so nothing was changed'); };
    for (const row of students) must(await saveStudentEmbedding(client, row.student_id));
    for (const row of postings) must(await savePostingEmbedding(client, row.posting_id));
    console.log(`Recalculated ${students.length} student and ${postings.length} posting vectors.`);
  });
}

reembed()
  .catch((err) => { console.error('Re-embedding failed:', err.message); process.exitCode = 1; })
  .finally(() => pool.end());
