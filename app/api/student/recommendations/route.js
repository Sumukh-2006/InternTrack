// app/api/student/recommendations/route.js
import { NextResponse } from 'next/server';
const { query } = require('../../../../lib/db');
const { requireAuth } = require('../../../../lib/auth');
const { nearestPostings } = require('../../../../lib/search');

const CANDIDATES = 100;

export const dynamic = 'force-dynamic';

// Eligible postings: open, not full, before the deadline, and allowed for the student's CGPA and department
const ELIGIBLE = [
  "p.status = 'open'",
  'p.deadline > CURRENT_TIMESTAMP',
  'p.filled < p.openings',
  'p.min_cgpa <= $1',
  `(NOT EXISTS (SELECT 1 FROM posting_eligible_dept e WHERE e.posting_id = p.posting_id)
    OR EXISTS (SELECT 1 FROM posting_eligible_dept e WHERE e.posting_id = p.posting_id AND e.dept_id = $2))`,
];

async function recommend(student, { useVectors }) {
  // Step 1, retrieve: the closest eligible postings by vector, which the HNSW index can answer.
  // A student with no skills or description yet has no vector, so every eligible posting is considered.
  const params = [student.cgpa, student.dept_id];
  const candidates = useVectors && student.profile_embedding
    ? await nearestPostings(JSON.parse(student.profile_embedding), { conditions: ELIGIBLE, params, limit: CANDIDATES })
    : (await query(`SELECT p.posting_id FROM internship_posting p WHERE ${ELIGIBLE.join(' AND ')}`, params)).rows;

  // Step 2, re-rank: 60% skill coverage (fn_match_score) + 40% semantic similarity.
  // Without vectors, skill coverage alone decides.
  const similarity = useVectors ? 'GREATEST(0, COALESCE(1 - (p.embedding <=> s.profile_embedding), 0))' : 'NULL::FLOAT';
  const [skillWeight, vectorWeight] = useVectors ? [0.6, 0.4] : [1, 0];
  const hybridSql = `
    SELECT 
      p.posting_id,
      p.title,
      p.description,
      p.location,
      p.mode,
      p.stipend,
      p.openings,
      p.filled,
      p.deadline,
      p.duration_weeks,
      p.min_cgpa,
      c.company_id,
      c.name AS company_name,
      c.industry,
      -- Semantic similarity from pgvector cosine distance (0 to 1)
      ROUND(sim.value::NUMERIC, 4) AS semantic_similarity,
      -- Domain skill match score (0 to 100)
      fn_match_score(s.student_id, p.posting_id) AS skill_score,
      -- Combined hybrid score
      ROUND(
        ((${skillWeight} * fn_match_score(s.student_id, p.posting_id)) + 
        (${vectorWeight} * COALESCE(sim.value, 0) * 100))::NUMERIC,
        2
      ) AS hybrid_score,
      -- Matched skills
      (
        SELECT json_agg(json_build_object('skill', sk.name, 'proficiency', ss.proficiency))
        FROM posting_skill ps
        JOIN student_skill ss ON ps.skill_id = ss.skill_id AND ss.student_id = s.student_id
        JOIN skill sk ON ps.skill_id = sk.skill_id
        WHERE ps.posting_id = p.posting_id
      ) AS matched_skills,
      -- Missing mandatory skills
      (
        SELECT json_agg(json_build_object('skill', sk.name, 'min_level', ps.min_level))
        FROM posting_skill ps
        JOIN skill sk ON ps.skill_id = sk.skill_id
        LEFT JOIN student_skill ss ON ps.skill_id = ss.skill_id AND ss.student_id = s.student_id
        WHERE ps.posting_id = p.posting_id AND ps.is_mandatory = TRUE AND ss.student_id IS NULL
      ) AS missing_mandatory_skills,
      -- Application status if already applied
      a.current_stage AS student_stage
    FROM internship_posting p
    JOIN company c ON p.company_id = c.company_id
    CROSS JOIN student s
    LEFT JOIN application a ON p.posting_id = a.posting_id AND a.student_id = s.student_id
    CROSS JOIN LATERAL (SELECT ${similarity} AS value) sim
    WHERE s.student_id = $1
      AND p.posting_id = ANY($2)
    ORDER BY hybrid_score DESC, p.posting_id
    LIMIT 10;
  `;

  const res = await query(hybridSql, [student.student_id, candidates.map((c) => c.posting_id)]);
  return res.rows;
}

export async function GET(request) {
  try {
    const user = requireAuth(request, ['student']);

    // Get student details including profile embedding
    const stRes = await query(
      `SELECT student_id, cgpa, dept_id, profile_embedding FROM student WHERE user_id = $1`,
      [user.userId]
    );

    if (stRes.rows.length === 0) {
      return NextResponse.json({ error: 'Student profile not found' }, { status: 404 });
    }

    const student = stRes.rows[0];

    let recommendations;
    let vectorsUnavailable = false;
    try {
      recommendations = await recommend(student, { useVectors: true });
    } catch (err) {
      console.error('Vector matching unavailable, ranking by skills only:', err);
      vectorsUnavailable = true;
      recommendations = await recommend(student, { useVectors: false });
    }

    return NextResponse.json({ recommendations, vectorsUnavailable });
  } catch (err) {
    console.error('Recommendations error:', err);
    return NextResponse.json({ error: err.message }, { status: err.status || 500 });
  }
}
