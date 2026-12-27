// app/api/student/resume/route.js
import { NextResponse } from 'next/server';
const { query } = require('../../../../lib/db');
const { requireAuth } = require('../../../../lib/auth');
const { getMongoDb } = require('../../../../lib/mongo');
const { saveStudentEmbedding } = require('../../../../lib/embedding_store');
const { findSkills } = require('../../../../lib/skills');

export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    const user = requireAuth(request, ['student']);
    const body = await request.json();
    const { rawText, parsedData } = body;

    const stRes = await query('SELECT student_id, full_name, about FROM student WHERE user_id = $1', [user.userId]);
    const student = stRes.rows[0];

    // Extract skills present in the raw text or parsed projects
    const allSkillsRes = await query('SELECT skill_id, name FROM skill');
    const textToScan = `${rawText || ''} ${JSON.stringify(parsedData || {})}`;
    const detectedSkills = findSkills(textToScan, allSkillsRes.rows.map((sk) => sk.name));

    // Save to MongoDB collection `resumes`
    const mongoDb = await getMongoDb();
    await mongoDb.collection('resumes').updateOne(
      { student_id: student.student_id },
      {
        $set: {
          student_id: student.student_id,
          uploaded_at: new Date(),
          raw_text: rawText || '',
          parsed: parsedData || { education: [], projects: [], experience: [], certifications: [] },
          extracted_skills: detectedSkills,
        }
      },
      { upsert: true }
    );

    // Recompute embedding from the saved skills plus those found in the resume
    const matchingUpdated = await saveStudentEmbedding({ query }, student.student_id, detectedSkills);

    return NextResponse.json({
      message: matchingUpdated ? 'Resume saved and matches updated' : 'Resume saved. Your matches will update shortly.',
      matchingUpdated,
      extractedSkills: detectedSkills,
    });
  } catch (err) {
    console.error('Resume upload error:', err);
    return NextResponse.json({ error: err.message }, { status: err.status || 500 });
  }
}
