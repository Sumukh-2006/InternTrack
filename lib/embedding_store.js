// lib/embedding_store.js
// Saves student and posting vectors. A model failure never blocks a save: the row is marked
// embedding_stale and repaired later by repairStaleEmbeddings().
const { withTransaction } = require('./db');
const { generateEmbedding, studentText, postingText, vectorToSql } = require('./embeddings');

const REPAIR_BATCH = 20;

/** Returns true if the vector was updated, false if the model was unavailable. */
async function save(db, sql, id, text) {
  let vector;
  try {
    vector = await generateEmbedding(text);
  } catch (err) {
    console.error('Embedding postponed:', err.cause || err);
    await db.query(sql.markStale, [id]);
    return false;
  }
  await db.query(sql.store, [vectorToSql(vector), id]);
  return true;
}

const STUDENT = {
  store: 'UPDATE student SET profile_embedding = $1::vector, embedding_stale = FALSE WHERE student_id = $2',
  markStale: 'UPDATE student SET embedding_stale = TRUE WHERE student_id = $1',
};
const POSTING = {
  store: 'UPDATE internship_posting SET embedding = $1::vector, embedding_stale = FALSE WHERE posting_id = $2',
  markStale: 'UPDATE internship_posting SET embedding_stale = TRUE WHERE posting_id = $1',
};

/** Recalculates a student's vector from their saved profile, plus any extra skills (e.g. from a resume). */
async function saveStudentEmbedding(db, studentId, extraSkills = []) {
  const res = await db.query(
    `SELECT s.about, ARRAY(SELECT sk.name FROM student_skill ss JOIN skill sk USING (skill_id)
                           WHERE ss.student_id = s.student_id ORDER BY sk.name)::text[] AS skills
     FROM student s WHERE s.student_id = $1`,
    [studentId]
  );
  const { about, skills } = res.rows[0];
  return save(db, STUDENT, studentId, studentText({ about, skills: [...new Set([...skills, ...extraSkills])] }));
}

/** Recalculates a posting's vector from its saved title, description and skills. */
async function savePostingEmbedding(db, postingId) {
  const res = await db.query(
    `SELECT p.title, p.description, ARRAY(SELECT sk.name FROM posting_skill ps JOIN skill sk USING (skill_id)
                                          WHERE ps.posting_id = p.posting_id ORDER BY sk.name)::text[] AS skills
     FROM internship_posting p WHERE p.posting_id = $1`,
    [postingId]
  );
  return save(db, POSTING, postingId, postingText(res.rows[0]));
}

/** Recalculates vectors that were postponed. Call after the model has just worked; never throws. */
async function repairStaleEmbeddings() {
  try {
    await withTransaction(async (client) => {
      // SKIP LOCKED: two requests repairing at once share the work instead of waiting
      const students = await client.query(
        `SELECT student_id FROM student WHERE embedding_stale LIMIT ${REPAIR_BATCH} FOR UPDATE SKIP LOCKED`);
      for (const row of students.rows) await saveStudentEmbedding(client, row.student_id);
      const postings = await client.query(
        `SELECT posting_id FROM internship_posting WHERE embedding_stale LIMIT ${REPAIR_BATCH} FOR UPDATE SKIP LOCKED`);
      for (const row of postings.rows) await savePostingEmbedding(client, row.posting_id);
    });
  } catch (err) {
    console.error('Embedding repair failed:', err);
  }
}

module.exports = { saveStudentEmbedding, savePostingEmbedding, repairStaleEmbeddings };
