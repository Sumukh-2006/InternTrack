// scripts/reembed.js
// Recalculates every student and posting vector. Run it after changing lib/embeddings.js,
// because vectors made by different versions cannot be compared.
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const { pool, withTransaction } = require('../lib/db');
const { generateEmbedding, vectorToSql } = require('../lib/embeddings');

async function reembed() {
  await withTransaction(async (client) => {
    const students = await client.query(`
      SELECT s.student_id AS id, concat_ws(' ', s.full_name, s.about, string_agg(sk.name, ' ' ORDER BY sk.name)) AS text
      FROM student s
      LEFT JOIN student_skill ss ON ss.student_id = s.student_id
      LEFT JOIN skill sk ON sk.skill_id = ss.skill_id
      GROUP BY s.student_id`);
    const postings = await client.query(`
      SELECT p.posting_id AS id, concat_ws(' ', p.title, p.description, p.location, string_agg(sk.name, ' ' ORDER BY sk.name)) AS text
      FROM internship_posting p
      LEFT JOIN posting_skill ps ON ps.posting_id = p.posting_id
      LEFT JOIN skill sk ON sk.skill_id = ps.skill_id
      GROUP BY p.posting_id`);
    for (const { id, text } of students.rows) {
      await client.query('UPDATE student SET profile_embedding = $1::vector WHERE student_id = $2', [vectorToSql(generateEmbedding(text)), id]);
    }
    for (const { id, text } of postings.rows) {
      await client.query('UPDATE internship_posting SET embedding = $1::vector WHERE posting_id = $2', [vectorToSql(generateEmbedding(text)), id]);
    }
    console.log(`Recalculated ${students.rows.length} student and ${postings.rows.length} posting vectors.`);
  });
}

reembed()
  .catch((err) => { console.error('Re-embedding failed:', err.message); process.exitCode = 1; })
  .finally(() => pool.end());
