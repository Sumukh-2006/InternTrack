// app/api/recruiter/interviews/feedback/route.js
import { NextResponse } from 'next/server';
const { requireAuth } = require('../../../../../lib/auth');
const { getApprovedRecruiter, assertCanManageApplication } = require('../../../../../lib/recruiter');
const { getMongoDb } = require('../../../../../lib/mongo');
const { query } = require('../../../../../lib/db');

export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    const user = requireAuth(request, ['recruiter', 'admin']);
    const body = await request.json();
    const { interviewId, rubric, comments, recommendation } = body;

    if (!interviewId || !rubric) {
      return NextResponse.json({ error: 'Interview ID and evaluation rubric are required' }, { status: 400 });
    }

    const interviewRes = await query(
      'SELECT application_id, status FROM interview WHERE interview_id = $1',
      [parseInt(interviewId, 10)]
    );
    const interview = interviewRes.rows[0];
    if (!interview) {
      return NextResponse.json({ error: 'Interview not found' }, { status: 404 });
    }
    await assertCanManageApplication(user, interview.application_id);
    if (interview.status === 'cancelled') {
      return NextResponse.json({ error: 'This interview was cancelled' }, { status: 400 });
    }

    const panelistId = user.role === 'recruiter' ? (await getApprovedRecruiter(user)).recruiter_id : user.userId;

    // Save structured feedback in MongoDB
    const mongoDb = await getMongoDb();
    const feedbackDoc = {
      interview_id: parseInt(interviewId),
      panelist_id: panelistId,
      rubric, // flexible structure: { dsa: 4, system_design: 5, communication: 4, ... }
      comments: comments || '',
      recommendation: recommendation || 'Hire',
      submitted_at: new Date(),
    };

    const res = await mongoDb.collection('interview_feedback').updateOne(
      { interview_id: parseInt(interviewId), panelist_id: panelistId },
      { $set: feedbackDoc },
      { upsert: true }
    );

    // Mark interview status as completed in PostgreSQL
    await query(`UPDATE interview SET status = 'completed' WHERE interview_id = $1`, [parseInt(interviewId)]);

    return NextResponse.json({
      message: 'Interview evaluation feedback recorded successfully in MongoDB',
      feedbackId: res.upsertedId || 'updated',
    });
  } catch (err) {
    console.error('Interview feedback error:', err);
    return NextResponse.json({ error: err.message }, { status: err.status || 500 });
  }
}
